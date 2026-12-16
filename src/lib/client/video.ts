"use client";
import { contrast, paperBox, pickFrames, sampleTimes, sharpness, thumbnail, toGray, type FrameScore } from "@/lib/domain/video-frames";

// file：ドライブに残す原本（コマ全体）／ scanFile：読み取り用に領収書の部分だけ切り出したもの
export type ExtractedFrame = { time: number; file: File; scanFile: File; previewUrl: string; width: number; height: number; sharpness: number };

const MAX_PICKS = 30;
const ANALYZE_WIDTH = 160;

export type Box = { x: number; y: number; w: number; h: number };

/** 元の解像度のコマについて、領収書の範囲（少し余白つき）と、その部分のくっきり具合を測る */
export function measureFrame(full: HTMLCanvasElement): { box: Box; score: number } {
  const vw = full.width, vh = full.height;
  const aw = ANALYZE_WIDTH, ah = Math.max(1, Math.round((vh / vw) * aw));
  const small = document.createElement("canvas");
  small.width = aw;
  small.height = ah;
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(full, 0, 0, aw, ah);
  const b = paperBox(toGray(sctx.getImageData(0, 0, aw, ah).data, aw, ah));
  const sx = vw / aw, sy = vh / ah, mx = (b.x1 - b.x0) * 0.06, my = (b.y1 - b.y0) * 0.04;
  const x = Math.max(0, Math.floor((b.x0 - mx) * sx)), y = Math.max(0, Math.floor((b.y0 - my) * sy));
  const box = { x, y, w: Math.min(vw, Math.ceil((b.x1 + mx) * sx)) - x, h: Math.min(vh, Math.ceil((b.y1 + my) * sy)) - y };
  // 紙の部分を幅640pxで見たときのシャープさ
  const pw = Math.min(640, box.w), ph = Math.max(1, Math.round((box.h / box.w) * pw));
  const probe = document.createElement("canvas");
  probe.width = pw;
  probe.height = ph;
  const pctx = probe.getContext("2d", { willReadFrequently: true })!;
  pctx.drawImage(full, box.x, box.y, box.w, box.h, 0, 0, pw, ph);
  return { box, score: sharpness(toGray(pctx.getImageData(0, 0, pw, ph).data, pw, ph)) };
}

const toJpeg = (c: HTMLCanvasElement): Promise<Blob> =>
  new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("画像の作成に失敗しました"))), "image/jpeg", 0.95));

/** コマ全体（原本）と、領収書の部分だけ切り出した画像（読み取り用）を作る */
export async function frameFiles(full: HTMLCanvasElement, box: Box, name: string, time: number, score: number): Promise<ExtractedFrame> {
  const fullBlob = await toJpeg(full);
  const out = document.createElement("canvas");
  out.width = box.w;
  out.height = box.h;
  out.getContext("2d")!.drawImage(full, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  const cropBlob = await toJpeg(out);
  return {
    time,
    file: new File([fullBlob], name, { type: "image/jpeg", lastModified: Date.now() }),
    scanFile: new File([cropBlob], `crop_${name}`, { type: "image/jpeg", lastModified: Date.now() }),
    previewUrl: URL.createObjectURL(cropBlob),
    width: full.width,
    height: full.height,
    sharpness: score,
  };
}

function once(el: HTMLMediaElement, ok: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { cleanup(); reject(new Error("動画の読み込みに時間がかかりすぎました")); }, timeoutMs);
    const onOk = () => { cleanup(); resolve(); };
    const onErr = () => { cleanup(); reject(new Error("この動画は読み込めませんでした（形式に対応していない可能性があります）")); };
    const cleanup = () => { clearTimeout(t); el.removeEventListener(ok, onOk); el.removeEventListener("error", onErr); };
    el.addEventListener(ok, onOk);
    el.addEventListener("error", onErr);
  });
}

async function seek(video: HTMLVideoElement, time: number) {
  if (Math.abs(video.currentTime - time) < 0.001) return;
  const p = once(video, "seeked", 5000);
  video.currentTime = time;
  await p;
}

/** 動画から、領収書1枚につき1コマを取り出す（すべてスマホの中で処理する） */
export async function extractReceiptFrames(
  file: File,
  onProgress?: (ratio: number) => void,
): Promise<{ frames: ExtractedFrame[]; videoWidth: number; videoHeight: number }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const loaded = once(video, "loadeddata", 20000);
    video.src = url;
    video.load();
    await loaded;
    const { duration, videoWidth: vw, videoHeight: vh } = video;
    if (!vw || !vh) throw new Error("動画の大きさが分かりませんでした");
    const times = sampleTimes(duration);
    if (times.length === 0) throw new Error("動画の長さが分かりませんでした");

    // 1) 小さく縮めたコマで、シャープさと似ている度合いを測る
    const aw = ANALYZE_WIDTH;
    const ah = Math.max(1, Math.round((vh / vw) * aw));
    const small = document.createElement("canvas");
    small.width = aw;
    small.height = ah;
    const sctx = small.getContext("2d", { willReadFrequently: true })!;
    const scores: FrameScore[] = [];
    for (let i = 0; i < times.length; i++) {
      await seek(video, times[i]);
      sctx.drawImage(video, 0, 0, aw, ah);
      const g = toGray(sctx.getImageData(0, 0, aw, ah).data, aw, ah);
      scores.push({ time: times[i], sharpness: sharpness(g), contrast: contrast(g), thumb: thumbnail(g) });
      onProgress?.((i + 1) / times.length * 0.85);
    }

    // 2) 領収書ごとにいちばんシャープなコマを選ぶ
    const picked = pickFrames(scores).slice(0, MAX_PICKS);

    // 3) 選んだコマ（と次点のコマ）を元の解像度で見比べ、いちばん文字がくっきりしたものを使う。
    //    領収書の部分だけ切り出して保存・読み取りする（背景を減らすと文字が大きく写り、読み取りが正確になる）
    const full = document.createElement("canvas");
    full.width = vw;
    full.height = vh;
    const fctx = full.getContext("2d", { willReadFrequently: true })!;
    const frames: ExtractedFrame[] = [];
    for (let i = 0; i < picked.length; i++) {
      const p = picked[i];
      let best: { time: number; score: number; box: Box } | null = null;
      for (const t of [p.time, ...p.alternates]) {
        await seek(video, t);
        fctx.drawImage(video, 0, 0, vw, vh);
        const m = measureFrame(full);
        if (!best || m.score > best.score) best = { time: t, ...m };
      }
      await seek(video, best!.time);
      fctx.drawImage(video, 0, 0, vw, vh);
      const name = `video_${file.name.replace(/\.[^.]+$/, "")}_${best!.time.toFixed(2)}s.jpg`;
      frames.push(await frameFiles(full, best!.box, name, best!.time, best!.score));
      onProgress?.(0.85 + ((i + 1) / Math.max(1, picked.length)) * 0.15);
    }
    return { frames, videoWidth: vw, videoHeight: vh };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
