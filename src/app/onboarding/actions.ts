"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { accountTemplates } from "@/lib/domain/accounts";
import { normalizeInvoiceNumber, isValidInvoiceNumberFormat } from "@/lib/domain/validate";
import { getGoogleAccessToken } from "@/lib/google/token";
import { createFolder, createSpreadsheet } from "@/lib/google/api";
import { SHEET_TABS } from "@/lib/domain/sheets";

const schema = z.object({
  entity_type: z.enum(["sole", "corp"]),
  business_name: z.string().trim().min(1, "屋号・会社名を入れてください").max(100),
  fiscal_year_start_month: z.coerce.number().int().min(1).max(12),
  blue_return: z.enum(["true", "false"]).transform((v) => v === "true"),
  consumption_tax_status: z.enum(["exempt", "taxable", "unknown"]),
  invoice_registration_no: z.string().optional(),
  business_started_on: z.string().optional(),
  start_mode: z.enum(["new", "switching"]),
});

export type OnboardingState = { error?: string };

export async function completeOnboarding(_: OnboardingState, form: FormData): Promise<OnboardingState> {
  const { supabase, user } = await requireUser();
  if (!user) redirect("/login");

  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "入力を確認してください" };
  const v = parsed.data;
  const invoiceNo = normalizeInvoiceNumber(v.invoice_registration_no);
  if (invoiceNo && !isValidInvoiceNumberFormat(invoiceNo)) return { error: "登録番号は T＋13桁 です" };

  const { error: pErr } = await supabase.from("profiles").upsert({
    user_id: user.id,
    entity_type: v.entity_type,
    business_name: v.business_name,
    // 個人事業主の会計期間は 1〜12月
    fiscal_year_start_month: v.entity_type === "sole" ? 1 : v.fiscal_year_start_month,
    blue_return: v.entity_type === "sole" ? v.blue_return : false,
    consumption_tax_status: v.consumption_tax_status,
    invoice_registration_no: invoiceNo,
    business_started_on: v.business_started_on || null,
  });
  if (pErr) return { error: `保存に失敗しました: ${pErr.message}` };

  // 勘定科目（まだ無いものだけ作る）
  const { data: existing } = await supabase.from("accounts").select("code").eq("user_id", user.id);
  const have = new Set((existing ?? []).map((a) => a.code));
  const rows = accountTemplates(v.entity_type)
    .filter((t) => !have.has(t.code))
    .map((t, i) => ({
      user_id: user.id, code: t.code, name: t.name, category: t.category, statement_line: t.statementLine ?? null,
      default_business_ratio: t.defaultBusinessRatio ?? 100, selectable_for_expense: !!t.selectableForExpense,
      is_system: true, sort_order: i,
    }));
  if (rows.length) {
    const { error } = await supabase.from("accounts").insert(rows);
    if (error) return { error: `勘定科目の作成に失敗しました: ${error.message}` };
  }

  // Googleドライブに保存先フォルダとスプレッドシートを作る
  const { data: profile } = await supabase.from("profiles").select("drive_folder_id, spreadsheet_id").eq("user_id", user.id).single();
  try {
    const { token } = await getGoogleAccessToken(user.id);
    let folderId = profile?.drive_folder_id as string | null;
    if (!folderId) {
      folderId = (await createFolder(token, `領収書管理（${v.business_name}）`)).id;
      await supabase.from("profiles").update({ drive_folder_id: folderId }).eq("user_id", user.id);
    }
    if (!profile?.spreadsheet_id) {
      const ss = await createSpreadsheet(token, `帳簿（${v.business_name}）`, folderId, [...SHEET_TABS]);
      await supabase.from("profiles").update({ spreadsheet_id: ss.spreadsheetId }).eq("user_id", user.id);
    }
  } catch (e) {
    return { error: `Googleドライブの準備に失敗しました: ${e instanceof Error ? e.message : e}` };
  }

  await supabase.from("profiles").update({ onboarded_at: new Date().toISOString() }).eq("user_id", user.id);
  redirect(v.start_mode === "switching" ? "/settings/opening?welcome=1" : "/");
}
