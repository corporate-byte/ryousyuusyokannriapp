import { NextResponse, type NextRequest, after } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { fiscalYearOf, syncSpreadsheet } from "@/lib/server/sheet-sync";
import { handleError, jsonError } from "@/lib/server/http";

// 取り消し（論理削除。データと履歴は残る）
export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  if (!user) return jsonError("ログインしてください", 401);
  try {
    const { data: t } = await supabase.from("transactions").select("txn_date").eq("id", id).single();
    const { error } = await supabase.rpc("soft_delete_transaction", { p_id: id });
    if (error) return jsonError(error.message);
    if (t) {
      const { data: p } = await supabase.from("profiles").select("fiscal_year_start_month").eq("user_id", user.id).single();
      after(() => syncSpreadsheet(supabase, user.id, fiscalYearOf(t.txn_date, p?.fiscal_year_start_month ?? 1)));
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
