import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { getGoogleAccessToken } from "@/lib/google/token";
import { getFile } from "@/lib/google/api";
import { handleError, jsonError } from "@/lib/server/http";

const schema = z.object({
  driveFileId: z.string().min(10).max(200),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  source: z.enum(["camera", "gallery", "pdf", "video"]),
});

// ドライブに上がった原本を確認して登録する（ハッシュ値が一致しないものは受け付けない）
export async function POST(req: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) return jsonError("ログインしてください", 401);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("入力が正しくありません");
  const { driveFileId, sha256, source } = parsed.data;

  try {
    const { data: profile } = await supabase.from("profiles").select("drive_folder_id").eq("user_id", user.id).single();
    const { token } = await getGoogleAccessToken(user.id);
    const f = await getFile(token, driveFileId);
    if (f.trashed) return jsonError("ファイルがゴミ箱にあります");
    if (!f.parents?.includes(profile?.drive_folder_id ?? "")) return jsonError("保存先フォルダが違います");
    if (f.sha256Checksum && f.sha256Checksum !== sha256) return jsonError("アップロードした画像が壊れている可能性があります。もう一度撮ってください");
    if (!f.size || Number(f.size) <= 0) return jsonError("ファイルが空です");

    // 同じ画像（ハッシュ一致）がもうあれば知らせる
    const { data: dup } = await supabase.from("receipts").select("id, status").eq("sha256", sha256).is("deleted_at", null).limit(1);

    const { data, error } = await supabase.from("receipts").insert({
      user_id: user.id,
      drive_file_id: f.id,
      drive_web_link: f.webViewLink ?? null,
      sha256,
      mime_type: f.mimeType,
      byte_size: Number(f.size),
      width: f.imageMediaMetadata?.width ?? null,
      height: f.imageMediaMetadata?.height ?? null,
      source,
      received_on: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }),
      integrity: f.sha256Checksum ? "ok" : "unchecked",
      integrity_checked_at: f.sha256Checksum ? new Date().toISOString() : null,
    }).select("id").single();
    if (error) throw error;
    return NextResponse.json({ receiptId: data.id, duplicateOf: dup?.[0]?.id ?? null });
  } catch (e) {
    return handleError(e);
  }
}
