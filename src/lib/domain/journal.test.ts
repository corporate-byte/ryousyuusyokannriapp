import { describe, expect, it } from "vitest";
import { buildJournalLines, businessPortion, isBalanced, JournalError } from "./journal";
import { monthlyByAccount, profitSummary, type LedgerLine } from "./aggregate";
import { accountTemplates } from "./accounts";

describe("buildJournalLines（個人事業主）", () => {
  it("現金で払った経費：消耗品費 / 現金", () => {
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 1100, accountCode: "supplies", paymentSource: "cash", businessRatio: 100 },
      "sole",
    );
    expect(lines).toEqual([
      { side: "debit", accountCode: "supplies", amount: 1100 },
      { side: "credit", accountCode: "cash", amount: 1100 },
    ]);
    expect(isBalanced(lines)).toBe(true);
  });

  it("クレジットカード払いは未払金", () => {
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 5000, accountCode: "travel", paymentSource: "card", businessRatio: 100 },
      "sole",
    );
    expect(lines.at(-1)).toEqual({ side: "credit", accountCode: "accrued", amount: 5000 });
  });

  it("家事按分 60%：事業分は経費、残りは事業主貸", () => {
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 10000, accountCode: "communication", paymentSource: "bank", businessRatio: 60 },
      "sole",
    );
    expect(lines).toEqual([
      { side: "debit", accountCode: "communication", amount: 6000 },
      { side: "debit", accountCode: "owner_draw", amount: 4000 },
      { side: "credit", accountCode: "bank", amount: 10000 },
    ]);
    expect(isBalanced(lines)).toBe(true);
  });

  it("按分の端数は事業分を切り捨て、合計は必ず一致", () => {
    expect(businessPortion(999, 33)).toBe(329);
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 999, accountCode: "utilities", paymentSource: "bank", businessRatio: 33 },
      "sole",
    );
    expect(isBalanced(lines)).toBe(true);
    expect(lines[0].amount + lines[1].amount).toBe(999);
  });

  it("個人のお金で立て替えた経費：事業分だけ 経費 / 事業主借", () => {
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 3000, accountCode: "meetings", paymentSource: "owner", businessRatio: 50 },
      "sole",
    );
    expect(lines).toEqual([
      { side: "debit", accountCode: "meetings", amount: 1500 },
      { side: "credit", accountCode: "owner_contribution", amount: 1500 },
    ]);
  });

  it("事業割合0%：全額が事業主貸", () => {
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 800, accountCode: "supplies", paymentSource: "cash", businessRatio: 0 },
      "sole",
    );
    expect(lines).toEqual([
      { side: "debit", accountCode: "owner_draw", amount: 800 },
      { side: "credit", accountCode: "cash", amount: 800 },
    ]);
  });

  it("個人のお金で払った私用分だけの支出はエラー", () => {
    expect(() =>
      buildJournalLines(
        { kind: "expense", totalAmount: 800, accountCode: "supplies", paymentSource: "owner", businessRatio: 0 },
        "sole",
      ),
    ).toThrow(JournalError);
  });

  it("売上：普通預金 / 売上高", () => {
    expect(
      buildJournalLines(
        { kind: "income", totalAmount: 55000, accountCode: "sales", paymentSource: "bank", businessRatio: 100 },
        "sole",
      ),
    ).toEqual([
      { side: "debit", accountCode: "bank", amount: 55000 },
      { side: "credit", accountCode: "sales", amount: 55000 },
    ]);
  });

  it("売上を個人口座で受け取った：事業主貸 / 売上高", () => {
    const lines = buildJournalLines(
      { kind: "income", totalAmount: 10000, accountCode: "sales", paymentSource: "owner", businessRatio: 100 },
      "sole",
    );
    expect(lines[0].accountCode).toBe("owner_draw");
  });

  it("不正な金額・割合はエラー", () => {
    const base = { kind: "expense" as const, accountCode: "supplies", paymentSource: "cash" as const };
    expect(() => buildJournalLines({ ...base, totalAmount: 0, businessRatio: 100 }, "sole")).toThrow(JournalError);
    expect(() => buildJournalLines({ ...base, totalAmount: 10.5, businessRatio: 100 }, "sole")).toThrow(JournalError);
    expect(() => buildJournalLines({ ...base, totalAmount: 100, businessRatio: 101 }, "sole")).toThrow(JournalError);
  });
});

