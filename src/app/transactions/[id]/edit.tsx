"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TransactionForm, valuesFromScan, type AccountOption, type FormValues, type TaxProfile } from "@/components/transaction-form";
import type { ScanResult } from "@/lib/client/upload";

type Hist = { action: string; changed_at: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null };
const WATCH = ["txn_date", "counterparty", "total_amount", "account_id", "business_ratio", "payment_source", "invoice_number", "amount_10", "amount_8", "description"];
const LABEL: Record<string, string> = { txn_date: "日付", counterparty: "取引先", total_amount: "金額", account_id: "科目", business_ratio: "事業割合",
  payment_source: "支払方法", invoice_number: "登録番号", amount_10: "10%対象", amount_8: "8%対象", description: "内容" };

export function EditTransaction({ profile, accounts, initial, receiptLink, history, isNew, receiptId, scan }: {
  profile: TaxProfile; accounts: AccountOption[]; initial?: FormValues; receiptLink: string | null; history: Hist[];
  isNew?: boolean; receiptId?: string; scan?: ScanResult | null;
}) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const name = (id: unknown) => accounts.find((a) => a.id === id)?.name ?? String(id ?? "");
  const show = (k: string, v: unknown) => (k === "account_id" ? name(v) : v == null || v === "" ? "（なし）" : String(v));

  return (
    <main className="mx-auto max-w-md p-4 pb-10">
      <button className="mb-3 text-sm text-blue-700" onClick={() => router.back()}>← 戻る</button>
      {receiptLink && <a href={receiptLink} target="_blank" rel="noreferrer" className="mb-3 block text-sm text-blue-700">領収書の画像を見る ↗</a>}
      <TransactionForm
        profile={profile}
        accounts={accounts}
        initial={initial ?? valuesFromScan(scan ?? null, accounts, receiptId!)}
        lowConfidence={isNew ? scan?.low_confidence : []}
        onSaved={() => { router.push("/transactions"); router.refresh(); }}
      />
      {!isNew && initial?.id && (
        <button className="mt-6 w-full text-sm text-red-700" disabled={deleting} onClick={async () => {
          if (!confirm("この取引を取り消しますか？（記録と履歴は残ります）")) return;
          setDeleting(true);
          const res = await fetch(`/api/transactions/${initial.id}`, { method: "DELETE" });
          if (res.ok) { router.push("/transactions"); router.refresh(); } else { setDeleting(false); alert((await res.json()).error); }
        }}>この取引を取り消す</button>
      )}
      {history.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-bold">訂正・削除の履歴</h2>
          <ul className="space-y-2 text-xs text-neutral-600">
            {history.map((h, i) => {
              const diffs = h.action === "update" && h.old_data && h.new_data
                ? WATCH.filter((k) => JSON.stringify(h.old_data![k]) !== JSON.stringify(h.new_data![k])) : [];
              return (
                <li key={i}>
                  {new Date(h.changed_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}{" "}
                  {h.action === "insert" ? "登録" : h.action === "soft_delete" ? "取り消し" : "訂正"}
                  {diffs.map((k) => <div key={k} className="pl-3">{LABEL[k]}：{show(k, h.old_data![k])} → {show(k, h.new_data![k])}</div>)}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </main>
  );
}
