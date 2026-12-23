"use client";
import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { PAYMENT_SOURCE_LABEL, type PaymentSource } from "@/lib/domain/accounts";
import { businessPortion } from "@/lib/domain/journal";
import { vendorKey } from "@/lib/domain/validate";
import type { ScanResult } from "@/lib/client/upload";
import { ASSET_LABEL, assetOptions, estimateWithholding, needsAssetCheck, type AssetTreatment } from "@/lib/domain/assets";

export type AccountOption = { id: string; code?: string; name: string; category: string; default_business_ratio: number };
/** 源泉徴収・減価償却の案内に使う利用者の情報 */
export type TaxProfile = { entity: "sole" | "corp"; blue: boolean };

export type FormValues = {
  id?: string;
  kind: "expense" | "income";
  txn_date: string;
  counterparty: string;
  total_amount: string;
  amount_10: string;
  amount_8: string;
  invoice_number: string;
  payment_source: PaymentSource;
  account_id: string;
  business_ratio: number;
  description: string;
  memo: string;
  receipt_id?: string | null;
  withholding_tax: string;
  asset_treatment: AssetTreatment | "";
  asset_name: string;
};

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });

export function valuesFromScan(scan: ScanResult | null, accounts: AccountOption[], receiptId: string): FormValues {
  const acc = accounts.find((a) => a.name === scan?.category) ?? accounts.find((a) => a.name === "雑費");
  const pay: Record<ScanResult["payment_method"], PaymentSource> = {
    cash: "cash", card: "card", e_money: "e_money", qr: "e_money", bank: "bank", unknown: "cash",
  };
  return {
    kind: "expense",
    // 読み取れなかった日付を今日で埋めると間違いに気づきにくいので、空欄にして入力してもらう
    txn_date: scan ? (scan.date ?? "") : today(),
    counterparty: scan?.vendor ?? "",
    total_amount: scan?.total?.toString() ?? "",
    amount_10: scan?.amount_10?.toString() ?? "",
    amount_8: scan?.amount_8?.toString() ?? "",
    invoice_number: scan?.invoice_number ?? "",
    payment_source: pay[scan?.payment_method ?? "unknown"],
    account_id: acc?.id ?? "",
    business_ratio: acc?.default_business_ratio ?? 100,
    description: scan?.summary ?? "",
    memo: "",
    receipt_id: receiptId,
    withholding_tax: "", asset_treatment: "", asset_name: "",
  };
}

export function emptyValues(kind: "expense" | "income", accounts: AccountOption[]): FormValues {
  const acc = kind === "income" ? accounts.find((a) => a.category === "revenue") : accounts.find((a) => a.name === "消耗品費");
  return {
    kind, txn_date: today(), counterparty: "", total_amount: "", amount_10: "", amount_8: "", invoice_number: "",
    payment_source: kind === "income" ? "bank" : "cash", account_id: acc?.id ?? "", business_ratio: 100,
    description: "", memo: "", receipt_id: null,
    withholding_tax: "", asset_treatment: "", asset_name: "",
  };
}

const toInt = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[,，円¥\s]/g, "")));

