import { NextResponse, type NextRequest, after } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { saveTransaction, SaveError } from "@/lib/server/save-transaction";
import { fiscalYearOf, syncSpreadsheet } from "@/lib/server/sheet-sync";
import { handleError, jsonError } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) return jsonError("ログインしてください", 401);
  const body = await req.json().catch(() => null);
  try {
    const id = await saveTransaction(supabase, user.id, body);
    // 保存の返事は先に返し、スプシへの反映は後ろで行う
    const { data: p } = await supabase.from("profiles").select("fiscal_year_start_month").eq("user_id", user.id).single();
    const year = fiscalYearOf(body.txn_date, p?.fiscal_year_start_month ?? 1);
    after(() => syncSpreadsheet(supabase, user.id, year));
    return NextResponse.json({ id });
  } catch (e) {
    if (e instanceof SaveError) return jsonError(e.message);
    return handleError(e);
  }
}
