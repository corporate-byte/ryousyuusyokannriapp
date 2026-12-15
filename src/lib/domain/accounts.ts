// 勘定科目のテンプレート。初期設定時に利用者ごとの accounts 表へコピーする。
// statement_line は決算書のどの欄に入るか（個人：青色申告決算書 一般用の損益計算書の欄番号）。

export type EntityType = "sole" | "corp";
export type AccountCategory = "asset" | "liability" | "equity" | "revenue" | "expense";

export type AccountTemplate = {
  code: string;
  name: string;
  category: AccountCategory;
  statementLine?: string;
  defaultBusinessRatio?: number;
  selectableForExpense?: boolean;
};

// 個人・法人共通の資産・負債
const COMMON_BS: AccountTemplate[] = [
  { code: "cash", name: "現金", category: "asset" },
  { code: "bank", name: "普通預金", category: "asset" },
  { code: "e_money", name: "電子マネー", category: "asset" },
  { code: "receivable", name: "売掛金", category: "asset" },
  { code: "prepaid", name: "前払金", category: "asset" },
  { code: "fixed_assets", name: "工具器具備品", category: "asset" },
  { code: "accrued", name: "未払金", category: "liability" },
  { code: "payable", name: "買掛金", category: "liability" },
  { code: "deposits_received", name: "預り金", category: "liability" },
  { code: "loan", name: "借入金", category: "liability" },
];

const SOLE_EQUITY: AccountTemplate[] = [
  { code: "owner_draw", name: "事業主貸", category: "asset" },
  { code: "owner_contribution", name: "事業主借", category: "liability" },
  { code: "capital", name: "元入金", category: "equity" },
];

const CORP_EQUITY: AccountTemplate[] = [
  { code: "officer_loan_receivable", name: "役員貸付金", category: "asset" },
  { code: "officer_loan_payable", name: "役員借入金", category: "liability" },
  { code: "capital", name: "資本金", category: "equity" },
  { code: "retained_earnings", name: "繰越利益剰余金", category: "equity" },
];

const E = (code: string, name: string, statementLine?: string, defaultBusinessRatio = 100): AccountTemplate => ({
  code, name, category: "expense", statementLine, defaultBusinessRatio, selectableForExpense: true,
});

// 青色申告決算書（一般用）損益計算書の欄に合わせた経費科目
const SOLE_PL: AccountTemplate[] = [
  { code: "sales", name: "売上高", category: "revenue", statementLine: "①" },
  { code: "misc_income", name: "雑収入", category: "revenue", statementLine: "①" },
  E("purchases", "仕入高", "③"),
  E("taxes_dues", "租税公課", "⑧"),
  E("packing_freight", "荷造運賃", "⑨"),
  E("utilities", "水道光熱費", "⑩"),
  E("travel", "旅費交通費", "⑪"),
  E("communication", "通信費", "⑫"),
  E("advertising", "広告宣伝費", "⑬"),
  E("entertainment", "接待交際費", "⑭"),
  E("insurance", "損害保険料", "⑮"),
  E("repairs", "修繕費", "⑯"),
  E("supplies", "消耗品費", "⑰"),
  E("depreciation", "減価償却費", "⑱"),
  E("welfare", "福利厚生費", "⑲"),
  E("salaries", "給料賃金", "⑳"),
  E("outsourcing", "外注工賃", "㉑"),
  E("interest", "利子割引料", "㉒"),
  E("rent", "地代家賃", "㉓"),
  E("bad_debts", "貸倒金", "㉔"),
  // ㉕〜㉚ は任意の科目
  E("meetings", "会議費", "㉕"),
  E("books", "新聞図書費", "㉖"),
  E("fees", "支払手数料", "㉗"),
  E("vehicle", "車両費", "㉘"),
  E("training", "研修費", "㉙"),
  E("memberships", "諸会費", "㉚"),
  E("misc", "雑費", "㉛"),
];

const CORP_PL: AccountTemplate[] = [
  { code: "sales", name: "売上高", category: "revenue" },
  { code: "misc_income", name: "雑収入", category: "revenue" },
  E("purchases", "仕入高"),
  E("officer_compensation", "役員報酬"),
  E("salaries", "給料手当"),
  E("legal_welfare", "法定福利費"),
  E("welfare", "福利厚生費"),
  E("outsourcing", "外注費"),
  E("advertising", "広告宣伝費"),
  E("entertainment", "接待交際費"),
  E("meetings", "会議費"),
  E("travel", "旅費交通費"),
  E("communication", "通信費"),
  E("supplies", "消耗品費"),
  E("office_supplies", "事務用品費"),
  E("utilities", "水道光熱費"),
  E("rent", "地代家賃"),
  E("insurance", "保険料"),
  E("repairs", "修繕費"),
  E("taxes_dues", "租税公課"),
  E("fees", "支払手数料"),
  E("books", "新聞図書費"),
  E("vehicle", "車両費"),
  E("training", "研修費"),
  E("memberships", "諸会費"),
  E("depreciation", "減価償却費"),
  E("interest", "支払利息"),
  E("misc", "雑費"),
];

export function accountTemplates(entity: EntityType): AccountTemplate[] {
  return entity === "sole"
    ? [...COMMON_BS, ...SOLE_EQUITY, ...SOLE_PL]
    : [...COMMON_BS, ...CORP_EQUITY, ...CORP_PL];
}

// 支払方法 → 貸方科目（経費の場合）
export type PaymentSource = "cash" | "bank" | "card" | "owner" | "e_money" | "receivable";

export const PAYMENT_SOURCE_LABEL: Record<PaymentSource, string> = {
  cash: "現金",
  bank: "事業用口座",
  card: "クレジットカード",
  owner: "個人のお金で立替",
  e_money: "電子マネー",
  receivable: "売掛（後で入金）",
};

export function paymentAccountCode(source: PaymentSource, entity: EntityType, kind: "expense" | "income"): string {
  switch (source) {
    case "cash": return "cash";
    case "bank": return "bank";
    case "e_money": return "e_money";
    case "card": return "accrued";
    case "receivable": return "receivable";
    case "owner":
      // 経費を個人のお金で払った／売上を個人口座で受け取った
      if (entity === "sole") return kind === "expense" ? "owner_contribution" : "owner_draw";
      return kind === "expense" ? "officer_loan_payable" : "officer_loan_receivable";
  }
}

// 私用分（事業割合で経費にならない部分）を振り替える科目
export function privatePortionAccountCode(entity: EntityType): string {
  return entity === "sole" ? "owner_draw" : "officer_loan_receivable";
}
