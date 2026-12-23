import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import iconv from "iconv-lite";
import { buildYayoiCsv, type YayoiTxn } from "@/lib/domain/yayoi";
import type { EntityType } from "@/lib/domain/accounts";
import { fiscalRange } from "./sheet-sync";

/** 年度の取引を弥生インポート形式にする（RLS で本人の取引だけが読まれる） */
export async function yayoiExport(supabase: SupabaseClient, userId: string, year: number) {
  const { data: profile, error: pe } = await supabase.from("profiles")
    .select("entity_type, consumption_tax_status, fiscal_year_start_month").eq("user_id", userId).single();
  if (pe || !profile) throw new Error("基本情報が読めませんでした");
  const { from, to } = fiscalRange(year, profile.fiscal_year_start_month);

  const [{ data: accounts, error: e1 }, { data: txns, error: e2 }] = await Promise.all([
    supabase.from("accounts").select("code, name"),
    supabase.from("transactions")
      .select("id, kind, txn_date, counterparty, description, total_amount, amount_10, amount_8, is_qualified_invoice, payment_source, business_ratio, withholding_tax, asset_treatment, asset_name, accounts(code, name)")
      .is("deleted_at", null).eq("status", "confirmed").gte("txn_date", from).lte("txn_date", to).order("txn_date"),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;

  type T = { id: string; kind: "expense" | "income"; txn_date: string; counterparty: string; description: string; total_amount: number;
    amount_10: number | null; amount_8: number | null; is_qualified_invoice: boolean; payment_source: YayoiTxn["paymentSource"];
    business_ratio: number; withholding_tax: number | null; asset_treatment: YayoiTxn["assetTreatment"]; asset_name: string;
    accounts: { code: string; name: string } | null };
  const rows: YayoiTxn[] = ((txns ?? []) as unknown as T[]).map((t) => ({
    id: t.id, kind: t.kind, txnDate: t.txn_date, counterparty: t.counterparty, description: t.description,
    totalAmount: Number(t.total_amount), amount10: t.amount_10 == null ? null : Number(t.amount_10),
    amount8: t.amount_8 == null ? null : Number(t.amount_8), isQualifiedInvoice: t.is_qualified_invoice,
    paymentSource: t.payment_source, businessRatio: t.business_ratio,
    accountCode: t.accounts?.code ?? "", accountName: t.accounts?.name ?? "",
    withholdingTax: t.withholding_tax == null ? null : Number(t.withholding_tax),
    assetTreatment: t.asset_treatment, assetName: t.asset_name,
  }));

  // 確定申告で使う：源泉徴収税額の合計と、弥生で固定資産の登録が要る物
  const withholdingTotal = rows.reduce((s, t) => s + (t.kind === "income" ? t.withholdingTax ?? 0 : 0), 0);
  const assets = rows.filter((t) => t.kind === "expense" && t.assetTreatment && t.assetTreatment !== "expense")
    .map((t) => ({ date: t.txnDate, name: t.assetName || t.description || t.counterparty, amount: t.totalAmount,
      treatment: t.assetTreatment!, businessRatio: t.businessRatio }));

  const csv = buildYayoiCsv(rows, {
    entity: profile.entity_type as EntityType,
    taxable: profile.consumption_tax_status === "taxable",
    accountNames: Object.fromEntries((accounts ?? []).map((a) => [a.code, a.name])),
  });
  return { ...csv, withholdingTotal, assets };
}

/** 弥生は Shift-JIS しか読めない。変換できない文字（絵文字など）は「?」になる */
export function toShiftJis(text: string): Buffer {
  return iconv.encode(text, "Shift_JIS");
}
