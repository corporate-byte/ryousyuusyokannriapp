import { describe, expect, it } from "vitest";
import { accountSheet, expenseSheet, journalSheet, monthlySheet, safeText, type JournalRow } from "./sheets";
import type { LedgerLine } from "./aggregate";

const lines: LedgerLine[] = [
  { entryDate: "2026-01-10", side: "debit", accountName: "消耗品費", category: "expense", amount: 1000 },
  { entryDate: "2026-01-10", side: "credit", accountName: "現金", category: "asset", amount: 1000 },
  { entryDate: "2026-02-20", side: "debit", accountName: "普通預金", category: "asset", amount: 30000 },
  { entryDate: "2026-02-20", side: "credit", accountName: "売上高", category: "revenue", amount: 30000 },
];

describe("スプレッドシートの表", () => {
  it("数式として解釈されそうな文字列を無害化", () => {
    expect(safeText("=IMPORTXML(...)")).toBe("'=IMPORTXML(...)");
    expect(safeText("ローソン")).toBe("ローソン");
  });

  it("経費一覧：日付順・按分後の額・画像リンク", () => {
    const t = expenseSheet([
      { txnDate: "2026-02-01", kind: "expense", counterparty: "B", accountName: "通信費", totalAmount: 10000, businessRatio: 60,
        paymentSource: "bank", invoiceNumber: "T1234567890123", isQualifiedInvoice: true, amount10: 10000, amount8: null,
        description: "", receiptLink: "https://drive.google.com/file/d/x/view" },
      { txnDate: "2026-01-05", kind: "expense", counterparty: "A", accountName: "消耗品費", totalAmount: 500, businessRatio: 100,
        paymentSource: "cash", invoiceNumber: null, isQualifiedInvoice: false, amount10: null, amount8: null,
        description: "", receiptLink: "javascript:alert(1)" },
    ]);
    expect(t[1][2]).toBe("A");
    expect(t[1][13]).toBe("");
    expect(t[2][6]).toBe(6000);
    expect(t[2][13]).toBe('=HYPERLINK("https://drive.google.com/file/d/x/view","画像")');
  });

  it("月次集計", () => {
    expect(monthlySheet(lines)).toEqual([
      ["", "2026-01", "2026-02", "合計"],
      ["売上", 0, 30000, 30000],
      ["経費", 1000, 0, 1000],
      ["差引（利益の目安）", -1000, 30000, 29000],
    ]);
  });

  it("科目別集計", () => {
    const t = accountSheet(lines);
    expect(t[1]).toEqual(["収益", "売上高", 0, 30000, 30000]);
    expect(t[2]).toEqual(["費用", "消耗品費", 1000, 0, 1000]);
  });

  it("仕訳帳：複数行の仕訳を並べる", () => {
    const rows: JournalRow[] = [
      { entryNo: 1, entryDate: "2026-02-25", side: "debit", accountName: "通信費", category: "expense", amount: 6000, description: "携帯" },
      { entryNo: 1, entryDate: "2026-02-25", side: "debit", accountName: "事業主貸", category: "asset", amount: 4000, description: "携帯" },
      { entryNo: 1, entryDate: "2026-02-25", side: "credit", accountName: "普通預金", category: "asset", amount: 10000, description: "携帯" },
    ];
    expect(journalSheet(rows).slice(1)).toEqual([
      [1, "2026-02-25", "通信費", 6000, "普通預金", 10000, "携帯"],
      ["", "", "事業主貸", 4000, "", "", ""],
    ]);
  });
});
