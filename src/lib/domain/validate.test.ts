import { describe, expect, it } from "vitest";
import {
  corporateNumberCheckDigitOk,
  isIsoDate,
  isValidInvoiceNumberFormat,
  normalizeInvoiceNumber,
  taxFromInclusive,
  vendorKey,
} from "./validate";

describe("登録番号", () => {
  it("全角・ハイフン・小文字を正規化", () => {
    expect(normalizeInvoiceNumber("ｔ１２３４-５６７８-９０１２３")).toBe("T1234567890123");
    expect(normalizeInvoiceNumber("  ")).toBeNull();
    expect(normalizeInvoiceNumber(null)).toBeNull();
  });

  it("形式チェック", () => {
    expect(isValidInvoiceNumberFormat("T1234567890123")).toBe(true);
    expect(isValidInvoiceNumberFormat("T123456789012")).toBe(false);
    expect(isValidInvoiceNumberFormat("1234567890123")).toBe(false);
    expect(isValidInvoiceNumberFormat(null)).toBe(false);
  });

  it("法人番号のチェックデジット（国税庁 法人番号 7000012050002）", () => {
    expect(corporateNumberCheckDigitOk("T7000012050002")).toBe(true);
    expect(corporateNumberCheckDigitOk("T8000012050002")).toBe(false);
  });
});

describe("その他", () => {
  it("支払先キー", () => {
    expect(vendorKey("株式会社 ローソン")).toBe(vendorKey("ローソン"));
    expect(vendorKey("ＡＢＣ商店")).toBe("abc商店");
  });

  it("日付", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026/02/01")).toBe(false);
  });

  it("税込金額から消費税を割り戻す", () => {
    expect(taxFromInclusive(1100, 0.1)).toBe(100);
    expect(taxFromInclusive(1080, 0.08)).toBe(80);
    expect(taxFromInclusive(999, 0.1)).toBe(90);
    expect(taxFromInclusive(null, 0.1)).toBeNull();
  });
});
