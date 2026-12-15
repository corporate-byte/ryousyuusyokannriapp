import { NextResponse } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { getGoogleAccessToken } from "@/lib/google/token";
import { handleError, jsonError } from "@/lib/server/http";

// ブラウザからドライブへ直接アップロードするための短時間トークン（drive.file スコープ）
export async function GET() {
  const { supabase, user } = await requireUser();
  if (!user) return jsonError("ログインしてください", 401);
  try {
    const { data: profile } = await supabase.from("profiles").select("drive_folder_id").eq("user_id", user.id).single();
    if (!profile?.drive_folder_id) return jsonError("初期設定が終わっていません", 409);
    const { token, expiresAt } = await getGoogleAccessToken(user.id);
    return NextResponse.json({ accessToken: token, expiresAt, folderId: profile.drive_folder_id }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleError(e);
  }
}
