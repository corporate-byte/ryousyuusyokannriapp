import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { saveRefreshToken } from "@/lib/google/token";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/login?error=no_code", url.origin));

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.session) return NextResponse.redirect(new URL("/login?error=auth", url.origin));

  // Googleドライブを触るためのリフレッシュトークンを暗号化して保存（ブラウザには残さない）
  const refresh = data.session.provider_refresh_token;
  if (!refresh) return NextResponse.redirect(new URL("/login?error=no_refresh", url.origin));
  try {
    await saveRefreshToken(data.session.user.id, refresh);
  } catch (e) {
    console.error("saveRefreshToken failed", e);
    return NextResponse.redirect(new URL("/login?error=token_save", url.origin));
  }

  const { data: profile } = await supabase.from("profiles").select("onboarded_at").eq("user_id", data.session.user.id).maybeSingle();
  return NextResponse.redirect(new URL(profile?.onboarded_at ? "/" : "/onboarding", url.origin));
}
