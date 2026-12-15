import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Google のリフレッシュトークンを DB に暗号化して保存する（AES-256-GCM）
// TOKEN_ENCRYPTION_KEY は 32 バイトを base64 にしたもの: `openssl rand -base64 32`

function key(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY が設定されていません");
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY は32バイトにしてください");
  return k;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function decryptSecret(packed: string): string {
  const [v, iv, tag, enc] = packed.split(".");
  if (v !== "v1") throw new Error("暗号化形式が不明です");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8");
}
