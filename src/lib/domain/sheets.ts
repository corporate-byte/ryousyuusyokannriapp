// スプレッドシートに書き出す表（2次元配列）を作る。アプリのDBが正、シートは毎回作り直す。

import { PAYMENT_SOURCE_LABEL, type PaymentSource } from "./accounts";
import { businessPortion } from "./journal";
import { monthlyByAccount, type LedgerLine } from "./aggregate";

export const SHEET_TABS = ["経費一覧", "月次集計", "科目別集計", "仕訳帳"] as const;

export type TxnRow = {
  txnDate: string;
  kind: "expense" | "income";
  counterparty: string;
  accountName: string;
  totalAmount: number;
  businessRatio: number;
  paymentSource: PaymentSource;
  invoiceNumber: string | null;
  isQualifiedInvoice: boolean;
  amount10: number | null;
  amount8: number | null;
  description: string;
  receiptLink: string | null;
};

export type JournalRow = LedgerLine & { entryNo: number; description: string };

/** USER_ENTERED で書くため、文字列が数式として解釈されないようにする */
export function safeText(s: string | null | undefined): string {
  const v = s ?? "";
  return /^[=+\-@]/.test(v) ? `'${v}` : v;
}

function link(url: string | null): string {
  if (!url || !/^https:\/\//.test(url)) return "";
  return `=HYPERLINK("${url.replace(/"/g, '""')}","画像")`;
}

export function expenseSheet(rows: TxnRow[]): (string | number)[][] {
  const header = ["日付", "区分", "支払先・取引先", "勘定科目", "金額(税込)", "事業割合%", "経費にする額",
    "支払方法", "登録番号", "適格請求書", "10%対象", "8%対象", "内容", "領収書"];
  const body = [...rows]
    .sort((a, b) => a.txnDate.localeCompare(b.txnDate))
    .map((r) => [
      r.txnDate,
      r.kind === "expense" ? "経費" : "売上",
      safeText(r.counterparty),
      safeText(r.accountName),
      r.totalAmount,
      r.kind === "expense" ? r.businessRatio : "",
      r.kind === "expense" ? businessPortion(r.totalAmount, r.businessRatio) : "",
      PAYMENT_SOURCE_LABEL[r.paymentSource],
      r.invoiceNumber ?? "",
      r.isQualifiedInvoice ? "○" : "",
      r.amount10 ?? "",
      r.amount8 ?? "",
      safeText(r.description),
      link(r.receiptLink),
    ]);
  return [header, ...body];
}

export function monthlySheet(lines: LedgerLine[]): (string | number)[][] {
  const r = monthlyByAccount(lines);
  const months = r.months;
  const sum = (cat: "revenue" | "expense", m: string) =>
    r.rows.filter((x) => x.category === cat).reduce((s, x) => s + (x.byMonth[m] ?? 0), 0);
  const header = ["", ...months, "合計"];
  const row = (label: string, f: (m: string) => number) => {
    const vals = months.map(f);
    return [label, ...vals, vals.reduce((a, b) => a + b, 0)];
  };
  return [
    header,
    row("売上", (m) => sum("revenue", m)),
    row("経費", (m) => sum("expense", m)),
    row("差引（利益の目安）", (m) => sum("revenue", m) - sum("expense", m)),
  ];
}

export function accountSheet(lines: LedgerLine[]): (string | number)[][] {
  const r = monthlyByAccount(lines);
  return [
    ["区分", "勘定科目", ...r.months, "合計"],
    ...r.rows.map((x) => [
      x.category === "revenue" ? "収益" : "費用",
      safeText(x.accountName),
      ...r.months.map((m) => x.byMonth[m] ?? 0),
      x.total,
    ]),
  ];
}

export function journalSheet(rows: JournalRow[]): (string | number)[][] {
  const header = ["No", "日付", "借方科目", "借方金額", "貸方科目", "貸方金額", "摘要"];
  const out: (string | number)[][] = [header];
  const byEntry = new Map<number, JournalRow[]>();
  for (const r of rows) byEntry.set(r.entryNo, [...(byEntry.get(r.entryNo) ?? []), r]);
  for (const [no, ls] of [...byEntry.entries()].sort((a, b) => a[0] - b[0])) {
    const d = ls.filter((l) => l.side === "debit");
    const c = ls.filter((l) => l.side === "credit");
    const n = Math.max(d.length, c.length);
    for (let i = 0; i < n; i++) {
      out.push([
        i === 0 ? no : "",
        i === 0 ? ls[0].entryDate : "",
        safeText(d[i]?.accountName), d[i]?.amount ?? "",
        safeText(c[i]?.accountName), c[i]?.amount ?? "",
        i === 0 ? safeText(ls[0].description) : "",
      ]);
    }
  }
  return out;
}
