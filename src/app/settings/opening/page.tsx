import { appContext } from "@/lib/server/context";
import { OpeningForm } from "./form";

export default async function OpeningPage({ searchParams }: { searchParams: Promise<{ year?: string; welcome?: string }> }) {
  const sp = await searchParams;
  const { supabase, profile, accounts } = await appContext();
  const year = Number(sp.year) || new Date().getFullYear();
  const { data: balances } = await supabase.from("opening_balances").select("account_id, amount").eq("fiscal_year", year);
  const bs = accounts.filter((a) => ["asset", "liability", "equity"].includes(a.category))
    // 事業主貸・事業主借は毎年0から始まるので入力しない
    .filter((a) => !["owner_draw", "owner_contribution"].includes(a.code));
  return (
    <main className="mx-auto max-w-md p-4 pb-10">
      <h1 className="mb-1 text-lg font-bold">年の始めの残高</h1>
      {sp.welcome && <p className="mb-2 rounded bg-blue-50 p-2 text-sm">ほかのソフトや紙から移る場合、前年末の貸借対照表の金額を入れてください。わからない項目は空欄で大丈夫です。</p>}
      <p className="mb-3 text-xs text-neutral-500">
        {profile.entity_type === "sole"
          ? "元入金は「資産の合計 − 負債の合計」になります（自動計算）。"
          : "資本金・繰越利益剰余金は前期の決算書の金額を入れてください。資産 = 負債 + 純資産 になるか確認できます。"}
      </p>
      <OpeningForm year={year} entity={profile.entity_type} accounts={bs.map((a) => ({ id: a.id, code: a.code, name: a.name, category: a.category }))}
        balances={Object.fromEntries((balances ?? []).map((b) => [b.account_id, Number(b.amount)]))} />
    </main>
  );
}
