import { notFound } from "next/navigation";
import { appContext } from "@/lib/server/context";
import { EditTransaction } from "./edit";
import type { FormValues } from "@/components/transaction-form";
import { taxProfileOf } from "@/lib/server/context";

export default async function TransactionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ receipt?: string }> }) {
  const { id } = await params;
  const { receipt } = await searchParams;
  const { supabase, accounts, profile } = await appContext();
  const tax = taxProfileOf(profile);

  // 確認待ちの領収書から新しく入力する
  if (id === "new") {
    if (!receipt) notFound();
    const [{ data: r }, { data: ex }] = await Promise.all([
      supabase.from("receipts").select("id, drive_web_link").eq("id", receipt).single(),
      supabase.from("receipt_extractions").select("result").eq("receipt_id", receipt).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!r) notFound();
    return <EditTransaction profile={tax} accounts={accounts} receiptLink={r.drive_web_link} history={[]} isNew receiptId={r.id} scan={ex?.result ?? null} />;
  }

  const { data: t } = await supabase.from("transactions").select("*, receipts(drive_web_link)").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!t) notFound();
  const { data: hist } = await supabase.from("audit_log").select("action, changed_at, old_data, new_data")
    .eq("table_name", "transactions").eq("row_id", id).order("changed_at", { ascending: false }).limit(30);

  const initial: FormValues = {
    id: t.id, kind: t.kind, txn_date: t.txn_date, counterparty: t.counterparty, total_amount: String(t.total_amount),
    amount_10: t.amount_10?.toString() ?? "", amount_8: t.amount_8?.toString() ?? "", invoice_number: t.invoice_number ?? "",
    payment_source: t.payment_source, account_id: t.account_id, business_ratio: t.business_ratio,
    description: t.description, memo: t.memo, receipt_id: t.receipt_id,
    withholding_tax: t.withholding_tax?.toString() ?? "", asset_treatment: t.asset_treatment ?? "", asset_name: t.asset_name ?? "",
  };
  return <EditTransaction profile={tax} accounts={accounts} initial={initial} receiptLink={t.receipts?.drive_web_link ?? null} history={hist ?? []} />;
}
