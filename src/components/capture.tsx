"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { captureReceipt, type Captured, type Prescan, type ReceiptSource, type ScanResult } from "@/lib/client/upload";
import { TransactionForm, valuesFromScan, type AccountOption, type TaxProfile } from "./transaction-form";
import { VideoCapture } from "./video-capture";
import { sameReceipt, type ScanKey } from "@/lib/domain/video-frames";
import { vendorKey } from "@/lib/domain/validate";

type Item = { file: File; source: ReceiptSource; batch: string; prescan?: Prescan; merged?: ScanResult; state: "waiting" | "working" | "ready" | "error"; step?: string; result?: Captured; error?: string };

const CONCURRENCY = 2;
// 「image/*」だと iPhone は選んだ写真を全部 JPEG に変換してから渡すため、何十枚も選ぶとピッカーが固まる。
// HEIC を名指しすると変換せずにそのまま渡してくれる（読み込みはアプリ側で行う）。
const GALLERY_ACCEPT = "image/heic,image/heif,image/jpeg,image/png,image/webp,application/pdf";

const keyOf = (c?: Captured): ScanKey | null => (c?.scan ? { date: c.scan.date, total: c.scan.total, vendor: c.scan.vendor } : null);

// 片手で：①「撮る」→ ②カメラで撮影 → ③「保存」
export function Capture({ accounts, profile }: { accounts: AccountOption[]; profile?: TaxProfile }) {
  const router = useRouter();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<Item[]>([]);
  // 同じまとまり（動画1本・まとめて選んだ写真）の中で、すでに扱った領収書の内容
  const [seen, setSeen] = useState<{ batch: string; key: ScanKey; receiptId: string }[]>([]);
  const [skipping, setSkipping] = useState(false);
  // 一度に処理する枚数。写真を何十枚も選んだときに全部を同時に読み込むと、スマホのメモリが足りずにページが落ちる
  const pending = useRef<Item[]>([]);
  const active = useRef(0);
  const current = queue[0];
  const dupInBatch = (() => {
    const k = keyOf(current?.result);
    if (!current || current.state !== "ready" || !k) return false;
    // 先に扱ったものとだけ比べる（後から出てきた方を重複とする）
    const others = seen.filter((x) => x.batch === current.batch);
    return others.some((o) => o.receiptId !== current.result!.receiptId && sameReceipt(o.key, k, vendorKey));
  })();

  function add(files: FileList | File[] | null, source: ReceiptSource, prescans?: (Prescan | undefined)[], merged?: (ScanResult | undefined)[]) {
    if (!files?.length) return;
    const batch = crypto.randomUUID();
    const items: Item[] = [...files].map((f, i) => ({ file: f, source: f.type === "application/pdf" ? "pdf" : source, batch, prescan: prescans?.[i], merged: merged?.[i], state: "waiting" }));
    setQueue((q) => [...q, ...items]);
    // 並べた順に、裏で少しずつ読み取る
    pending.current.push(...items);
    pump();
  }

  function pump() {
    while (active.current < CONCURRENCY && pending.current.length) {
      const it = pending.current.shift()!;
      active.current++;
      void run(it).finally(() => { active.current--; pump(); });
    }
  }

  async function run(item: Item) {
    const update = (patch: Partial<Item>) => setQueue((q) => q.map((x) => (x.file === item.file ? { ...x, ...patch } : x)));
    update({ state: "working" });
    try {
      // 動画で先に読んだ結果があれば使い回す（AIを2回呼ばない）
      const result = await captureReceipt(item.file, item.source, (step) => update({ step }), item.prescan);
      // 動画で同じ領収書を複数コマ読んだときは、コマごとの結果をまとめた値で入力欄を埋める
      if (item.merged) result.scan = item.merged;
      update({ state: "ready", result });
    } catch (e) {
      update({ state: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  const next = () => {
    const k = keyOf(current?.result);
    if (current?.result && k) setSeen((s) => [...s, { batch: current.batch, key: k, receiptId: current.result!.receiptId }]);
    if (current?.result?.previewUrl) URL.revokeObjectURL(current.result.previewUrl);
    setQueue((q) => q.slice(1));
    router.refresh();
  };

  // 同じ領収書を2回読んだものを飛ばす（ドライブの画像と履歴は残し、確認待ちからは外す）
  async function skipDuplicate() {
    if (!current?.result) return;
    setSkipping(true);
    await fetch(`/api/receipts/${current.result.receiptId}`, { method: "DELETE" }).catch(() => null);
    setSkipping(false);
    if (current.result.previewUrl) URL.revokeObjectURL(current.result.previewUrl);
    setQueue((q) => q.slice(1));
  }

  return (
    <section className="flex flex-col gap-3">
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files, "camera"); e.target.value = ""; }} />
      <input ref={gallery} type="file" accept={GALLERY_ACCEPT} multiple hidden onChange={(e) => { add(e.target.files, "gallery"); e.target.value = ""; }} />

      {!current && (
        <>
          <button className="btn-primary h-28 text-xl" onClick={() => camera.current?.click()}>📷 領収書を撮る</button>
          <button className="btn-secondary" onClick={() => gallery.current?.click()}>写真・PDFから選ぶ（複数OK）</button>
          <VideoCapture onConfirm={(picks) => add(picks.map((p) => p.file), "video", picks.map((p) => p.prescan), picks.map((p) => p.merged))} />
        </>
      )}

      {current && (
        <div className="rounded-xl border p-3">
          <div className="mb-2 flex items-center justify-between text-sm text-neutral-600">
            <span>{queue.length > 1 ? `残り ${queue.length} 枚` : "確認して保存"}</span>
            <button className="text-blue-700" onClick={() => camera.current?.click()}>＋続けて撮る</button>
          </div>
          {current.state !== "ready" && current.state !== "error" && (
            <p className="py-10 text-center text-neutral-600">{current.step ?? "待機中…"}</p>
          )}
          {current.state === "error" && (
            <div className="flex flex-col gap-2">
              <p className="rounded bg-red-50 p-3 text-sm text-red-700">{current.error}</p>
              <button className="btn-secondary" onClick={() => void run(current)}>もう一度</button>
              <button className="btn-secondary" onClick={next}>この画像はやめる</button>
            </div>
          )}
          {current.state === "ready" && current.result && (
            <>
              {current.result.previewUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={current.result.previewUrl} alt="領収書" className="mb-3 max-h-48 w-full rounded object-contain" />
              )}
              {current.result.scanError && <p className="mb-2 rounded bg-amber-50 p-2 text-sm">{current.result.scanError}</p>}
              {dupInBatch && (
                <div className="mb-3 rounded-lg bg-orange-100 p-3 text-sm text-orange-900">
                  <p className="mb-2 font-bold">今回まとめて読んだ中に、日付・金額・支払先が同じ領収書があります。同じ領収書を2回読んだかもしれません。</p>
                  <button className="btn-primary w-full" disabled={skipping} onClick={skipDuplicate}>{skipping ? "飛ばしています…" : "重複なので飛ばす"}</button>
                  <p className="mt-1 text-xs">別の領収書なら、そのまま下で保存してください。</p>
                </div>
              )}
              <TransactionForm
                key={current.result.receiptId}
                profile={profile}
                accounts={accounts}
                initial={valuesFromScan(current.result.scan, accounts, current.result.receiptId)}
                lowConfidence={current.result.scan?.low_confidence}
                warnings={[
                  ...(current.result.scan?.doc_type === "not_receipt" ? ["領収書ではない画像かもしれません"] : []),
                  ...(current.result.scan?.warnings ?? []),
                ]}
                duplicateOf={current.result.duplicateOf}
                onSaved={next}
                onCancel={next}
              />
            </>
          )}
        </div>
      )}
    </section>
  );
}
