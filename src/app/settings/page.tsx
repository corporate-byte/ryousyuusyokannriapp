import Link from "next/link";
import { appContext } from "@/lib/server/context";
import { BottomNav } from "@/components/bottom-nav";
import { Disclaimer } from "@/components/disclaimer";
import { ResyncButton, LogoutButton } from "./buttons";

export default async function SettingsPage() {
  const { supabase, profile } = await appContext();
  const [{ data: sync }, { data: quota }, { count: review }] = await Promise.all([
    supabase.from("sheet_sync_state").select("last_synced_at, last_error").maybeSingle(),
    supabase.from("scan_quota").select("month, count").order("month", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("tax_parameters").select("id", { count: "exact", head: true }).eq("needs_review", true),
  ]);
  const ENTITY = { sole: "個人事業主", corp: "法人" } as Record<string, string>;
  const TAX = { exempt: "免税事業者", taxable: "課税事業者", unknown: "わからない" } as Record<string, string>;

  return (
    <main className="mx-auto flex max-w-md flex-col gap-5 p-4 pb-28">
      <h1 className="text-lg font-bold">設定</h1>
      <section className="rounded-lg border p-3 text-sm">
        <div className="flex justify-between"><span>{profile.business_name}</span><span>{ENTITY[profile.entity_type]}</span></div>
        <div className="text-neutral-600">
          消費税：{TAX[profile.consumption_tax_status]}
          {profile.entity_type === "sole" && ` ・${profile.blue_return ? "青色申告" : "白色申告"}`}
          {profile.entity_type === "corp" && ` ・事業年度 ${profile.fiscal_year_start_month}月始まり`}
        </div>
        <Link href="/onboarding" className="btn-secondary mt-2 block text-center">基本情報を変える</Link>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-bold">スプレッドシート</h2>
        {profile.spreadsheet_id && <a className="text-sm text-blue-700" target="_blank" rel="noreferrer" href={`https://docs.google.com/spreadsheets/d/${profile.spreadsheet_id}`}>帳簿のスプシを開く ↗</a>}
        <p className="text-xs text-neutral-500">
          アプリの内容を正として自動で書き出します（スプシ側で直しても、次の反映で上書きされます）。
          最終反映：{sync?.last_synced_at ? new Date(sync.last_synced_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "まだ"}
        </p>
        {sync?.last_error && <p className="text-xs text-red-700">前回のエラー：{sync.last_error}</p>}
        <ResyncButton />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-bold">申告</h2>
        <Link href="/settings/yayoi" className="btn-primary text-center">弥生で申告する（弥生用ファイルを作る）</Link>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-bold">残高・控除</h2>
        <Link href="/settings/opening" className="btn-secondary text-center">年の始めの残高（期首残高）</Link>
        {profile.entity_type === "sole" && <Link href="/settings/deductions" className="btn-secondary text-center">所得控除の入力（社会保険料など）</Link>}
      </section>

      <section className="text-sm text-neutral-600">
        <p>今月のAI読み取り：{quota?.month === new Date().toISOString().slice(0, 7) ? quota.count : 0} 枚</p>
        {!!review && <p className="mt-1 text-xs">税率・特例の設定値のうち {review} 件は「要確認」です（運営側で国税庁資料と照合中）。</p>}
      </section>

      <Disclaimer />
      <LogoutButton />
      <BottomNav />
    </main>
  );
}
