"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";

export type FormState = { message?: string; error?: string };

export async function saveOpeningBalances(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  if (!user) return { error: "ログインしてください" };
  const year = Number(form.get("fiscal_year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: "年度が正しくありません" };

  const { data: accounts } = await supabase.from("accounts").select("id, category").in("category", ["asset", "liability", "equity"]);
  const valid = new Set((accounts ?? []).map((a) => a.id));
  const rows: { user_id: string; fiscal_year: number; account_id: string; amount: number }[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("acc_")) continue;
    const id = k.slice(4);
    const s = String(v).replace(/[,，円¥\s]/g, "");
    if (!valid.has(id)) continue;
    if (s === "") continue;
    const n = Number(s);
    if (!Number.isInteger(n)) return { error: "金額は整数で入れてください" };
    rows.push({ user_id: user.id, fiscal_year: year, account_id: id, amount: n });
  }
  // 空欄にした科目は 0 にする
  const zero = [...valid].filter((id) => !rows.some((r) => r.account_id === id)).map((id) => ({ user_id: user.id, fiscal_year: year, account_id: id, amount: 0 }));
  const { error } = await supabase.from("opening_balances").upsert([...rows, ...zero]);
  if (error) return { error: error.message };
  revalidatePath("/settings/opening");
  return { message: "保存しました" };
}
