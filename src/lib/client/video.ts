"use client";
import { contrast, pickFrames, sampleTimes, sharpness, thumbnail, toGray, type FrameScore } from "@/lib/domain/video-frames";

export type ExtractedFrame = { time: number; file: File; previewUrl: string; width: number; height: number; sharpness: number };

const MAX_PICKS = 30;
const ANALYZE_WIDTH = 160;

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

    // 3) 選んだコマだけ、元の解像度で画像にする
    const full = document.createElement("canvas");
    full.width = vw;
    full.height = vh;
    const fctx = full.getContext("2d")!;
    const frames: ExtractedFrame[] = [];
    for (let i = 0; i < picked.length; i++) {
      const p = picked[i];
      await seek(video, p.time);
      fctx.drawImage(video, 0, 0, vw, vh);
      const blob: Blob = await new Promise((res, rej) => full.toBlob((b) => (b ? res(b) : rej(new Error("画像の作成に失敗しました"))), "image/jpeg", 0.92));
      const name = `video_${file.name.replace(/\.[^.]+$/, "")}_${p.time.toFixed(2)}s.jpg`;
      frames.push({
        time: p.time,
        file: new File([blob], name, { type: "image/jpeg", lastModified: Date.now() }),
        previewUrl: URL.createObjectURL(blob),
        width: vw,
        height: vh,
        sharpness: p.sharpness,
      });
      onProgress?.(0.85 + ((i + 1) / Math.max(1, picked.length)) * 0.15);
    }
    return { frames, videoWidth: vw, videoHeight: vh };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
