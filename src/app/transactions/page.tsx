import Link from "next/link";
import { appContext } from "@/lib/server/context";
import { BottomNav } from "@/components/bottom-nav";

type Search = { from?: string; to?: string; min?: string; max?: string; q?: string; tab?: string };

// 検索：日付の範囲・金額の範囲・取引先（電子帳簿保存法の検索要件）
export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase } = await appContext();

  if (sp.tab === "unconfirmed") {
    const { data } = await supabase.from("receipts").select("id, created_at, drive_web_link")
      .eq("status", "unconfirmed").is("deleted_at", null).order("created_at", { ascending: false }).limit(100);
    return (
      <main className="mx-auto max-w-md p-4 pb-28">
        <h1 className="mb-3 text-lg font-bold">確認待ちの領収書</h1>
        <p className="mb-3 text-sm text-neutral-600">画像は保存済みで、まだ帳簿に入っていないものです。</p>
        <ul className="divide-y rounded-lg border">
          {(data ?? []).map((r) => (
            <li key={r.id} className="flex justify-between p-3 text-sm">
              <span>{new Date(r.created_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}</span>
              <span className="flex gap-3">
                {r.drive_web_link && <a className="text-blue-700" href={r.drive_web_link} target="_blank" rel="noreferrer">画像</a>}
                <Link className="text-blue-700" href={`/transactions/new?receipt=${r.id}`}>入力する</Link>
              </span>
            </li>
          ))}
        </ul>
        <BottomNav />
      </main>
    );
  }

  let q = supabase.from("transactions")
    .select("id, txn_date, counterparty, total_amount, kind, business_ratio, receipt_id, accounts(name)")
    .is("deleted_at", null).order("txn_date", { ascending: false }).limit(200);
  if (sp.from) q = q.gte("txn_date", sp.from);
  if (sp.to) q = q.lte("txn_date", sp.to);
  if (sp.min) q = q.gte("total_amount", Number(sp.min));
  if (sp.max) q = q.lte("total_amount", Number(sp.max));
  if (sp.q) q = q.ilike("counterparty", `%${sp.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  const { data, error } = await q;
  type Row = { id: string; txn_date: string; counterparty: string; total_amount: number; kind: string; business_ratio: number; receipt_id: string | null; accounts: { name: string } | null };
  const rows = (data ?? []) as unknown as Row[];

  return (
    <main className="mx-auto max-w-md p-4 pb-28">
      <h1 className="mb-3 text-lg font-bold">一覧・検索</h1>
      <form className="mb-4 grid grid-cols-2 gap-2 text-sm">
        <label className="field">日付から<input type="date" name="from" defaultValue={sp.from} /></label>
        <label className="field">日付まで<input type="date" name="to" defaultValue={sp.to} /></label>
        <label className="field">金額から<input inputMode="numeric" name="min" defaultValue={sp.min} /></label>
        <label className="field">金額まで<input inputMode="numeric" name="max" defaultValue={sp.max} /></label>
        <label className="field col-span-2">取引先<input name="q" defaultValue={sp.q} /></label>
        <button className="btn-secondary col-span-2">検索</button>
      </form>
      {error && <p className="text-sm text-red-700">{error.message}</p>}
      <p className="mb-2 text-xs text-neutral-500">{rows.length} 件{rows.length === 200 && "（先頭200件）"}</p>
      <ul className="divide-y rounded-lg border">
        {rows.map((t) => (
          <li key={t.id}>
            <Link href={`/transactions/${t.id}`} className="flex justify-between gap-2 p-3 text-sm">
              <span className="min-w-0">
                <span className="mr-2 text-neutral-500">{t.txn_date}</span>{t.counterparty || "（なし）"}
                <span className="block text-xs text-neutral-500">
                  {t.accounts?.name}{t.business_ratio < 100 && ` ・事業${t.business_ratio}%`}{!t.receipt_id && t.kind === "expense" && " ・領収書なし"}
                </span>
              </span>
              <span className={`shrink-0 ${t.kind === "income" ? "text-green-700" : ""}`}>{t.kind === "income" ? "+" : ""}¥{Number(t.total_amount).toLocaleString()}</span>
            </Link>
          </li>
        ))}
      </ul>
      <BottomNav />
    </main>
  );
}
