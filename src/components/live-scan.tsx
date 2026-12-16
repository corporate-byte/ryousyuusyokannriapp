"use client";
import { useEffect, useRef, useState } from "react";
import { frameFiles, measureFrame, type Box, type ExtractedFrame } from "@/lib/client/video";
import { contrast, createLiveTrigger, looksLikeReceipt, sharpness, thumbnail, toGray } from "@/lib/domain/video-frames";
import { playShutter } from "@/lib/client/shutter";

const ANALYZE_WIDTH = 160;
const TICK_MS = 150;

// かざして連続撮影：アプリが直接カメラを使い、レシートを止めて映すたびに高画質の静止画を自動で撮る。
// （スマホの動画は保存時に圧縮されて文字がつぶれるため、動画は使わない）
export function LiveScan({ onDone, onCancel }: { onDone: (frames: ExtractedFrame[], w: number, h: number) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const framesRef = useRef<ExtractedFrame[]>([]);
  const busy = useRef(false);
  const trigger = useRef(createLiveTrigger());
  const lastThumb = useRef<Float32Array | null>(null);
  const [count, setCount] = useState(0);
  const [progress, setProgress] = useState(0);
  const [flash, setFlash] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [seeing, setSeeing] = useState<"none" | "receipt" | "moving" | "taken">("none");
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<string>("");

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const small = document.createElement("canvas");
    const sctx = small.getContext("2d", { willReadFrequently: true })!;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        // ピントを合わせ続ける設定があれば使う
        const caps = (track.getCapabilities?.() ?? {}) as { focusMode?: string[] };
        if (caps.focusMode?.includes("continuous")) {
          await track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
        }
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        setRes(`${v.videoWidth}×${v.videoHeight}`);
        loop();
      } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        setError(name === "NotAllowedError"
          ? "カメラの使用が許可されていません。ブラウザの設定でこのサイトのカメラを許可してください"
          : "カメラを起動できませんでした");
      }
    })();

    function loop() {
      if (stopped) return;
      const v = videoRef.current;
      if (v && v.readyState >= 2 && !busy.current) {
        const aw = ANALYZE_WIDTH, ah = Math.max(1, Math.round((v.videoHeight / v.videoWidth) * aw));
        small.width = aw;
        small.height = ah;
        sctx.drawImage(v, 0, 0, aw, ah);
        const g = toGray(sctx.getImageData(0, 0, aw, ah).data, aw, ah);
        const f = { sharpness: sharpness(g), contrast: contrast(g), thumb: thumbnail(g), receipt: looksLikeReceipt(g) };
        lastThumb.current = f.thumb;
        if (trigger.current.feed(f) === "capture") void capture();
        setProgress(trigger.current.progress());
        setSeeing(!trigger.current.isArmed() ? "taken" : !f.receipt ? "none" : trigger.current.progress() > 0 ? "receipt" : "moving");
      }
      timer = setTimeout(loop, TICK_MS);
    }

    return () => {
      stopped = true;
      clearTimeout(timer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  /** 元の解像度で3コマ撮って、いちばんくっきりしたものを残す */
  async function capture() {
    const v = videoRef.current;
    if (!v || busy.current) return;
    busy.current = true;
    try {
      let best: { canvas: HTMLCanvasElement; box: Box; score: number } | null = null;
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise((r) => setTimeout(r, 90));
        const c = document.createElement("canvas");
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        c.getContext("2d")!.drawImage(v, 0, 0);
        const m = measureFrame(c);
        if (!best || m.score > best.score) best = { canvas: c, ...m };
      }
      const n = framesRef.current.length + 1;
      // 撮れたことが分かるように：音・白く光る・振動・大きく表示
      playShutter();
      setFlash(true);
      setTimeout(() => setFlash(false), 180);
      navigator.vibrate?.(60);
      setToast(`✓ ${n}枚目を撮りました`);
      setTimeout(() => setToast(null), 1400);
      const stamp = new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Tokyo" }).replace(/:/g, "");
      framesRef.current.push(await frameFiles(best!.canvas, best!.box, `scan_${stamp}_${n}.jpg`, n, best!.score));
      setCount(framesRef.current.length);
    } finally {
      busy.current = false;
    }
  }

  function manual() {
    if (lastThumb.current) trigger.current.markTaken(lastThumb.current);
    setSeeing("taken");
    void capture();
  }

  function finish() {
    const v = videoRef.current;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    onDone(framesRef.current, v?.videoWidth ?? 0, v?.videoHeight ?? 0);
  }

  function cancel() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    framesRef.current.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    onCancel();
  }

  const last = framesRef.current.at(-1);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center justify-between px-4 pb-2 pt-[max(env(safe-area-inset-top),12px)]">
        <button className="rounded-lg px-3 py-2 text-sm" onClick={cancel}>やめる</button>
        <span className="text-sm">{count} 枚撮影</span>
        <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold disabled:opacity-40" disabled={count === 0 && !error} onClick={finish}>完了</button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
        {flash && <div className="absolute inset-0 bg-white/80" />}
        {toast && (
          <div className="absolute inset-x-0 top-1/3 flex justify-center">
            <span className="rounded-2xl bg-green-600/95 px-6 py-4 text-xl font-bold shadow-lg">{toast}</span>
          </div>
        )}
        {!toast && !error && (
          <div className="absolute inset-x-0 top-6 flex justify-center">
            <span className={`rounded-full px-4 py-1.5 text-sm font-bold ${seeing === "receipt" ? "bg-green-600/90" : seeing === "taken" ? "bg-blue-600/90" : "bg-black/60"}`}>
              {seeing === "receipt" ? "そのまま止めて…" : seeing === "taken" ? "撮影済み・次のレシートに替えてください" : seeing === "moving" ? "レシートを止めてください" : "レシートを画面いっぱいに映してください"}
            </span>
          </div>
        )}
        {/* 撮るまでの進み具合 */}
        <div className="absolute inset-x-6 top-2 h-2 overflow-hidden rounded bg-white/30">
          <div className="h-full bg-green-400 transition-[width] duration-150" style={{ width: `${progress * 100}%` }} />
        </div>
        {error && <p className="absolute inset-x-4 top-12 rounded bg-red-600/90 p-3 text-sm">{error}</p>}
        {last && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={last.previewUrl} alt="直前に撮った領収書" className="absolute bottom-3 left-3 h-20 w-16 rounded border-2 border-white object-cover" />
        )}
      </div>

      <div className="flex flex-col items-center gap-2 px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3">
        <p className="text-center text-xs text-white/80">
          レシートだけを自動で撮ります。うまく撮れないときは下の丸ボタンで撮れます。{res && <span className="text-white/50">（{res}）</span>}
        </p>
        <button aria-label="手動で撮る" onClick={manual}
          className="h-16 w-16 rounded-full border-4 border-white bg-white/20 active:bg-white/60" />
      </div>
    </div>
  );
}
