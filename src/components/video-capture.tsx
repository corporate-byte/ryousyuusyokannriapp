"use client";
import { useRef, useState } from "react";
import { extractReceiptFrames, type ExtractedFrame } from "@/lib/client/video";
import { LiveScan } from "./live-scan";
import { unlockShutter } from "@/lib/client/shutter";
import { previewScan, type Prescan, type ScanResult } from "@/lib/client/upload";
import { groupByContent, mergeScans } from "@/lib/domain/video-frames";
import { vendorKey } from "@/lib/domain/validate";

export type VideoPick = { file: File; prescan?: Prescan; merged?: ScanResult };

type Found = {
  frame: ExtractedFrame;
  prescan?: Prescan;
  scan?: ScanResult;     // まとめたコマの読み取り結果を合わせたもの
  merged: number;        // まとめたコマの数
  notReceipt: boolean;
};

const yen = (n: number | null | undefined) => (n == null ? "金額？" : `¥${n.toLocaleString("ja-JP")}`);

// まとめて撮る：
//  ・かざして連続撮影（アプリがカメラを直接使い、止めて映すたびに高画質の静止画を撮る）
//  ・撮影済みの動画から、1枚につき1コマを選ぶ
// どちらも、撮ったコマの内容を読み取り、日付・金額・支払先が同じものは1枚にまとめる（保存はまだしない）
export function VideoCapture({ onConfirm }: { onConfirm: (picks: VideoPick[]) => void }) {
  const [live, setLive] = useState(false);
  const library = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [found, setFound] = useState<Found[] | null>(null);
  const [allFrames, setAllFrames] = useState<ExtractedFrame[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [lowRes, setLowRes] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handle(file: File | undefined) {
    if (!file) return;
    setError(null);
    setNote(null);
    setFound(null);
    setProgress(0);
    setStatus("動画から領収書を探しています…");
    try {
      const r = await extractReceiptFrames(file, setProgress);
      await process(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStatus(null);
    }
  }

  async function fromLive(frames: ExtractedFrame[], w: number, h: number) {
    setLive(false);
    if (frames.length === 0) return;
    setError(null);
    setNote(null);
    setFound(null);
    try {
      await process({ frames, videoWidth: w, videoHeight: h });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStatus(null);
    }
  }

  async function process(r: { frames: ExtractedFrame[]; videoWidth: number; videoHeight: number }) {
    {
      setAllFrames(r.frames);
      // 電帳法のスキャナ保存は200dpi以上。短い辺が1080px未満だと足りないことがある
      setLowRes(Math.min(r.videoWidth, r.videoHeight) < 1080);
      if (r.frames.length === 0) {
        setError("領収書がうまく見つかりませんでした。1枚ずつ2秒ほど止めて撮り直してください");
        return;
      }

      // 内容を読み取る（3枚ずつ並行）。上限に達した・失敗したコマは、保存時に改めて読む
      setStatus("内容を読み取っています…");
      setProgress(0);
      const scans: (Prescan | null)[] = new Array(r.frames.length).fill(null);
      let done = 0;
      let stopped: string | null = null;
      let nextIdx = 0;
      const worker = async () => {
        while (nextIdx < r.frames.length && !stopped) {
          const i = nextIdx++;
          try {
            scans[i] = await previewScan(r.frames[i].scanFile);
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (/上限/.test(msg)) stopped = msg;
          }
          setProgress(++done / r.frames.length);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      if (stopped) setNote(stopped);

      const groups = groupByContent(r.frames.map((f, i) => {
        const s = scans[i]?.result;
        return {
          sharpness: f.sharpness,
          key: s && (s.date || s.total != null) ? { date: s.date, total: s.total, vendor: s.vendor } : null,
          lowCount: s?.low_confidence.length ?? 99,
          notReceipt: s?.doc_type === "not_receipt",
        };
      }), vendorKey);
      const list: Found[] = groups.map((g) => {
        const read = g.members.flatMap((m) => (scans[m] ? [{ m, s: scans[m]!.result }] : []));
        const bestPos = read.findIndex((x) => x.m === g.best);
        return {
        frame: r.frames[g.best],
        prescan: scans[g.best] ?? undefined,
        scan: read.length > 1 && bestPos >= 0 ? mergeScans(read.map((x) => x.s), bestPos) : scans[g.best]?.result,
        merged: g.members.length,
        notReceipt: scans[g.best]?.result.doc_type === "not_receipt",
        };
      });
      setFound(list);
      setSelected(new Set(list.flatMap((f, i) => (f.notReceipt ? [] : [i]))));
    }
  }

  function close() {
    allFrames.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    setAllFrames([]);
    setFound(null);
    setError(null);
    setNote(null);
  }

  const toggle = (i: number) => setSelected((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const mergedTotal = found?.reduce((a, f) => a + f.merged - 1, 0) ?? 0;

  return (
    <div className="flex flex-col gap-2">
      {/* 撮影済みの動画（写真アプリ・ファイル）から選ぶ */}
      <input ref={library} type="file" accept="video/*" hidden
        onChange={(e) => { void handle(e.target.files?.[0]); e.target.value = ""; }} />

      {!found && status === null && (
        <>
          <div className="flex gap-2">
            <button className="btn-secondary flex-[3]" onClick={() => { unlockShutter(); setLive(true); }}>📸 かざして連続で撮る</button>
            <button className="btn-secondary flex-[2]" onClick={() => library.current?.click()}>撮った動画から</button>
          </div>
          <p className="hint text-center">レシートを1枚ずつかざして止めるだけで、自動で撮ります</p>
        </>
      )}

      {live && <LiveScan onDone={(f, w, h) => void fromLive(f, w, h)} onCancel={() => setLive(false)} />}

      {status !== null && (
        <div className="rounded-xl border p-4 text-center text-sm text-neutral-600">
          {status} {Math.round(progress * 100)}%
          <div className="mt-2 h-2 rounded bg-neutral-200"><div className="h-2 rounded bg-blue-700" style={{ width: `${progress * 100}%` }} /></div>
        </div>
      )}

      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {found && found.length > 0 && (
        <div className="rounded-xl border p-3">
          <p className="mb-1 text-sm font-bold">領収書が {found.length} 枚見つかりました</p>
          {mergedTotal > 0 && <p className="mb-2 text-xs text-neutral-600">同じ領収書が写っていたコマ（{mergedTotal}コマ）は1枚にまとめました。</p>}
          <p className="mb-2 text-xs text-neutral-600">違うものはタップして外してください。</p>
          {note && <p className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-900">{note}（残りはまとめずに表示しています）</p>}
          {lowRes && (
            <p className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-900">
              画質が低めです（短い辺が1080px未満）。電子帳簿保存法の原本として残すなら、写真で1枚ずつ撮るのが確実です。
            </p>
          )}
          <div className="grid grid-cols-3 gap-2">
            {found.map((f, i) => {
              const s = f.scan;
              return (
                <button key={f.frame.time} type="button" onClick={() => toggle(i)}
                  className={`relative overflow-hidden rounded border-2 text-left ${selected.has(i) ? "border-blue-700" : "border-transparent opacity-40"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.frame.previewUrl} alt={`${f.frame.time.toFixed(1)}秒`} className="aspect-[3/4] w-full object-cover" />
                  {selected.has(i) && <span className="absolute left-1 top-1 rounded-full bg-blue-700 px-1.5 text-xs text-white">✓</span>}
                  {f.merged > 1 && <span className="absolute right-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">{f.merged}コマ→1</span>}
                  <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1 text-[10px] leading-tight text-white">
                    {f.notReceipt ? "領収書ではなさそう" : s ? <>{s.vendor ?? "支払先？"}<br />{yen(s.total)} {s.date?.slice(5) ?? ""}</> : `${f.frame.time.toFixed(1)}s`}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2">
            <button className="btn-secondary flex-1" onClick={close}>やめる</button>
            <button className="btn-primary flex-[2]" disabled={selected.size === 0}
              onClick={() => { onConfirm(found.filter((_, i) => selected.has(i)).map((f) => ({ file: f.frame.file, prescan: f.prescan, merged: f.merged > 1 ? f.scan : undefined }))); close(); }}>
              この {selected.size} 枚を保存へ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