describe("buildJournalLines（法人）", () => {
  it("役員が立て替えた経費：経費 / 役員借入金", () => {
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 2200, accountCode: "travel", paymentSource: "owner", businessRatio: 100 },
      "corp",
    );
    expect(lines).toEqual([
      { side: "debit", accountCode: "travel", amount: 2200 },
      { side: "credit", accountCode: "officer_loan_payable", amount: 2200 },
    ]);
  });

  it("私用分は役員貸付金", () => {
    const lines = buildJournalLines(
      { kind: "expense", totalAmount: 1000, accountCode: "communication", paymentSource: "bank", businessRatio: 70 },
      "corp",
    );
    expect(lines[1]).toEqual({ side: "debit", accountCode: "officer_loan_receivable", amount: 300 });
  });
});

describe("勘定科目テンプレート", () => {
  it("仕訳で使う科目コードがすべてテンプレートにある", () => {
    for (const entity of ["sole", "corp"] as const) {
      const codes = new Set(accountTemplates(entity).map((a) => a.code));
      const needed = entity === "sole"
        ? ["cash", "bank", "e_money", "accrued", "receivable", "owner_draw", "owner_contribution", "sales", "misc"]
        : ["cash", "bank", "e_money", "accrued", "receivable", "officer_loan_payable", "officer_loan_receivable", "sales", "misc"];
      for (const c of needed) expect(codes.has(c), `${entity}:${c}`).toBe(true);
    }
  });

  it("コードと名前が重複しない", () => {
    for (const entity of ["sole", "corp"] as const) {
      const t = accountTemplates(entity);
      expect(new Set(t.map((a) => a.code)).size).toBe(t.length);
      expect(new Set(t.map((a) => a.name)).size).toBe(t.length);
    }
  });
});

describe("集計", () => {
  const lines: LedgerLine[] = [
    { entryDate: "2026-01-10", side: "debit", accountName: "消耗品費", category: "expense", amount: 1000 },
    { entryDate: "2026-01-10", side: "credit", accountName: "現金", category: "asset", amount: 1000 },
    { entryDate: "2026-02-03", side: "debit", accountName: "消耗品費", category: "expense", amount: 500 },
    { entryDate: "2026-02-03", side: "credit", accountName: "現金", category: "asset", amount: 500 },
    { entryDate: "2026-02-20", side: "debit", accountName: "普通預金", category: "asset", amount: 30000 },
    { entryDate: "2026-02-20", side: "credit", accountName: "売上高", category: "revenue", amount: 30000 },
    { entryDate: "2026-02-25", side: "debit", accountName: "通信費", category: "expense", amount: 6000 },
    { entryDate: "2026-02-25", side: "debit", accountName: "事業主貸", category: "asset", amount: 4000 },
    { entryDate: "2026-02-25", side: "credit", accountName: "普通預金", category: "asset", amount: 10000 },
  ];

  it("月別・科目別（損益の科目だけ）", () => {
    const r = monthlyByAccount(lines);
    expect(r.months).toEqual(["2026-01", "2026-02"]);
    expect(r.rows[0]).toMatchObject({ accountName: "売上高", total: 30000 });
    const supplies = r.rows.find((x) => x.accountName === "消耗品費")!;
    expect(supplies.byMonth).toEqual({ "2026-01": 1000, "2026-02": 500 });
    expect(r.rows.find((x) => x.accountName === "事業主貸")).toBeUndefined();
  });

  it("利益の概算", () => {
    expect(profitSummary(lines)).toEqual({ revenue: 30000, expense: 7500, profit: 22500 });
  });
});
