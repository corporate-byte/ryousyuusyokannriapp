"use client";
import { useActionState, useState } from "react";
import { completeOnboarding, type OnboardingState } from "./actions";

type Defaults = { entity_type?: string; business_name?: string; fiscal_year_start_month?: number; blue_return?: boolean;
  consumption_tax_status?: string; invoice_registration_no?: string | null; business_started_on?: string | null };

export function OnboardingForm({ defaults }: { defaults?: Defaults }) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(completeOnboarding, {});
  const [entity, setEntity] = useState(defaults?.entity_type ?? "sole");
  return (
    <form action={action} className="flex flex-col gap-4">
      <fieldset className="field">
        <legend>事業の形</legend>
        <div className="seg">
          {[["sole", "個人事業主"], ["corp", "法人"]].map(([v, l]) => (
            <label key={v}><input type="radio" name="entity_type" value={v} checked={entity === v} onChange={() => setEntity(v)} />{l}</label>
          ))}
        </div>
      </fieldset>
      <label className="field">屋号・会社名（なければ氏名）
        <input name="business_name" required defaultValue={defaults?.business_name ?? ""} />
      </label>
      {entity === "corp" ? (
        <label className="field">事業年度の始まりの月
          <select name="fiscal_year_start_month" defaultValue={defaults?.fiscal_year_start_month ?? 4}>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}月</option>)}
          </select>
        </label>
      ) : (
        <>
          <input type="hidden" name="fiscal_year_start_month" value="1" />
          <label className="field">確定申告の種類
            <select name="blue_return" defaultValue={String(defaults?.blue_return ?? true)}>
              <option value="true">青色申告</option>
              <option value="false">白色申告</option>
            </select>
          </label>
        </>
      )}
      {entity === "corp" && <input type="hidden" name="blue_return" value="false" />}
      <label className="field">消費税
        <select name="consumption_tax_status" defaultValue={defaults?.consumption_tax_status ?? "unknown"}>
          <option value="exempt">納めていない（免税事業者）</option>
          <option value="taxable">納めている（課税事業者）</option>
          <option value="unknown">わからない</option>
        </select>
        <span className="hint">「わからない」でも使えます。売上が年1,000万円以下でインボイス登録していなければ、たいてい免税です。</span>
      </label>
      <label className="field">インボイス登録番号（あれば）
        <input name="invoice_registration_no" placeholder="T1234567890123" defaultValue={defaults?.invoice_registration_no ?? ""} />
      </label>
      <label className="field">開業日（わかれば）
        <input type="date" name="business_started_on" defaultValue={defaults?.business_started_on ?? ""} />
      </label>
      <fieldset className="field">
        <legend>今までの帳簿</legend>
        <div className="seg">
          <label><input type="radio" name="start_mode" value="new" defaultChecked />今年から始める</label>
          <label><input type="radio" name="start_mode" value="switching" />ほかのソフトや紙から移る</label>
        </div>
        <span className="hint">移ってくる場合は、次の画面で年の始めの残高（現金・預金など）を入れます。</span>
      </fieldset>
      {state.error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
      <button className="btn-primary" disabled={pending}>{pending ? "準備中…（ドライブにフォルダを作っています）" : "はじめる"}</button>
    </form>
  );
}
