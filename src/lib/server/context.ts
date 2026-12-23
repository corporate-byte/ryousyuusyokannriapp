import "server-only";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import type { AccountOption, TaxProfile } from "@/components/transaction-form";

/** ログイン済み・初期設定済みであることを確かめて、よく使う情報を返す */
export async function appContext() {
  const { supabase, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle();
  if (!profile?.onboarded_at) redirect("/onboarding");
  const { data: accounts } = await supabase.from("accounts")
    .select("id, code, name, category, default_business_ratio, statement_line, archived")
    .eq("archived", false).order("sort_order");
  return { supabase, user, profile, accounts: (accounts ?? []) as (AccountOption & { code: string; statement_line: string | null })[] };
}

/** 入力画面に渡す、源泉徴収・減価償却の案内用の情報 */
export function taxProfileOf(profile: { entity_type: string; blue_return: boolean }): TaxProfile {
  return profile.entity_type === "corp" ? { entity: "corp", blue: true } : { entity: "sole", blue: !!profile.blue_return };
}
