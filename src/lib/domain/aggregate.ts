// 帳簿の集計（月別・科目別）。仕訳行を正として集計する。

export type LedgerLine = {
  entryDate: string;          // YYYY-MM-DD
  side: "debit" | "credit";
  accountName: string;
  category: "asset" | "liability" | "equity" | "revenue" | "expense";
  amount: number;
};

/** 科目ごとの発生額（費用は借方−貸方、収益は貸方−借方） */
function signedAmount(l: LedgerLine): number {
  if (l.category === "expense" || l.category === "asset") return l.side === "debit" ? l.amount : -l.amount;
  return l.side === "credit" ? l.amount : -l.amount;
}

export type MonthlyByAccount = {
  months: string[];                          // 'YYYY-MM' 昇順
  rows: { accountName: string; category: LedgerLine["category"]; byMonth: Record<string, number>; total: number }[];
};

export function monthlyByAccount(lines: LedgerLine[], categories: LedgerLine["category"][] = ["revenue", "expense"]): MonthlyByAccount {
  const monthSet = new Set<string>();
  const map = new Map<string, MonthlyByAccount["rows"][number]>();
  for (const l of lines) {
    if (!categories.includes(l.category)) continue;
    const m = l.entryDate.slice(0, 7);
    monthSet.add(m);
    const row = map.get(l.accountName) ?? { accountName: l.accountName, category: l.category, byMonth: {}, total: 0 };
    const v = signedAmount(l);
    row.byMonth[m] = (row.byMonth[m] ?? 0) + v;
    row.total += v;
    map.set(l.accountName, row);
  }
  const months = [...monthSet].sort();
  const rows = [...map.values()].sort((a, b) =>
    a.category === b.category ? b.total - a.total : a.category === "revenue" ? -1 : 1,
  );
  return { months, rows };
}

export function profitSummary(lines: LedgerLine[]) {
  let revenue = 0;
  let expense = 0;
  for (const l of lines) {
    if (l.category === "revenue") revenue += signedAmount(l);
    if (l.category === "expense") expense += signedAmount(l);
  }
  return { revenue, expense, profit: revenue - expense };
}
