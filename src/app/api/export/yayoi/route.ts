import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { jsonError } from "@/lib/server/http";
import { toShiftJis, yayoiExport } from "@/lib/server/yayoi-export";

// GET ?year=2026        → 件数とファイル数（JSON）
// GET ?year=2026&part=1 → そのファイル（Shift-JIS の CSV）
export async function GET(req: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) return jsonError("ログインしてください", 401);
  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return jsonError("年度が正しくありません", 400);

  try {
    const out = await yayoiExport(supabase, user.id, year);
    const part = sp.get("part");
    if (part == null) {
      return NextResponse.json({ files: out.files.length, entries: out.entries, rows: out.rows, flagged: out.flagged,
        skipped: out.skipped.length, accountNames: out.accountNames, withholdingTotal: out.withholdingTotal, assets: out.assets });
    }
    const i = Number(part) - 1;
    if (!Number.isInteger(i) || i < 0 || i >= out.files.length) return jsonError("ファイルがありません", 404);
    const name = `yayoi_${year}${out.files.length > 1 ? `_${i + 1}` : ""}.csv`;
    return new NextResponse(new Uint8Array(toShiftJis(out.files[i])), {
      headers: {
        "Content-Type": "text/csv; charset=Shift_JIS",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
  }
}
