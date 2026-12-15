import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { decryptSecret, encryptSecret } from "./crypto";

export const GOOGLE_SCOPES = "openid email profile https://www.googleapis.com/auth/drive.file";

export class GoogleNotConnectedError extends Error {
  constructor() {
    super("Googleドライブとの連携が切れています。もう一度ログインしてください");
  }
}

export async function saveRefreshToken(userId: string, refreshToken: string, scope?: string) {
  const { error } = await supabaseAdmin()
    .from("google_credentials")
    .upsert({ user_id: userId, refresh_token_encrypted: encryptSecret(refreshToken), scope, updated_at: new Date().toISOString() });
  if (error) throw error;
}

// 短い間だけ使えるアクセストークンを、サーバーのメモリにだけ持つ
const cache = new Map<string, { token: string; exp: number }>();

export async function getGoogleAccessToken(userId: string): Promise<{ token: string; expiresAt: number }> {
  const hit = cache.get(userId);
  if (hit && hit.exp - Date.now() > 120_000) return { token: hit.token, expiresAt: hit.exp };

  const { data, error } = await supabaseAdmin()
    .from("google_credentials").select("refresh_token_encrypted").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new GoogleNotConnectedError();

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: decryptSecret(data.refresh_token_encrypted),
      grant_type: "refresh_token",
    }),
  });
  const body = await res.json();
  if (!res.ok) {
    if (body.error === "invalid_grant") throw new GoogleNotConnectedError();
    throw new Error(`Googleのトークン更新に失敗しました: ${body.error ?? res.status}`);
  }
  const exp = Date.now() + (body.expires_in ?? 3600) * 1000;
  cache.set(userId, { token: body.access_token, exp });
  return { token: body.access_token, expiresAt: exp };
}
