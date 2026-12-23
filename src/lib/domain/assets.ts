// 10万円以上の買い物の扱い（減価償却）を決めるための判定。
// 金額の基準は 0002_tax_parameters_seed.sql の tax_parameters と同じ（要確認）。
// 基準は「1つあたり（1組あたり）の取得価額」。領収書の合計ではないので、利用者に聞いて決める。

import type { EntityType } from "./accounts";

export type AssetTreatment = "expense" | "small_special" | "lump_3y" | "depreciate";

export const SMALL_CONSUMABLE_LIMIT = 100_000;   // 10万円未満は経費
export const LUMP_SUM_LIMIT = 200_000;           // 20万円未満は一括償却資産（3年均等）を選べる

/** 中小企業者等の少額減価償却資産の特例（青色申告のみ）の上限（未満）。取得日で切り替わる */
export function smallSpecialLimit(date: string): number {
  return date >= "2026-04-01" ? 400_000 : 300_000; // 令和8年度改正（大綱段階・要確認）
}

/** 経費の科目のうち、物を買うことが多いもの（10万円以上ならチェックを出す） */
export const GOODS_ACCOUNTS = new Set(["supplies", "office_supplies", "misc", "vehicle", "communication", "repairs", "books", "advertising"]);

export function needsAssetCheck(kind: "expense" | "income", accountCode: string | undefined, total: number): boolean {
  return kind === "expense" && !!accountCode && GOODS_ACCOUNTS.has(accountCode) && total >= SMALL_CONSUMABLE_LIMIT;
}

export type AssetOption = { value: AssetTreatment; label: string; detail: string };

/** 1つあたりの金額 unitPrice の物を買ったときに選べる扱い。先頭がおすすめ */
export function assetOptions(unitPrice: number, date: string, blue: boolean): AssetOption[] {
  const opts: AssetOption[] = [];
  if (unitPrice < SMALL_CONSUMABLE_LIMIT) {
    return [{ value: "expense", label: "そのまま経費", detail: "1つ10万円未満なので、買った年の経費にできます" }];
  }
  const special = smallSpecialLimit(date);
  if (blue && unitPrice < special) {
    opts.push({ value: "small_special", label: "少額減価償却資産の特例（全額をその年の経費）",
      detail: `青色申告なら ${special / 10_000}万円未満の物は、年300万円まで買った年に全額を経費にできます。決算書の減価償却の欄に書きます` });
  }
  if (unitPrice < LUMP_SUM_LIMIT) {
    opts.push({ value: "lump_3y", label: "一括償却資産（3年で均等に経費）", detail: "20万円未満の物は、3年間で3分の1ずつ経費にできます" });
  }
  opts.push({ value: "depreciate", label: "ふつうの減価償却（耐用年数で経費）", detail: "パソコンは4年など、物ごとの耐用年数に分けて経費にします" });
  return opts;
}

export const ASSET_LABEL: Record<AssetTreatment, string> = {
  expense: "経費",
  small_special: "少額減価償却資産の特例",
  lump_3y: "一括償却資産（3年）",
  depreciate: "減価償却",
};

/** 資産として記帳する扱いか（仕訳の借方を工具器具備品にする） */
export const isCapitalized = (t: AssetTreatment | null | undefined) => !!t && t !== "expense";

export function blueReturn(entity: EntityType, soleBlue: boolean): boolean {
  return entity === "corp" ? true : soleBlue;
}

/** 報酬から差し引かれる源泉所得税の目安（100万円以下 10.21%、超える部分 20.42%）。実際の額は支払明細で確認 */
export function estimateWithholding(amount: number): number {
  if (amount <= 1_000_000) return Math.floor(amount * 0.1021);
  return Math.floor(1_000_000 * 0.1021 + (amount - 1_000_000) * 0.2042);
}
