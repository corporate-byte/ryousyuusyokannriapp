"use client";
import { useRef, useState } from "react";
import { extractReceiptFrames, type ExtractedFrame } from "@/lib/client/video";

// 動画モード：レシートを1枚ずつ映した動画から、1枚につき1コマを選ぶ
export function VideoCapture({ onConfirm }: { onConfirm: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [frames, setFrames] = useState<ExtractedFrame[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [lowRes, setLowRes] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle(file: File | undefined) {
    if (!file) return;
    setError(null);
    setFrames(null);
    setProgress(0);
    try {
      const r = await extractReceiptFrames(file, setProgress);
      setFrames(r.frames);
      setSelected(new Set(r.frames.map((_, i) => i)));
      // 電帳法のスキャナ保存は200dpi以上。短い辺が1080px未満だと足りないことがある
      setLowRes(Math.min(r.videoWidth, r.videoHeight) < 1080);
      if (r.frames.length === 0) setError("領収書がうまく見つかりませんでした。1枚ずつ2秒ほど止めて撮り直してください");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  }

  function close() {
    frames?.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    setFrames(null);
    setError(null);
  }

  const toggle = (i: number) => setSelected((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  return (
    <div className="flex flex-col gap-2">
      <input ref={input} type="file" accept="video/*" capture="environment" hidden
        onChange={(e) => { void handle(e.target.files?.[0]); e.target.value = ""; }} />

      {!frames && progress === null && (
        <>
          <button className="btn-secondary" onClick={() => input.current?.click()}>🎥 動画でまとめて撮る</button>
          <p className="hint text-center">レシートを並べて、1枚ずつ2秒ほど止めながら映してください</p>
        </>
      )}

      {progress !== null && (
        <div className="rounded-xl border p-4 text-center text-sm text-neutral-600">
          動画から領収書を探しています… {Math.round(progress * 100)}%
          <div className="mt-2 h-2 rounded bg-neutral-200"><div className="h-2 rounded bg-blue-700" style={{ width: `${progress * 100}%` }} /></div>
        </div>
      )}

      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {frames && frames.length > 0 && (
        <div className="rounded-xl border p-3">
          <p className="mb-2 text-sm">{frames.length} 枚見つかりました。違うものはタップして外してください。</p>
          {lowRes && (
            <p className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-900">
              動画の画質が低めです。電子帳簿保存法の原本として残すなら、カメラの設定を 4K か 1080p にするか、写真で撮るのが確実です。
            </p>
          )}
          <div className="grid grid-cols-3 gap-2">
            {frames.map((f, i) => (
              <button key={f.time} type="button" onClick={() => toggle(i)}
                className={`relative overflow-hidden rounded border-2 ${selected.has(i) ? "border-blue-700" : "border-transparent opacity-40"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.previewUrl} alt={`${f.time.toFixed(1)}秒`} className="aspect-[3/4] w-full object-cover" />
                <span className="absolute bottom-0 right-0 bg-black/60 px-1 text-[10px] text-white">{f.time.toFixed(1)}s</span>
                {selected.has(i) && <span className="absolute left-1 top-1 rounded-full bg-blue-700 px-1.5 text-xs text-white">✓</span>}
              </button>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button className="btn-secondary flex-1" onClick={close}>やめる</button>
            <button className="btn-primary flex-[2]" disabled={selected.size === 0}
              onClick={() => { onConfirm(frames.filter((_, i) => selected.has(i)).map((f) => f.file)); close(); }}>
              この {selected.size} 枚を読み取る
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
