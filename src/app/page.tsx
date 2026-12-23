import Link from "next/link";
import { appContext, taxProfileOf } from "@/lib/server/context";
import { Capture } from "@/components/capture";
import { Disclaimer } from "@/components/disclaimer";
import { BottomNav } from "@/components/bottom-nav";
import { profitSummary, type LedgerLine } from "@/lib/domain/aggregate";

export default async function Home() {
  const { supabase, profile, accounts } = await appContext();
  const now = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  const monthStart = `${now.slice(0, 7)}-01`;

  const [{ data: ledger }, { data: recent }, { data: sync }, { count: unconfirmed }] = await Promise.all([
    supabase.from("ledger_lines").select("entry_date, side, account_name, category, amount").gte("entry_date", monthStart),
    supabase.from("transactions").select("id, txn_date, counterparty, total_amount, kind, accounts(name)")
      .is("deleted_at", null).order("created_at", { ascending: false }).limit(5),
    supabase.from("sheet_sync_state").select("last_synced_at, last_error, dirty_since").maybeSingle(),
    supabase.from("receipts").select("id", { count: "exact", head: true }).eq("status", "unconfirmed").is("deleted_at", null),
  ]);
  const lines = ((ledger ?? []) as { entry_date: string; side: "debit" | "credit"; account_name: string; category: LedgerLine["category"]; amount: number }[])
    .map((l) => ({ entryDate: l.entry_date, side: l.side, accountName: l.account_name, category: l.category, amount: Number(l.amount) }));
  const m = profitSummary(lines);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-4 pb-28">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-bold">{profile.business_name}</h1>
        {profile.spreadsheet_id && (
          <a className="text-sm text-blue-700" target="_blank" rel="noreferrer" href={`https://docs.google.com/spreadsheets/d/${profile.spreadsheet_id}`}>スプシを開く ↗</a>
        )}
      </header>

      <section className="grid grid-cols-3 gap-2 text-center">
        <Stat label="今月の売上" value={m.revenue} />
        <Stat label="今月の経費" value={m.expense} />
        <Stat label="差引" value={m.profit} />
      </section>

      <Capture accounts={accounts} profile={taxProfileOf(profile)} />

      {!!unconfirmed && (
        <Link href="/transactions?tab=unconfirmed" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          確認待ちの領収書が {unconfirmed} 件あります →
        </Link>
      )}
      {sync?.last_error && (
        <p className="rounded-lg bg-red-50 p-3 text-xs text-red-800">スプシへの反映に失敗しました：{sync.last_error}（設定画面から再反映できます）</p>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold">最近の記録</h2>
          <Link href="/transactions" className="text-sm text-blue-700">すべて →</Link>
        </div>
        <ul className="divide-y rounded-lg border">
          {(recent ?? []).length === 0 && <li className="p-3 text-sm text-neutral-500">まだありません。上のボタンで領収書を撮ってみましょう。</li>}
          {((recent ?? []) as unknown as { id: string; txn_date: string; counterparty: string; total_amount: number; kind: string; accounts: { name: string } | null }[]).map((t) => (
            <li key={t.id}>
              <Link href={`/transactions/${t.id}`} className="flex justify-between p-3 text-sm">
                <span>{t.txn_date.slice(5)} {t.counterparty || "（支払先なし）"}<span className="ml-2 text-xs text-neutral-500">{t.accounts?.name}</span></span>
                <span className={t.kind === "income" ? "text-green-700" : ""}>{t.kind === "income" ? "+" : ""}¥{Number(t.total_amount).toLocaleString()}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <Disclaimer compact />
      <BottomNav />
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-neutral-100 p-2">
      <div className="text-[11px] text-neutral-500">{label}</div>
      <div className="font-bold">¥{value.toLocaleString()}</div>
    </div>
  );
}
