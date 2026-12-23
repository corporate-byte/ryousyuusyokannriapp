"use client";
import { supabaseBrowser } from "@/lib/supabase/client";

export type ReceiptSource = "camera" | "gallery" | "pdf" | "video";

export async function sha256Hex(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** AI読み取り用に縮小した JPEG（base64）を作る。原本はそのままドライブへ送る */
export async function downscaleForScan(file: Blob, maxSide = 1600): Promise<{ data: string; mediaType: string }> {
  if (file.type === "application/pdf") {
    return { data: await blobToBase64(file), mediaType: "application/pdf" };
  }
  const img = await decodeImage(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(img.source, 0, 0, w, h);
  img.close();
  const out: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("画像の変換に失敗しました"))), "image/jpeg", 0.85));
  return { data: await blobToBase64(out), mediaType: "image/jpeg" };
}

/** 画像を読み込む。createImageBitmap で読めない形式（端末によっては HEIC）は <img> で読む */
async function decodeImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.decoding = "async";
    el.src = url;
    try {
      await el.decode();
    } catch {
      URL.revokeObjectURL(url);
      throw new Error("この画像は読み込めませんでした（形式に対応していない可能性があります）");
    }
    return { source: el, width: el.naturalWidth, height: el.naturalHeight, close: () => URL.revokeObjectURL(url) };
  }
}

async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

async function jsonOrThrow(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? body.message ?? `エラー（${res.status}）`);
  return body;
}

/** 原本をそのままの解像度で利用者のGoogleドライブへ送る */
export async function uploadToDrive(file: Blob, name: string): Promise<string> {
  const { accessToken, folderId } = await jsonOrThrow(await fetch("/api/google/token", { cache: "no-store" }));
  const boundary = `b${crypto.randomUUID()}`;
  const meta = JSON.stringify({ name, parents: [folderId], mimeType: file.type || "application/octet-stream" });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
    `--${boundary}\r\nContent-Type: ${file.type || "application/octet-stream"}\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ]);
  const res = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!res.ok) throw new Error(`ドライブへの保存に失敗しました（${res.status}）`);
  return (await res.json()).id as string;
}

export type ScanResult = {
  doc_type: string;
  date: string | null;
  vendor: string | null;
  total: number | null;
  amount_10: number | null;
  amount_8: number | null;
  invoice_number: string | null;
  payment_method: "cash" | "card" | "e_money" | "qr" | "bank" | "unknown";
  items: { name: string; amount: number | null; reduced_rate: boolean }[];
  summary: string;
  category: string;
  low_confidence: string[];
  warnings: string[];
};

export type Captured = {
  receiptId: string;
  duplicateOf: string | null;
  scan: ScanResult | null;
  scanError: string | null;
  previewUrl: string;
};

const todayJst = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });

async function invokeErrorMessage(error: unknown, fallback: string): Promise<string> {
  try { return (await (error as { context?: Response }).context?.json())?.message ?? fallback; } catch { return fallback; }
}

export type Prescan = { previewId: string; result: ScanResult };

/** 保存せずに内容だけ読み取る（動画で同じ領収書のコマをまとめるため）。結果は保存時にそのまま使う */
export async function previewScan(file: Blob): Promise<Prescan> {
  const small = await downscaleForScan(file);
  const { data, error } = await supabaseBrowser().functions.invoke("scan-receipt", {
    body: { preview: true, data: small.data, media_type: small.mediaType, today: todayJst() },
  });
  if (error) throw new Error(await invokeErrorMessage(error, "読み取りに失敗しました"));
  return { previewId: data.preview_id as string, result: data.result as ScanResult };
}

/** 撮影 → ハッシュ → ドライブ保存 → 登録 → AI読み取り を一気に行う（prescan があれば読み取り結果を使い回す） */
export async function captureReceipt(file: File, source: ReceiptSource, onStep?: (s: string) => void, prescan?: Prescan): Promise<Captured> {
  onStep?.("画像を準備中…");
  const [hash, small] = await Promise.all([sha256Hex(file), downscaleForScan(file)]);
  const stamp = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" }).replace(/[-: ]/g, "").slice(0, 14);
  const ext = file.type === "application/pdf" ? "pdf"
    : (file.type.split("/")[1] || file.name.split(".").pop()?.toLowerCase() || "jpg").replace("jpeg", "jpg");

  onStep?.("ドライブに保存中…");
  const driveFileId = await uploadToDrive(file, `receipt_${stamp}_${hash.slice(0, 8)}.${ext}`);
  const { receiptId, duplicateOf } = await jsonOrThrow(await fetch("/api/receipts", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ driveFileId, sha256: hash, source }),
  }));

  onStep?.("AIが読み取り中…");
  let scan: ScanResult | null = null;
  let scanError: string | null = null;
  const { data, error } = await supabaseBrowser().functions.invoke("scan-receipt", {
    body: prescan
      ? { receipt_id: receiptId, preview_id: prescan.previewId }
      : { receipt_id: receiptId, data: small.data, media_type: small.mediaType, today: todayJst() },
  });
  if (error) {
    scanError = await invokeErrorMessage(error, "読み取りに失敗しました。手入力してください");
  } else {
    scan = data.result as ScanResult;
  }
  // 確認画面の画像は元ファイルを指すだけにする（大きな文字列を何十枚分もメモリに持たない）
  const previewUrl = file.type === "application/pdf" ? "" : URL.createObjectURL(file);
  return { receiptId, duplicateOf, scan, scanError, previewUrl };
}
