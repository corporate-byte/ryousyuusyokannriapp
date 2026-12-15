// 入力する所得控除の項目（金額の上限や計算式は tax_parameters に持たせ、ここでは入力だけ扱う）
export const DEDUCTION_ITEMS = [
  { key: "social_insurance", label: "社会保険料（国民年金・国民健康保険など）", hint: "支払った全額" },
  { key: "small_business_mutual", label: "小規模企業共済・iDeCo の掛金", hint: "支払った全額" },
  { key: "life_insurance", label: "生命保険料（支払額）", hint: "控除額は証明書の区分ごとに計算されます" },
  { key: "earthquake_insurance", label: "地震保険料（支払額）", hint: "" },
  { key: "medical", label: "医療費（保険などで補てんされた分を引いた額）", hint: "" },
  { key: "donation", label: "寄附金（ふるさと納税など）", hint: "ワンストップ特例を使った分は入れない" },
  { key: "spouse", label: "配偶者控除・配偶者特別控除の額", hint: "わかる場合のみ" },
  { key: "dependents", label: "扶養控除の額", hint: "わかる場合のみ" },
] as const;
export const DEDUCTION_KEYS = DEDUCTION_ITEMS.map((d) => d.key);
