import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getGoogleAccessToken } from "@/lib/google/token";
import { batchUpdate, clearRanges, getSheetTitles, writeValues } from "@/lib/google/api";
import { accountSheet, expenseSheet, journalSheet, monthlySheet, SHEET_TABS, type JournalRow, type TxnRow } from "@/lib/domain/sheets";
import type { LedgerLine } from "@/lib/domain/aggregate";
import { supabaseAdmin } from "@/lib/supabase/server";

/** 指定した年度の内容でスプレッドシートを作り直す（アプリ → シートの一方向） */
export async function syncSpreadsheet(supabase: SupabaseClient, userId: string, year: number) {
  const admin = supabaseAdmin();
  try {
    const { data: profile } = await supabase.from("profiles").select("spreadsheet_id, fiscal_year_start_month").eq("user_id", userId).single();
    if (!profile?.spreadsheet_id) throw new Error("スプレッドシートがまだ作られていません");
    const { from, to } = fiscalRange(year, profile.fiscal_year_start_month);

    const [{ data: txns, error: e1 }, { data: ledger, error: e2 }] = await Promise.all([
      supabase.from("transactions")
        .select("txn_date, kind, counterparty, total_amount, business_ratio, payment_source, invoice_number, is_qualified_invoice, amount_10, amount_8, description, accounts(name), receipts(drive_web_link)")
        .is("deleted_at", null).gte("txn_date", from).lte("txn_date", to).order("txn_date"),
      supabase.from("ledger_lines")
        .select("entry_date, transaction_id, line_no, side, amount, account_name, category, description")
        .gte("entry_date", from).lte("entry_date", to)
        .order("entry_date").order("transaction_id").order("line_no"),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;

    type T = { txn_date: string; kind: "expense" | "income"; counterparty: string; total_amount: number; business_ratio: number;
      payment_source: TxnRow["paymentSource"]; invoice_number: string | null; is_qualified_invoice: boolean; amount_10: number | null;
      amount_8: number | null; description: string; accounts: { name: string } | null; receipts: { drive_web_link: string | null } | null };
    const rows: TxnRow[] = ((txns ?? []) as unknown as T[]).map((t) => ({
      txnDate: t.txn_date, kind: t.kind, counterparty: t.counterparty, accountName: t.accounts?.name ?? "",
      totalAmount: Number(t.total_amount), businessRatio: t.business_ratio, paymentSource: t.payment_source,
      invoiceNumber: t.invoice_number, isQualifiedInvoice: t.is_qualified_invoice,
      amount10: t.amount_10 == null ? null : Number(t.amount_10), amount8: t.amount_8 == null ? null : Number(t.amount_8),
      description: t.description, receiptLink: t.receipts?.drive_web_link ?? null,
    }));

    type L = { entry_date: string; transaction_id: string | null; side: "debit" | "credit"; amount: number; account_name: string;
      category: LedgerLine["category"]; description: string };
    const entryNos = new Map<string, number>();
    const jrows: JournalRow[] = ((ledger ?? []) as L[]).map((l) => {
      const k = `${l.entry_date}|${l.transaction_id}`;
      if (!entryNos.has(k)) entryNos.set(k, entryNos.size + 1);
      return { entryNo: entryNos.get(k)!, entryDate: l.entry_date, side: l.side, amount: Number(l.amount),
        accountName: l.account_name, category: l.category, description: l.description };
    });

    const { token } = await getGoogleAccessToken(userId);
    const id = profile.spreadsheet_id;
    const existing = new Set((await getSheetTitles(token, id)).map((s) => s.title));
    const missing = SHEET_TABS.filter((t) => !existing.has(t));
    if (missing.length) await batchUpdate(token, id, missing.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })));

    const tables: Record<(typeof SHEET_TABS)[number], (string | number)[][]> = {
      経費一覧: expenseSheet(rows),
      月次集計: monthlySheet(jrows),
      科目別集計: accountSheet(jrows),
      仕訳帳: journalSheet(jrows),
    };
    await clearRanges(token, id, SHEET_TABS.map((t) => `'${t}'`));
    await writeValues(token, id, SHEET_TABS.map((t) => ({ range: `'${t}'!A1`, values: tables[t] })));

    await admin.from("sheet_sync_state").upsert({ user_id: userId, dirty_since: null, last_synced_at: new Date().toISOString(), last_error: null });
    return { ok: true as const, rows: rows.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await admin.from("sheet_sync_state").upsert({ user_id: userId, last_error: msg.slice(0, 500) });
    return { ok: false as const, error: msg };
  }
}

export function fiscalRange(year: number, startMonth: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const from = `${year}-${pad(startMonth)}-01`;
  const endYear = startMonth === 1 ? year : year + 1;
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  return { from, to: `${endYear}-${pad(endMonth)}-${pad(lastDay)}` };
}

/** 日付から年度を出す（年度の始まりの年で表す） */
export function fiscalYearOf(date: string, startMonth: number): number {
  const [y, m] = date.split("-").map(Number);
  return m >= startMonth ? y : y - 1;
}
