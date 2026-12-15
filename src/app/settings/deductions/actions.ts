"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { DEDUCTION_KEYS } from "./items";

export type FormState = { message?: string; error?: string };

export async function saveDeductions(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  if (!user) return { error: "ログインしてください" };
  const year = Number(form.get("fiscal_year"));
  if (!Number.isInteger(year)) return { error: "年が正しくありません" };
  const rows = [];
  for (const key of DEDUCTION_KEYS) {
    const s = String(form.get(`amount_${key}`) ?? "").replace(/[,，円¥\s]/g, "");
    const n = s === "" ? 0 : Number(s);
    if (!Number.isInteger(n) || n < 0) return { error: "金額は0以上の整数で入れてください" };
    rows.push({ user_id: user.id, fiscal_year: year, key, amount: n, memo: String(form.get(`memo_${key}`) ?? "").slice(0, 200), updated_at: new Date().toISOString() });
  }
  const { error } = await supabase.from("deductions").upsert(rows);
  if (error) return { error: error.message };
  revalidatePath("/settings/deductions");
  return { message: "保存しました" };
}
