// 弥生（やよいの青色申告 オンライン／弥生会計 オンライン／デスクトップ版）の
// 「弥生インポート形式」の仕訳データを作る。
// 形式の出典：弥生サポート「インポートデータの記述形式」（ID 27183 / 27184 / 18545）、
// 「インポートデータの税区分」（ID 27165）、「インポートする際の制限事項」（ID 27253）。
//
// 要点：
// - 25列（A〜Y）。2000＝1行の仕訳、2110／2100／2101＝複数行の仕訳の1行目／間／最終行。1仕訳20行まで。
// - 金額は税込の整数。マイナス不可。借方と貸方の合計が一致していること。
// - 税区分は「課対仕入込10%」のように税区分・税込・税率を組み合わせた文字列。末尾に「適格」を付けられる。
// - 現金・預金・未払金・売掛金・事業主貸などの科目は「対象外」以外の税区分を付けられない。
// - 1ファイル1000行まで、Shift-JIS、項目内に半角カンマは使えない（ダブルクォートで囲んでも不可）。

import { businessPortion } from "./journal";
import type { EntityType, PaymentSource } from "./accounts";
import { paymentAccountCode, privatePortionAccountCode } from "./accounts";
import { isCapitalized, type AssetTreatment } from "./assets";

export type YayoiTxn = {
  id: string;
  kind: "expense" | "income";
  txnDate: string;              // YYYY-MM-DD
  counterparty: string;
  description: string;
  totalAmount: number;          // 税込
  amount10: number | null;      // 10%対象（税込）
  amount8: number | null;       // 8%対象（税込）
  isQualifiedInvoice: boolean;
  paymentSource: PaymentSource;
  accountCode: string;
  accountName: string;
  businessRatio: number;
  withholdingTax?: number | null;
  assetTreatment?: AssetTreatment | null;
  assetName?: string;
};

export type YayoiOptions = {
  entity: EntityType;
  /** 課税事業者のときだけ税区分を書く。免税・わからないは空欄（弥生側の設定に任せる） */
  taxable: boolean;
  /** 科目コード → 科目名（利用者ごとの accounts 表） */
  accountNames: Record<string, string>;
};

/** 消費税がかからない取引が多い経費科目（税率の内訳が無いときは「対象外」にする） */
const NON_TAXABLE_ACCOUNTS = new Set([
  "taxes_dues", "insurance", "salaries", "officer_compensation", "legal_welfare",
  "interest", "depreciation", "bad_debts",
]);

/**
 * 弥生（個人・一般）の初期設定に無い科目を、弥生にある科目へ置き換える。
 * 出典：弥生サポート「初期設定一覧」やよいの青色申告（科目設定 個人/一般）。
 * 雑費にまとめる科目は、摘要の先頭に元の科目名を残す。
 */
const YAYOI_SOLE: Record<string, { name: string; keepInMemo?: boolean }> = {
  e_money: { name: "その他の預金" },
  bad_debts: { name: "貸倒金(損失)" },
  meetings: { name: "雑費", keepInMemo: true },
  books: { name: "雑費", keepInMemo: true },
  training: { name: "雑費", keepInMemo: true },
  memberships: { name: "雑費", keepInMemo: true },
};

export function yayoiAccount(code: string, appName: string, entity: EntityType): { name: string; keepInMemo: boolean } {
  const m = entity === "sole" ? YAYOI_SOLE[code] : undefined;
  return m ? { name: m.name, keepInMemo: !!m.keepInMemo } : { name: appName, keepInMemo: false };
}

type Side = { account: string; tax: string; amount: number };
type Line = { debit?: Side; credit?: Side };

export type YayoiEntry = { txnId: string; date: string; memo: string; flagged: boolean; lines: Line[] };

export const MAX_ROWS_PER_FILE = 1000;
export const MAX_LINES_PER_ENTRY = 20;
const NONE = "対象外";

