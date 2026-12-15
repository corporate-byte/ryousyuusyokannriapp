import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { syncSpreadsheet } from "@/lib/server/sheet-sync";
import { jsonError } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) return jsonError("ログインしてください", 401);
  const { year } = await req.json().catch(() => ({}));
  const y = Number.isInteger(year) ? year : new Date().getFullYear();
  const r = await syncSpreadsheet(supabase, user.id, y);
  return r.ok ? NextResponse.json(r) : jsonError(r.error, 500);
}
