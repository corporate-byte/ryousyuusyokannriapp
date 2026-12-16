import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { handleError, jsonError } from "@/lib/server/http";

// まだ帳簿に入れていない領収書を取り消す（論理削除。ドライブの画像と履歴は残る）
export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  if (!user) return jsonError("ログインしてください", 401);
  try {
    const { data, error } = await supabase.from("receipts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id).eq("status", "unconfirmed").is("deleted_at", null)
      .select("id");
    if (error) throw error;
    if (!data?.length) return jsonError("取り消せる領収書が見つかりません（帳簿に入れたものは取引の画面から取り消してください）", 404);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