/** 税率ごとの税込金額に分ける。内訳が無いときは推定して flagged を立てる */
function rateBuckets(t: YayoiTxn): { b10: number; b8: number; other: number; guessed: boolean } {
  const a10 = t.amount10 ?? 0;
  const a8 = t.amount8 ?? 0;
  if (t.amount10 == null && t.amount8 == null) {
    if (t.kind === "expense" && NON_TAXABLE_ACCOUNTS.has(t.accountCode)) return { b10: 0, b8: 0, other: t.totalAmount, guessed: true };
    return { b10: t.totalAmount, b8: 0, other: 0, guessed: true };
  }
  if (a10 + a8 > t.totalAmount) {
    // 読み取りの食い違い。合計を優先し、10%から削る
    const b8 = Math.min(a8, t.totalAmount);
    return { b10: t.totalAmount - b8, b8, other: 0, guessed: true };
  }
  return { b10: a10, b8: a8, other: t.totalAmount - a10 - a8, guessed: false };
}

function taxLabel(kind: "expense" | "income", rate: "10" | "8" | "none", opts: YayoiOptions, qualified: boolean): string {
  if (!opts.taxable || rate === "none") return NONE;
  const r = rate === "10" ? "10%" : "軽減8%";
  if (kind === "income") return `課税売上込${r}`;
  // 請求書区分「適格」を付ける。付けないときは弥生が取引日などから自動判定する
  return `課対仕入込${r}${qualified ? "適格" : ""}`;
}

/** 経費・売上1件を弥生の仕訳（複数行可）にする。アプリの仕訳（buildJournalLines）と金額は同じになる */
export function toYayoiEntry(t: YayoiTxn, opts: YayoiOptions): YayoiEntry {
  const name = (code: string) => yayoiAccount(code, opts.accountNames[code] ?? code, opts.entity).name;
  const pay = name(paymentAccountCode(t.paymentSource, opts.entity, t.kind));
  const main = yayoiAccount(t.accountCode, t.accountName, opts.entity);
  t = { ...t, accountName: main.name };
  const { b10, b8, other, guessed } = rateBuckets(t);
  const memo = [main.keepInMemo ? opts.accountNames[t.accountCode] : "", t.counterparty, t.description].filter(Boolean).join(" ");
  const base = { txnId: t.id, date: t.txnDate, memo, flagged: guessed };

  if (t.kind === "income") {
    const credits: Side[] = [];
    if (b10) credits.push({ account: t.accountName, tax: taxLabel("income", "10", opts, false), amount: b10 });
    if (b8) credits.push({ account: t.accountName, tax: taxLabel("income", "8", opts, false), amount: b8 });
    if (other) credits.push({ account: t.accountName, tax: NONE, amount: other });
    const w = t.withholdingTax ?? 0;
    const debits: Side[] = [{ account: pay, tax: NONE, amount: t.totalAmount - w }];
    // 源泉徴収された所得税は事業主貸（アプリの仕訳と同じ）
    if (w > 0) debits.push({ account: name("owner_draw"), tax: NONE, amount: w });
    return { ...base, lines: pairUp(debits, credits) };
  }

  if (isCapitalized(t.assetTreatment)) {
    // 10万円以上の物は工具器具備品で取り込み、弥生の［固定資産の登録］で償却する
    const asset = name("fixed_assets");
    const debits: Side[] = [];
    if (b10) debits.push({ account: asset, tax: taxLabel("expense", "10", opts, t.isQualifiedInvoice), amount: b10 });
    if (b8) debits.push({ account: asset, tax: taxLabel("expense", "8", opts, t.isQualifiedInvoice), amount: b8 });
    if (other) debits.push({ account: asset, tax: NONE, amount: other });
    const memo2 = [t.assetName, memo].filter(Boolean).join(" ");
    return { ...base, memo: memo2, lines: pairUp(debits, [{ account: pay, tax: NONE, amount: t.totalAmount }]) };
  }

  const business = businessPortion(t.totalAmount, t.businessRatio);
  const personal = t.totalAmount - business;
  // 事業割合を税率ごとに掛ける。切り捨ての端数（数円）は、合計がアプリの仕訳と合うよう金額のある区分に足す
  let biz10 = businessPortion(b10, t.businessRatio);
  let biz8 = businessPortion(b8, t.businessRatio);
  let bizOther = businessPortion(other, t.businessRatio);
  const rem = business - biz10 - biz8 - bizOther;
  if (b10) biz10 += rem; else if (b8) biz8 += rem; else bizOther += rem;

  const debits: Side[] = [];
  if (biz10) debits.push({ account: t.accountName, tax: taxLabel("expense", "10", opts, t.isQualifiedInvoice), amount: biz10 });
  if (biz8) debits.push({ account: t.accountName, tax: taxLabel("expense", "8", opts, t.isQualifiedInvoice), amount: biz8 });
  if (bizOther) debits.push({ account: t.accountName, tax: NONE, amount: bizOther });

  if (t.paymentSource === "owner") {
    // 個人のお金で立て替えた分は事業分だけを記帳する（アプリの仕訳と同じ）
    return { ...base, lines: business > 0 ? pairUp(debits, [{ account: pay, tax: NONE, amount: business }]) : [] };
  }
  if (personal) debits.push({ account: name(privatePortionAccountCode(opts.entity)), tax: NONE, amount: personal });
  return { ...base, lines: pairUp(debits, [{ account: pay, tax: NONE, amount: t.totalAmount }]) };
}

