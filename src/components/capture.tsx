"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { captureReceipt, type Captured, type ReceiptSource } from "@/lib/client/upload";
import { TransactionForm, valuesFromScan, type AccountOption } from "./transaction-form";
import { VideoCapture } from "./video-capture";

type Item = { file: File; source: ReceiptSource; state: "waiting" | "working" | "ready" | "error"; step?: string; result?: Captured; error?: string };

// 片手で：①「撮る」→ ②カメラで撮影 → ③「保存」
export function Capture({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<Item[]>([]);
  const current = queue[0];

  function add(files: FileList | File[] | null, source: ReceiptSource) {
    if (!files?.length) return;
    const items: Item[] = [...files].map((f) => ({ file: f, source: f.type === "application/pdf" ? "pdf" : source, state: "waiting" }));
    setQueue((q) => [...q, ...items]);
    // 並べた順に表示しつつ、読み取りは裏で進める
    items.forEach((it) => void run(it));
  }

  async function run(item: Item) {
    const update = (patch: Partial<Item>) => setQueue((q) => q.map((x) => (x.file === item.file ? { ...x, ...patch } : x)));
    update({ state: "working" });
    try {
      const result = await captureReceipt(item.file, item.source, (step) => update({ step }));
      update({ state: "ready", result });
    } catch (e) {
      update({ state: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  const next = () => { setQueue((q) => q.slice(1)); router.refresh(); };

  return (
    <section className="flex flex-col gap-3">
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files, "camera"); e.target.value = ""; }} />
      <input ref={gallery} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { add(e.target.files, "gallery"); e.target.value = ""; }} />

      {!current && (
        <>
          <button className="btn-primary h-28 text-xl" onClick={() => camera.current?.click()}>📷 領収書を撮る</button>
          <button className="btn-secondary" onClick={() => gallery.current?.click()}>写真・PDFから選ぶ（複数OK）</button>
          <VideoCapture onConfirm={(files) => add(files, "video")} />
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
              <TransactionForm
                key={current.result.receiptId}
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
