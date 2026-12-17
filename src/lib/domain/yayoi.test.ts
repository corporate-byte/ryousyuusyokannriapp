import { describe, expect, it } from "vitest";
import { buildYayoiCsv, toYayoiEntry, type YayoiTxn, type YayoiOptions } from "./yayoi";
import { accountTemplates } from "./accounts";
import { buildJournalLines } from "./journal";

const names = Object.fromEntries(accountTemplates("sole").map((a) => [a.code, a.name]));
const taxable: YayoiOptions = { entity: "sole", taxable: true, accountNames: names };
const exempt: YayoiOptions = { ...taxable, taxable: false };

const txn = (p: Partial<YayoiTxn>): YayoiTxn => ({
  id: "t1", kind: "expense", txnDate: "2026-05-03", counterparty: "セブン-イレブン", description: "文具",
  totalAmount: 1100, amount10: 1100, amount8: null, isQualifiedInvoice: true, paymentSource: "cash",
  accountCode: "supplies", accountName: "消耗品費", businessRatio: 100, ...p,
});

const cols = (csv: string) => csv.trim().split("\r\n").map((r) => r.split(","));

describe("弥生インポート形式", () => {
  it("1行の経費は識別フラグ2000・25列・税込の適格", () => {
    const out = buildYayoiCsv([txn({})], taxable);
    const [row] = cols(out.files[0]);
    expect(row).toHaveLength(25);
    expect(row[0]).toBe("2000");
    expect(row[3]).toBe("2026/05/03");
    expect(row.slice(4, 9)).toEqual(["消耗品費", "", "", "課対仕入込10%適格", "1100"]);
    expect(row.slice(10, 15)).toEqual(["現金", "", "", "対象外", "1100"]);
    expect(row[16]).toBe("セブン-イレブン 文具");
    expect(row[19]).toBe("0");
    expect(row[24]).toBe("no");
  });

  it("10%と8%が混ざると複数行（2110/2101）になり、貸借が一致する", () => {
    const out = buildYayoiCsv([txn({ totalAmount: 1640, amount10: 1100, amount8: 540, isQualifiedInvoice: false })], taxable);
    const rows = cols(out.files[0]);
    expect(rows.map((r) => r[0])).toEqual(["2110", "2101"]);
    expect(rows[0][7]).toBe("課対仕入込10%");
    expect(rows[1][7]).toBe("課対仕入込軽減8%");
    expect(rows[1][10]).toBe("");
    expect(rows[1][13]).toBe("対象外");
    expect(rows[1][14]).toBe("0");
    const d = rows.reduce((s, r) => s + Number(r[8]), 0);
    const c = rows.reduce((s, r) => s + Number(r[14]), 0);
    expect(d).toBe(1640);
    expect(c).toBe(1640);
  });

  it("家事按分：事業分は科目、私用分は事業主貸。合計はアプリの仕訳と同じ", () => {
    const t = txn({ totalAmount: 9999, amount10: 9999, accountCode: "communication", accountName: "通信費", businessRatio: 60, paymentSource: "bank" });
    const e = toYayoiEntry(t, taxable);
    const app = buildJournalLines({ kind: "expense", totalAmount: 9999, accountCode: "communication", paymentSource: "bank", businessRatio: 60 }, "sole");
    const appBiz = app.find((l) => l.accountCode === "communication")!.amount;
    const biz = e.lines.filter((l) => l.debit?.account === "通信費").reduce((s, l) => s + l.debit!.amount, 0);
    expect(biz).toBe(appBiz);
    expect(e.lines.some((l) => l.debit?.account === "事業主貸" && l.debit.tax === "対象外")).toBe(true);
    expect(e.lines[0].credit).toEqual({ account: "普通預金", tax: "対象外", amount: 9999 });
  });

  it("按分の端数で1円だけの対象外行を作らない", () => {
    const e = toYayoiEntry(txn({ totalAmount: 1641, amount10: 1101, amount8: 540, businessRatio: 33, paymentSource: "card" }), taxable);
    expect(e.lines.filter((l) => l.debit?.tax === "対象外" && l.debit.account === "消耗品費")).toHaveLength(0);
    const d = e.lines.reduce((s, l) => s + (l.debit?.amount ?? 0), 0);
    expect(d).toBe(1641);
    expect(e.lines[0].credit?.account).toBe("未払金");
  });

  it("個人のお金で立替：事業分だけを事業主借で", () => {
    const e = toYayoiEntry(txn({ paymentSource: "owner", businessRatio: 50 }), taxable);
    expect(e.lines).toEqual([{ debit: { account: "消耗品費", tax: "課対仕入込10%適格", amount: 550 }, credit: { account: "事業主借", tax: "対象外", amount: 550 } }]);
  });

  it("売上は課税売上込10%", () => {
    const e = toYayoiEntry(txn({ kind: "income", accountCode: "sales", accountName: "売上高", paymentSource: "receivable" }), taxable);
    expect(e.lines).toEqual([{ debit: { account: "売掛金", tax: "対象外", amount: 1100 }, credit: { account: "売上高", tax: "課税売上込10%", amount: 1100 } }]);
  });

  it("免税・わからないときは税区分を対象外にする", () => {
    const e = toYayoiEntry(txn({}), exempt);
    expect(e.lines[0].debit?.tax).toBe("対象外");
  });

  it("税率の内訳が無いときは推定して付箋を付ける（租税公課は対象外）", () => {
    const tax = toYayoiEntry(txn({ amount10: null, accountCode: "taxes_dues", accountName: "租税公課" }), taxable);
    expect(tax.flagged).toBe(true);
    expect(tax.lines[0].debit?.tax).toBe("対象外");
    const sup = buildYayoiCsv([txn({ amount10: null })], taxable);
    expect(cols(sup.files[0])[0][22]).toBe("1");
    expect(sup.flagged).toBe(1);
  });

  it("カンマや改行を取り除き、摘要は30文字まで", () => {
    const out = buildYayoiCsv([txn({ counterparty: "A,B\"商店\"", description: "あ".repeat(40) })], taxable);
    const [row] = cols(out.files[0]);
    expect(row).toHaveLength(25);
    expect(row[16].length).toBe(30);
    expect(row[16].startsWith("A B 商店")).toBe(true);
  });

  it("1000行を超えると仕訳を割らずにファイルを分ける", () => {
    const many = Array.from({ length: 700 }, (_, i) => txn({ id: `t${i}`, totalAmount: 1640, amount10: 1100, amount8: 540 }));
    const out = buildYayoiCsv(many, taxable);
    expect(out.rows).toBe(1400);
    expect(out.files).toHaveLength(2);
    for (const f of out.files) {
      const rows = cols(f);
      expect(rows.length).toBeLessThanOrEqual(1000);
      expect(rows[0][0]).toBe("2110");
      expect(rows[rows.length - 1][0]).toBe("2101");
    }
  });

  it("弥生の初期設定に無い科目は弥生の科目に置き換える", () => {
    const meet = toYayoiEntry(txn({ accountCode: "meetings", accountName: "会議費", counterparty: "スタバ", description: "" }), taxable);
    expect(meet.lines[0].debit?.account).toBe("雑費");
    expect(meet.memo).toBe("会議費 スタバ");
    const em = toYayoiEntry(txn({ paymentSource: "e_money" }), taxable);
    expect(em.lines[0].credit?.account).toBe("その他の預金");
    const bad = toYayoiEntry(txn({ accountCode: "bad_debts", accountName: "貸倒金" }), taxable);
    expect(bad.lines[0].debit?.account).toBe("貸倒金(損失)");
  });

  it("書き出す科目はすべて弥生（個人・一般）の初期設定にある", () => {
    // 弥生サポート「初期設定一覧」やよいの青色申告 の科目設定 個人/一般 から
    const yayoi = new Set(["現金", "当座預金", "普通預金", "定期預金", "その他の預金", "売掛金", "前払金", "工具器具備品",
      "事業主貸", "買掛金", "借入金", "未払金", "預り金", "事業主借", "元入金", "売上高", "雑収入", "仕入高", "租税公課", "荷造運賃",
      "水道光熱費", "旅費交通費", "通信費", "広告宣伝費", "接待交際費", "損害保険料", "修繕費", "消耗品費", "減価償却費", "福利厚生費",
      "給料賃金", "外注工賃", "利子割引料", "地代家賃", "貸倒金(損失)", "支払手数料", "車両費", "雑費"]);
    const sources = ["cash", "bank", "card", "owner", "e_money", "receivable"] as const;
    for (const a of accountTemplates("sole").filter((x) => x.category === "expense" || x.category === "revenue")) {
      for (const ps of sources) {
        const e = toYayoiEntry(txn({ kind: a.category === "revenue" ? "income" : "expense", accountCode: a.code, accountName: a.name,
          paymentSource: ps, businessRatio: 50 }), taxable);
        for (const l of e.lines) for (const s of [l.debit, l.credit]) if (s) expect(yayoi.has(s.account), `${a.name}/${ps} → ${s.account}`).toBe(true);
      }
    }
  });
});