function pairUp(debits: Side[], credits: Side[]): Line[] {
  const n = Math.max(debits.length, credits.length);
  return Array.from({ length: n }, (_, i) => ({ debit: debits[i], credit: credits[i] }));
}

/** 弥生では使えない半角カンマ・引用符・改行を取り除く */
export function clean(s: string): string {
  return s.replace(/[,"\r\n\t]/g, " ").replace(/\s+/g, " ").trim();
}

function rowsOf(e: YayoiEntry): string[][] {
  const date = e.date.replaceAll("-", "/");
  const memo = clean(e.memo).slice(0, 30); // やよいの青色申告 オンラインは30文字まで
  return e.lines.map((l, i) => {
    const flag = e.lines.length === 1 ? "2000" : i === 0 ? "2110" : i === e.lines.length - 1 ? "2101" : "2100";
    return [
      flag, "", "", date,
      clean(l.debit?.account ?? ""), "", "", l.debit ? l.debit.tax : NONE, String(l.debit?.amount ?? 0), "",
      clean(l.credit?.account ?? ""), "", "", l.credit ? l.credit.tax : NONE, String(l.credit?.amount ?? 0), "",
      memo, "", "", "0", "", "", e.flagged ? "1" : "0", "", "no",
    ];
  });
}

export type YayoiExport = {
  files: string[];          // 1000行ごとに分けたCSV本文（文字列。Shift-JISへの変換は呼び出し側）
  entries: number;
  rows: number;
  flagged: number;          // 税率の内訳を推定した仕訳の数（弥生では付箋1が付く）
  skipped: { txnId: string; reason: string }[];
  accountNames: string[];   // 使った勘定科目（弥生に同名の科目が必要）
};

/** 仕訳をCSVにする。1つの仕訳はファイルをまたがない */
export function buildYayoiCsv(txns: YayoiTxn[], opts: YayoiOptions): YayoiExport {
  const files: string[][] = [[]];
  const skipped: YayoiExport["skipped"] = [];
  const names = new Set<string>();
  let entries = 0, rows = 0, flagged = 0;

  for (const t of [...txns].sort((a, b) => a.txnDate.localeCompare(b.txnDate))) {
    const e = toYayoiEntry(t, opts);
    if (e.lines.length === 0) { skipped.push({ txnId: t.id, reason: "私用分だけの立替なので帳簿に載せません" }); continue; }
    if (e.lines.length > MAX_LINES_PER_ENTRY) { skipped.push({ txnId: t.id, reason: "行数が多すぎます" }); continue; }
    const r = rowsOf(e).map((cols) => cols.join(","));
    if (files[files.length - 1].length + r.length > MAX_ROWS_PER_FILE) files.push([]);
    files[files.length - 1].push(...r);
    for (const l of e.lines) { if (l.debit) names.add(l.debit.account); if (l.credit) names.add(l.credit.account); }
    entries++; rows += r.length; if (e.flagged) flagged++;
  }
  return {
    files: files.filter((f) => f.length).map((f) => f.join("\r\n") + "\r\n"),
    entries, rows, flagged, skipped, accountNames: [...names],
  };
}
