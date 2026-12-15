// 入力チェック・正規化

export const INVOICE_NUMBER_RE = /^T\d{13}$/;

/** 登録番号を正規化（全角→半角、ハイフン・空白除去、小文字 t → T） */
export function normalizeInvoiceNumber(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = input.normalize("NFKC").replace(/[\s-]/g, "").toUpperCase();
  return s === "" ? null : s;
}

/**
 * 適格請求書発行事業者の登録番号の形式チェック。
 * T＋13桁。法人番号を使う場合は先頭1桁がチェックデジット（法人番号の検査用数字）。
 * 個人の登録番号は法人番号と別体系のため、チェックデジットの検証は法人番号形式の時だけ参考として行う。
 */
export function isValidInvoiceNumberFormat(n: string | null): boolean {
  return !!n && INVOICE_NUMBER_RE.test(n);
}

/** 法人番号のチェックデジット（先頭1桁）が合っているか */
export function corporateNumberCheckDigitOk(n: string): boolean {
  if (!INVOICE_NUMBER_RE.test(n)) return false;
  const digits = n.slice(1);
  const check = Number(digits[0]);
  const body = digits.slice(1); // 12桁
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(body[11 - i]); // 下の桁から
    sum += d * (i % 2 === 0 ? 1 : 2);
  }
  return check === 9 - (sum % 9);
}

/** 支払先の照合用キー（学習・重複判定用） */
export function vendorKey(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/(株式会社|有限会社|合同会社|\(株\)|\(有\)|㈱|㈲)/g, "");
}

export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 税率別の金額から消費税額を計算（税込金額から割り戻し、1円未満切り捨て）。rate は 0.1 / 0.08 */
export function taxFromInclusive(amountInclusive: number | null, rate: number): number | null {
  if (amountInclusive == null) return null;
  // 小数の誤差を避けるため、税率を整数（10, 8）にして計算する
  const pct = Math.round(rate * 100);
  return Math.floor((amountInclusive * pct) / (100 + pct));
}
