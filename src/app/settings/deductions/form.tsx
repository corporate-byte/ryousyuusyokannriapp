"use client";
import { useActionState } from "react";
import { saveDeductions, type FormState } from "./actions";
export { DEDUCTION_ITEMS } from "./items";
import type { DEDUCTION_ITEMS as Items } from "./items";

export function DeductionsForm({ year, items, values }: { year: number; items: typeof Items; values: Record<string, { amount: number; memo: string }> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveDeductions, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="fiscal_year" value={year} />
      {items.map((it) => (
        <label key={it.key} className="field">{it.label}
          <input name={`amount_${it.key}`} inputMode="numeric" className="text-right" defaultValue={values[it.key]?.amount || ""} placeholder="0" />
          {it.hint && <span className="hint">{it.hint}</span>}
          <input name={`memo_${it.key}`} placeholder="メモ" defaultValue={values[it.key]?.memo ?? ""} className="text-xs" />
        </label>
      ))}
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      {state.message && <p className="text-sm text-green-700">{state.message}</p>}
      <button className="btn-primary" disabled={pending}>保存</button>
    </form>
  );
}
