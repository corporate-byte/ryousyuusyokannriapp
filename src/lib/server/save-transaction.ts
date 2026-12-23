import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { buildJournalLines, JournalError } from "@/lib/domain/journal";
import { isIsoDate, isValidInvoiceNumberFormat, normalizeInvoiceNumber, taxFromInclusive, vendorKey } from "@/lib/domain/validate";
import type { EntityType } from "@/lib/domain/accounts";
import { isCapitalized } from "@/lib/domain/assets";

const intOrNull = z.union([z.number().int().nonnegative(), z.null()]).optional().transform((v) => v ?? null);

export const transactionSchema = z.object({
  id: z.string().uuid().optional(),
  kind: z.enum(["expense", "income"]),
  txn_date: z.string().refine(isIsoDate, "日付が正しくありません"),
  counterparty: z.string().trim().max(200).default(""),
  total_amount: z.number().int().positive("金額を入れてください").max(10_000_000_000),
  amount_10: intOrNull,
  amount_8: intOrNull,
  invoice_number: z.string().optional().nullable(),
  payment_source: z.enum(["cash", "bank", "card", "owner", "e_money", "receivable"]),
  account_id: z.string().uuid(),
  business_ratio: z.number().int().min(0).max(100).default(100),
  description: z.string().max(500).default(""),
  memo: z.string().max(2000).default(""),
  receipt_id: z.string().uuid().optional().nullable(),
  remember_vendor: z.boolean().default(true),
  withholding_tax: intOrNull,
  asset_treatment: z.enum(["expense", "small_special", "lump_3y", "depreciate"]).optional().nullable(),
  asset_name: z.string().trim().max(100).default(""),
});
export type TransactionPayload = z.input<typeof transactionSchema>;

export class SaveError extends Error {}

export async function saveTransaction(supabase: SupabaseClient, userId: string, input: unknown) {
  const parsed = transactionSchema.safeParse(input);
  if (!parsed.success) throw new SaveError(parsed.error.issues[0]?.message ?? "入力を確認してください");
  const t = parsed.data;

  if ((t.amount_10 ?? 0) + (t.amount_8 ?? 0) > t.total_amount) {
    throw new SaveError("税率ごとの金額の合計が、合計金額を超えています");
  }
  const invoice = normalizeInvoiceNumber(t.invoice_number);
  if (invoice && !isValidInvoiceNumberFormat(invoice)) throw new SaveError("登録番号は T＋13桁 です");

  const [{ data: profile }, { data: accounts }] = await Promise.all([
    supabase.from("profiles").select("entity_type").eq("user_id", userId).single(),
    supabase.from("accounts").select("id, code, category").eq("user_id", userId),
  ]);
  if (!profile) throw new SaveError("初期設定が終わっていません");
  const byId = new Map((accounts ?? []).map((a) => [a.id as string, a]));
  const byCode = new Map((accounts ?? []).map((a) => [a.code as string, a]));
  const main = byId.get(t.account_id);
  if (!main) throw new SaveError("勘定科目が見つかりません");
  if (t.kind === "expense" && main.category !== "expense") throw new SaveError("経費の科目を選んでください");
  if (t.kind === "income" && main.category !== "revenue") throw new SaveError("売上の科目を選んでください");
  const withholding = t.kind === "income" ? (t.withholding_tax || null) : null;
  const assetTreatment = t.kind === "expense" ? (t.asset_treatment ?? null) : null;

  let lines;
  try {
    lines = buildJournalLines(
      { kind: t.kind, totalAmount: t.total_amount, accountCode: main.code, paymentSource: t.payment_source,
        businessRatio: t.kind === "income" ? 100 : t.business_ratio,
        withholdingTax: withholding ?? 0, capitalize: isCapitalized(assetTreatment) },
      profile.entity_type as EntityType,
    );
  } catch (e) {
    if (e instanceof JournalError) throw new SaveError(e.message);
    throw e;
  }
  const p_lines = lines.map((l) => {
    const acc = byCode.get(l.accountCode);
    if (!acc) throw new SaveError(`勘定科目「${l.accountCode}」がありません。設定画面で科目を確認してください`);
    return { side: l.side, account_id: acc.id, amount: l.amount };
  });

  const p_txn = {
    id: t.id ?? "",
    kind: t.kind,
    txn_date: t.txn_date,
    counterparty: t.counterparty,
    total_amount: t.total_amount,
    amount_10: t.amount_10,
    amount_8: t.amount_8,
    tax_10: taxFromInclusive(t.amount_10, 0.1),
    tax_8: taxFromInclusive(t.amount_8, 0.08),
    invoice_number: invoice ?? "",
    is_qualified_invoice: !!invoice,
    payment_source: t.payment_source,
    account_id: t.account_id,
    business_ratio: t.kind === "income" ? 100 : t.business_ratio,
    description: t.description,
    memo: t.memo,
    receipt_id: t.receipt_id ?? "",
    status: "confirmed",
    withholding_tax: withholding,
    asset_treatment: assetTreatment ?? "",
    asset_name: assetTreatment && assetTreatment !== "expense" ? t.asset_name : "",
  };
  const { data: id, error } = await supabase.rpc("save_transaction", { p_txn, p_lines });
  if (error) throw new SaveError(error.message);

  // 学習：この支払先は次からこの科目・割合を提案する
  const key = vendorKey(t.counterparty);
  if (t.remember_vendor && key) {
    await supabase.from("vendor_rules").upsert({
      user_id: userId, vendor_key: key, account_id: t.account_id, business_ratio: t.business_ratio, updated_at: new Date().toISOString(),
    });
  }
  return id as string;
}
