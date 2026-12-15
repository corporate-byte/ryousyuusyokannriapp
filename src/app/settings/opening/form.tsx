"use client";
import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { saveOpeningBalances, type FormState } from "./actions";

type Acc = { id: string; code: string; name: string; category: string };

export function OpeningForm({ year, entity, accounts, balances }: { year: number; entity: string; accounts: Acc[]; balances: Record<string, number> }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<FormState, FormData>(saveOpeningBalances, {});
  const [vals, setVals] = useState<Record<string, string>>(
    Object.fromEntries(accounts.map((a) => [a.id, balances[a.id] ? String(balances[a.id]) : ""])),
  );
  const num = (s: string) => Number(s.replace(/[,，円¥\s]/g, "")) || 0;
  const capital = accounts.find((a) => a.code === "capital");
  const sum = (cat: string) => accounts.filter((a) => a.category === cat && (entity !== "sole" || a.code !== "capital")).reduce((s, a) => s + num(vals[a.id] ?? ""), 0);
  const assets = sum("asset");
  const liab = sum("liability");
  const equity = sum("equity");
  const soleCapital = assets - liab;
  const shown = useMemo(() => (entity === "sole" && capital ? { ...vals, [capital.id]: String(soleCapital) } : vals), [vals, entity, capital, soleCapital]);

  const group = (cat: string, title: string) => (
    <fieldset className="mb-3">
      <legend className="mb-1 font-bold">{title}</legend>
      {accounts.filter((a) => a.category === cat).map((a) => (
        <label key={a.id} className="flex items-center justify-between gap-2 py-1 text-sm">
          {a.name}
          <input name={`acc_${a.id}`} inputMode="numeric" className="w-36 text-right" value={shown[a.id] ?? ""}
            readOnly={entity === "sole" && a.code === "capital"}
            onChange={(e) => setVals((v) => ({ ...v, [a.id]: e.target.value }))} />
        </label>
      ))}
    </fieldset>
  );

  return (
    <form action={action}>
      <label className="field mb-3">年度
        <select name="fiscal_year" defaultValue={year} onChange={(e) => router.push(`/settings/opening?year=${e.target.value}`)}>
          {[year + 1, year, year - 1, year - 2].map((y) => <option key={y} value={y}>{y}年度</option>)}
        </select>
      </label>
      {group("asset", "資産")}
      {group("liability", "負債")}
      {group("equity", entity === "sole" ? "元入金" : "純資産")}
      {entity === "corp" && assets !== liab + equity && (
        <p className="mb-2 rounded bg-amber-50 p-2 text-sm">資産 ¥{assets.toLocaleString()} と 負債＋純資産 ¥{(liab + equity).toLocaleString()} が一致していません。</p>
      )}
      {state.error && <p className="mb-2 text-sm text-red-700">{state.error}</p>}
      {state.message && <p className="mb-2 text-sm text-green-700">{state.message}</p>}
      <button className="btn-primary w-full" disabled={pending}>保存</button>
    </form>
  );
}
