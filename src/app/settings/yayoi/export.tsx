"use client";
import { useState } from "react";

type Summary = { files: number; entries: number; rows: number; flagged: number; skipped: number; accountNames: string[] };

export function YayoiExport() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [sum, setSum] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(y: number) {
    setYear(y); setBusy(true); setErr(null); setSum(null);
    const res = await fetch(`/api/export/yayoi?year=${y}`);
    const b = await res.json().catch(() => ({ error: "読み込めませんでした" }));
    setBusy(false);
    if (res.ok) setSum(b); else setErr(b.error);
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex gap-2">
        {[thisYear, thisYear - 1].map((y) => (
          <button key={y} className={y === year && sum ? "btn-primary flex-1" : "btn-secondary flex-1"} disabled={busy} onClick={() => load(y)}>
            {y}年度
          </button>
        ))}
      </div>
      {busy && <p className="text-sm text-neutral-500">作成中…</p>}
      {err && <p className="text-sm text-red-700">{err}</p>}
      {sum && sum.entries === 0 && <p className="text-sm">{year}年度の取引はまだありません。</p>}
      {sum && sum.entries > 0 && (
        <>
          <p className="text-sm">
            {sum.entries} 件の仕訳（{sum.rows} 行）
            {sum.flagged > 0 && <>・うち {sum.flagged} 件は税率を推定（付箋付き）</>}
            {sum.skipped > 0 && <>・私用分だけの {sum.skipped} 件は除外</>}
          </p>
          {Array.from({ length: sum.files }, (_, i) => (
            <a key={i} className="btn-primary text-center" href={`/api/export/yayoi?year=${year}&part=${i + 1}`} download>
              弥生用ファイルを保存{sum.files > 1 ? `（${i + 1}/${sum.files}）` : ""}
            </a>
          ))}
          <p className="text-xs text-neutral-500">使っている勘定科目：{sum.accountNames.join("・")}</p>
        </>
      )}
    </section>
  );
}