export function TransactionForm({
  accounts, initial, lowConfidence = [], warnings = [], duplicateOf, onSaved, onCancel, profile = { entity: "sole", blue: true },
}: {
  accounts: AccountOption[];
  profile?: TaxProfile;
  initial: FormValues;
  lowConfidence?: string[];
  warnings?: string[];
  duplicateOf?: string | null;
  onSaved: (id: string) => void;
  onCancel?: () => void;
}) {
  const [v, setV] = useState<FormValues>(initial);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [learned, setLearned] = useState(false);
  const [dups, setDups] = useState<{ id: string; txn_date: string; counterparty: string; total_amount: number }[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const set = <K extends keyof FormValues>(k: K, val: FormValues[K]) => {
    setV((p) => ({ ...p, [k]: val }));
    setTouched((t) => new Set(t).add(k));
  };
  const low = (field: string) => lowConfidence.includes(field) && !touched.has(field) ? "low-confidence" : "";

  const options = useMemo(
    () => accounts.filter((a) => a.category === (v.kind === "income" ? "revenue" : "expense")),
    [accounts, v.kind],
  );

  // 学習：前にこの支払先で選んだ科目・割合を提案
  useEffect(() => {
    if (v.id || touched.has("account_id")) return;
    const key = vendorKey(v.counterparty);
    if (!key) return;
    const t = setTimeout(async () => {
      const { data } = await supabaseBrowser().from("vendor_rules").select("account_id, business_ratio").eq("vendor_key", key).maybeSingle();
      if (data && accounts.some((a) => a.id === data.account_id)) {
        setV((p) => ({ ...p, account_id: data.account_id, business_ratio: data.business_ratio }));
        setLearned(true);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [v.counterparty, v.id, touched, accounts]);

  // 重複チェック（同じ金額・前後1日）
  useEffect(() => {
    const amount = toInt(v.total_amount);
    if (!amount || !v.txn_date) return setDups([]);
    const t = setTimeout(async () => {
      const { data } = await supabaseBrowser().rpc("find_possible_duplicates", { p_date: v.txn_date, p_amount: amount, p_exclude: v.id ?? null });
      setDups((data ?? []) as typeof dups);
    }, 400);
    return () => clearTimeout(t);
  }, [v.total_amount, v.txn_date, v.id]);

  const total = toInt(v.total_amount) ?? 0;
  const account = accounts.find((a) => a.id === v.account_id);
  const assetCheck = needsAssetCheck(v.kind, account?.code, total);
  // 「1つ10万円以上の物」かどうか。編集のときは保存済みの扱いから決める
  const [isAsset, setIsAsset] = useState<boolean | null>(initial.asset_treatment ? initial.asset_treatment !== "expense" : null);
  const [unitPrice, setUnitPrice] = useState(initial.asset_treatment && initial.asset_treatment !== "expense" ? initial.total_amount : "");
  const unit = toInt(unitPrice) ?? total;
  const assetOpts = assetOptions(unit, v.txn_date || today(), profile.blue);
  const withholding = toInt(v.withholding_tax) ?? 0;

  async function save() {
    if (!v.txn_date) return setError("日付が読み取れませんでした。領収書を見て入力してください");
    if (assetCheck && isAsset === null) return setError("10万円以上の買い物です。「1つ10万円以上の物か」を選んでください");
    if (assetCheck && isAsset && !v.asset_treatment) return setError("経費にする方法を選んでください");
    if (withholding >= total && withholding > 0) return setError("源泉徴収税額が売上金額以上になっています");
    const treatment: AssetTreatment | null = !assetCheck ? null : isAsset ? (v.asset_treatment || null) : "expense";
    setSaving(true);
    setError(null);
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: v.id, kind: v.kind, txn_date: v.txn_date, counterparty: v.counterparty,
        total_amount: toInt(v.total_amount), amount_10: toInt(v.amount_10), amount_8: toInt(v.amount_8),
        invoice_number: v.invoice_number || null, payment_source: v.payment_source, account_id: v.account_id,
        business_ratio: v.kind === "income" ? 100 : v.business_ratio, description: v.description, memo: v.memo,
        receipt_id: v.receipt_id || null,
        withholding_tax: v.kind === "income" && profile.entity === "sole" ? withholding || null : null,
        asset_treatment: treatment,
        asset_name: v.asset_name,
      }),
    });
    const body = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(body.error ?? "保存に失敗しました");
    onSaved(body.id);
  }

  const payments: PaymentSource[] = v.kind === "income" ? ["bank", "cash", "receivable", "owner"] : ["cash", "card", "bank", "e_money", "owner"];

  return (
    <div className="flex flex-col gap-3">
      {warnings.length > 0 && (
        <ul className="rounded bg-amber-50 p-3 text-sm text-amber-900">{warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}</ul>
      )}
      {(duplicateOf || dups.length > 0) && (
        <div className="rounded bg-orange-50 p-3 text-sm text-orange-900">
          {duplicateOf ? "同じ画像が前にも登録されています。" : "似た取引がもうあります："}
          {dups.map((d) => <div key={d.id}>・{d.txn_date} {d.counterparty} ¥{Number(d.total_amount).toLocaleString()}</div>)}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="field">日付<input type="date" className={low("date")} value={v.txn_date} onChange={(e) => set("txn_date", e.target.value)} /></label>
        <label className="field">金額（税込）
          <input inputMode="numeric" className={`text-right text-lg font-bold ${low("total")}`} value={v.total_amount}
            onChange={(e) => set("total_amount", e.target.value)} placeholder="0" />
        </label>
      </div>

      <label className="field">{v.kind === "income" ? "取引先" : "支払先"}
        <input className={low("vendor")} value={v.counterparty} onChange={(e) => { set("counterparty", e.target.value); setTouched((t) => new Set(t).add("vendor")); }} />
      </label>

      <label className="field">勘定科目{learned && <span className="hint">（前回の選択から提案）</span>}
        <select className={low("category")} value={v.account_id} onChange={(e) => {
          const a = accounts.find((x) => x.id === e.target.value);
          set("account_id", e.target.value);
          setTouched((t) => new Set(t).add("category"));
          if (a && !touched.has("business_ratio")) setV((p) => ({ ...p, account_id: e.target.value, business_ratio: a.default_business_ratio }));
        }}>
          <option value="" disabled>選んでください</option>
          {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>

      <fieldset className="field">
        <legend>{v.kind === "income" ? "受け取り方" : "払い方"}</legend>
        <div className={`chips ${low("payment_method")}`}>
          {payments.map((p) => (
            <button type="button" key={p} aria-pressed={v.payment_source === p} onClick={() => set("payment_source", p)}>
              {PAYMENT_SOURCE_LABEL[p]}
            </button>
          ))}
        </div>
      </fieldset>

      {v.kind === "expense" && (
        <label className="field">事業で使った割合：{v.business_ratio}%
          {v.business_ratio < 100 && total > 0 && <span className="hint">経費にするのは ¥{businessPortion(total, v.business_ratio).toLocaleString()}</span>}
          <input type="range" min={0} max={100} step={5} value={v.business_ratio} onChange={(e) => set("business_ratio", Number(e.target.value))} />
        </label>
      )}

      {v.kind === "income" && profile.entity === "sole" && (
        <fieldset className="field rounded-lg border p-3">
          <legend>源泉徴収（報酬から所得税が引かれて振り込まれた場合）</legend>
          <div className="flex items-center gap-2">
            <input inputMode="numeric" className="flex-1 text-right" placeholder="引かれた額（なければ空欄）" value={v.withholding_tax}
              onChange={(e) => set("withholding_tax", e.target.value)} />
            <button type="button" className="btn-secondary whitespace-nowrap text-sm" disabled={!total}
              onClick={() => set("withholding_tax", String(estimateWithholding(total)))}>10.21%で計算</button>
          </div>
          <p className="hint">
            金額は請求した額（引かれる前）を入れてください。
            {withholding > 0 && total > withholding && <> 入金額 ¥{(total - withholding).toLocaleString()}・引かれた ¥{withholding.toLocaleString()} は確定申告で差し引かれます（事業主貸で記帳）。</>}
            計算の額は目安です。支払明細・支払調書の額を入れてください。
          </p>
        </fieldset>
      )}

      {assetCheck && (
        <fieldset className="field rounded-lg border-2 border-amber-400 bg-amber-50 p-3">
          <legend className="font-bold">10万円以上の買い物です</legend>
          <p className="text-sm">この中に「1つ（1セット）で10万円以上の物」はありますか？（パソコン・カメラ・機械・家具など）</p>
          <div className="chips mt-1">
            <button type="button" aria-pressed={isAsset === false} onClick={() => { setIsAsset(false); set("asset_treatment", ""); }}>ない（そのまま経費）</button>
            <button type="button" aria-pressed={isAsset === true} onClick={() => { setIsAsset(true); if (!v.asset_treatment) set("asset_treatment", assetOptions(unit, v.txn_date || today(), profile.blue)[0].value); }}>ある</button>
          </div>
          {isAsset && (
            <div className="mt-2 flex flex-col gap-2">
              <label className="field">物の名前<input value={v.asset_name} placeholder="例：ノートパソコン" onChange={(e) => set("asset_name", e.target.value)} /></label>
              <label className="field">その物の金額（1つあたり・税込）
                <input inputMode="numeric" className="text-right" value={unitPrice} placeholder={String(total)} onChange={(e) => {
                  setUnitPrice(e.target.value);
                  const first = assetOptions(toInt(e.target.value) ?? total, v.txn_date || today(), profile.blue)[0].value;
                  set("asset_treatment", first);
                }} />
              </label>
              {assetOpts.map((o, i) => (
                <label key={o.value} className={`flex gap-2 rounded border bg-white p-2 text-sm ${v.asset_treatment === o.value ? "border-blue-600" : ""}`}>
                  <input type="radio" name="asset" checked={v.asset_treatment === o.value} onChange={() => set("asset_treatment", o.value)} />
                  <span><b>{o.label}</b>{i === 0 && <span className="hint">（おすすめ）</span>}<br /><span className="text-neutral-600">{o.detail}</span></span>
                </label>
              ))}
              {v.asset_treatment && v.asset_treatment !== "expense" && (
                <p className="hint">
                  「工具器具備品」として記帳します。弥生では取り込んだあと［固定資産の登録］で「{ASSET_LABEL[v.asset_treatment]}」として登録すると、
                  その年の経費（減価償却費）が計算されます。事業で使う割合（{v.business_ratio}%）も登録の時に入れてください。
                  金額の基準は税制改正で変わることがあります（要確認）。
                </p>
              )}
            </div>
          )}
        </fieldset>
      )}

      <button type="button" className="text-left text-sm text-blue-700" onClick={() => setMore(!more)}>
        {more ? "▲ 閉じる" : "▼ 税率・登録番号・メモ"}
      </button>
      {more && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="field">10%対象<input inputMode="numeric" className={low("amount_10")} value={v.amount_10} onChange={(e) => set("amount_10", e.target.value)} /></label>
            <label className="field">8%対象<input inputMode="numeric" className={low("amount_8")} value={v.amount_8} onChange={(e) => set("amount_8", e.target.value)} /></label>
          </div>
          <label className="field">登録番号（T＋13桁）
            <input className={low("invoice_number")} value={v.invoice_number} onChange={(e) => set("invoice_number", e.target.value)} placeholder="なし" />
          </label>
          <label className="field">内容<input value={v.description} onChange={(e) => set("description", e.target.value)} /></label>
          <label className="field">メモ<textarea rows={2} value={v.memo} onChange={(e) => set("memo", e.target.value)} /></label>
        </div>
      )}
      {lowConfidence.length > 0 && <p className="text-xs text-neutral-500"><span className="low-confidence px-1">黄色</span> はAIの自信が低い項目です。確認してください。</p>}

      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="sticky bottom-0 flex gap-2 bg-white/90 py-2 backdrop-blur">
        {onCancel && <button type="button" className="btn-secondary flex-1" onClick={onCancel}>あとで</button>}
        <button type="button" className="btn-primary flex-[2]" disabled={saving || !v.account_id || !total} onClick={save}>
          {saving ? "保存中…" : "保存"}
        </button>
      </div>
    </div>
  );
}
