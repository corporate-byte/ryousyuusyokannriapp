import { describe, expect, it } from "vitest";
import { assetOptions, estimateWithholding, needsAssetCheck, smallSpecialLimit } from "./assets";
import { buildJournalLines, isBalanced } from "./journal";
import { toYayoiEntry } from "./yayoi";
import { accountTemplates } from "./accounts";

describe("10万円以上の買い物", () => {
  it("物を買う科目で10万円以上のときだけ確認する", () => {
    expect(needsAssetCheck("expense", "supplies", 99_999)).toBe(false);
    expect(needsAssetCheck("expense", "supplies", 100_000)).toBe(true);
    expect(needsAssetCheck("expense", "rent", 150_000)).toBe(false);
    expect(needsAssetCheck("income", "sales", 500_000)).toBe(false);
  });

  it("金額と青色申告かどうかで選べる扱いが変わる（先頭がおすすめ）", () => {
    expect(assetOptions(150_000, "2026-05-01", true).map((o) => o.value)).toEqual(["small_special", "lump_3y", "depreciate"]);
    expect(assetOptions(150_000, "2026-05-01", false).map((o) => o.value)).toEqual(["lump_3y", "depreciate"]);
    expect(assetOptions(250_000, "2026-05-01", true).map((o) => o.value)).toEqual(["small_special", "depreciate"]);
    expect(assetOptions(350_000, "2026-03-31", true).map((o) => o.value)).toEqual(["depreciate"]);
    expect(assetOptions(350_000, "2026-04-01", true).map((o) => o.value)).toEqual(["small_special", "depreciate"]);
    expect(assetOptions(80_000, "2026-05-01", true).map((o) => o.value)).toEqual(["expense"]);
    expect(smallSpecialLimit("2026-04-01")).toBe(400_000);
  });

  it("資産にするときは工具器具備品で全額を記帳する（事業割合は償却で掛ける）", () => {
    const lines = buildJournalLines({ kind: "expense", totalAmount: 198_000, accountCode: "supplies", paymentSource: "card", businessRatio: 80, capitalize: true }, "sole");
    expect(lines).toEqual([
      { side: "debit", accountCode: "fixed_assets", amount: 198_000 },
      { side: "credit", accountCode: "accrued", amount: 198_000 },
    ]);
  });
});

describe("源泉徴収", () => {
  it("10.21%（100万円超は20.42%）の目安", () => {
    expect(estimateWithholding(100_000)).toBe(10_210);
    expect(estimateWithholding(1_500_000)).toBe(102_100 + 102_100);
  });

  it("入金は差し引き後、引かれた分は事業主貸、売上は請求額", () => {
    const lines = buildJournalLines({ kind: "income", totalAmount: 110_000, accountCode: "sales", paymentSource: "bank", businessRatio: 100, withholdingTax: 10_210 }, "sole");
    expect(lines).toEqual([
      { side: "debit", accountCode: "bank", amount: 99_790 },
      { side: "debit", accountCode: "owner_draw", amount: 10_210 },
      { side: "credit", accountCode: "sales", amount: 110_000 },
    ]);
    expect(isBalanced(lines)).toBe(true);
  });

  it("売上以上の源泉徴収や法人は受け付けない", () => {
    expect(() => buildJournalLines({ kind: "income", totalAmount: 1000, accountCode: "sales", paymentSource: "bank", businessRatio: 100, withholdingTax: 1000 }, "sole")).toThrow();
    expect(() => buildJournalLines({ kind: "income", totalAmount: 1000, accountCode: "sales", paymentSource: "bank", businessRatio: 100, withholdingTax: 100 }, "corp")).toThrow();
  });
});

describe("弥生の書き出し", () => {
  const names = Object.fromEntries(accountTemplates("sole").map((a) => [a.code, a.name]));
  const opts = { entity: "sole" as const, taxable: true, accountNames: names };
  const base = { id: "t", txnDate: "2026-06-01", counterparty: "", description: "", amount8: null, isQualifiedInvoice: true, businessRatio: 100 };

  it("源泉徴収のある売上", () => {
    const e = toYayoiEntry({ ...base, kind: "income", totalAmount: 110_000, amount10: 110_000, paymentSource: "bank", accountCode: "sales", accountName: "売上高", withholdingTax: 10_210 }, opts);
    expect(e.lines).toEqual([
      { debit: { account: "普通預金", tax: "対象外", amount: 99_790 }, credit: { account: "売上高", tax: "課税売上込10%", amount: 110_000 } },
      { debit: { account: "事業主貸", tax: "対象外", amount: 10_210 }, credit: undefined },
    ]);
  });

  it("資産にした買い物は工具器具備品（税区分つき）で、摘要に物の名前", () => {
    const e = toYayoiEntry({ ...base, kind: "expense", counterparty: "ヨドバシ", totalAmount: 198_000, amount10: 198_000, paymentSource: "card",
      accountCode: "supplies", accountName: "消耗品費", businessRatio: 80, assetTreatment: "small_special", assetName: "ノートパソコン" }, opts);
    expect(e.lines).toEqual([{ debit: { account: "工具器具備品", tax: "課対仕入込10%適格", amount: 198_000 }, credit: { account: "未払金", tax: "対象外", amount: 198_000 } }]);
    expect(e.memo).toBe("ノートパソコン ヨドバシ");
  });
});
