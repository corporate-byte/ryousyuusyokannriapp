import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";

// 設定の確認用（値そのものは返さない。あるか・形が正しいかだけ）
export async function GET() {
  const env = (k: string) => !!process.env[k]?.trim();
  const keyLen = (() => {
    try { return Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? "", "base64").length; } catch { return 0; }
  })();
  let adminDb = "untested";
  try {
    const { error } = await supabaseAdmin().from("google_credentials").select("user_id", { head: true, count: "exact" });
    adminDb = error ? `error: ${error.message}` : "ok";
  } catch (e) {
    adminDb = `error: ${e instanceof Error ? e.message : String(e)}`;
  }
  return NextResponse.json({
    NEXT_PUBLIC_SUPABASE_URL: env("NEXT_PUBLIC_SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    SUPABASE_SECRET_KEY: env("SUPABASE_SECRET_KEY"),
    GOOGLE_CLIENT_ID: env("GOOGLE_CLIENT_ID"),
    GOOGLE_CLIENT_SECRET: env("GOOGLE_CLIENT_SECRET"),
    TOKEN_ENCRYPTION_KEY_bytes: keyLen,
    TOKEN_ENCRYPTION_KEY_ok: keyLen === 32,
    admin_db: adminDb,
  }, { headers: { "Cache-Control": "no-store" } });
}
