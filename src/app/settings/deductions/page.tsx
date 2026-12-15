import { appContext } from "@/lib/server/context";
import { DeductionsForm, DEDUCTION_ITEMS } from "./form";

export default async function DeductionsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const { supabase, profile } = await appContext();
  const year = Number(sp.year) || new Date().getFullYear();
  if (profile.entity_type !== "sole") {
    return <main className="mx-auto max-w-md p-4">所得控除は個人事業主の確定申告用の入力です。</main>;
  }
  const { data } = await supabase.from("deductions").select("key, amount, memo").eq("fiscal_year", year);
  return (
    <main className="mx-auto max-w-md p-4 pb-10">
      <h1 className="mb-1 text-lg font-bold">所得控除の入力（{year}年分）</h1>
      <p className="mb-3 text-xs text-neutral-500">
        税金の見込みを出すための入力です。領収書・控除証明書の金額をそのまま入れてください。
        基礎控除は自動で計算します（計算機能はフェーズ4で追加予定）。
      </p>
      <DeductionsForm year={year} items={DEDUCTION_ITEMS}
        values={Object.fromEntries((data ?? []).map((d) => [d.key, { amount: Number(d.amount), memo: d.memo }]))} />
    </main>
  );
}
