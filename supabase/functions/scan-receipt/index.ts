// 領収書の読み取り（Supabase Edge Function）
// ブラウザが縮小した画像（またはPDF）を受け取り、Claude で読み取って結果を返す。
// 画像は保存しない（原本は利用者のGoogleドライブにある）。読み取り結果は receipt_extractions に残す。
// 呼び方は3通り：
//   { receipt_id, data, media_type }  … 読み取って、その領収書の結果として記録
//   { preview: true, data, media_type } … 保存前に内容だけ読む（動画で同じ領収書をまとめる用）。scan_previews に置く
//   { receipt_id, preview_id }          … 先に読んだ結果をその領収書の結果として記録（AIは呼ばない）
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = Deno.env.get("CLAUDE_MODEL") ?? "claude-haiku-5-5";
const MONTHLY_LIMIT = Number(Deno.env.get("SCAN_MONTHLY_LIMIT") ?? "300");
const APP_ORIGINS = (Deno.env.get("APP_ORIGINS") ?? "http://localhost:3000").split(",").map((s) => s.trim());
const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
type ImageMime = (typeof IMAGE_MIME)[number];

const anthropic = new Anthropic(); // ANTHROPIC_API_KEY をシークレットに設定
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const nullable = (t: string, description: string) => ({ anyOf: [{ type: t }, { type: "null" }], description });

const FIELDS = ["date", "vendor", "total", "amount_10", "amount_8", "invoice_number", "payment_method", "category"] as const;

const SCHEMA = {
  type: "object",
  properties: {
    doc_type: { type: "string", enum: ["receipt", "invoice", "handwritten_receipt", "not_receipt"] },
    date: nullable("string", "取引日 YYYY-MM-DD"),
    vendor: nullable("string", "発行者（店名・会社名）"),
    total: nullable("integer", "支払総額（税込・円）。お預り・お釣りは含めない"),
    amount_10: nullable("integer", "10%対象の税込金額"),
    amount_8: nullable("integer", "8%（軽減税率）対象の税込金額"),
    invoice_number: nullable("string", "適格請求書発行事業者の登録番号 T+13桁"),
    payment_method: { type: "string", enum: ["cash", "card", "e_money", "qr", "bank", "unknown"] },
    items: {
      type: "array",
      description: "品目（最大10件）",
      items: {
        type: "object",
        properties: { name: { type: "string" }, amount: nullable("integer", "税込金額"), reduced_rate: { type: "boolean" } },
        required: ["name", "amount", "reduced_rate"],
        additionalProperties: false,
      },
    },
    summary: { type: "string", description: "摘要。何を買ったかを20文字程度で" },
    category: { type: "string", description: "勘定科目。候補リストから1つ" },
    low_confidence: {
      type: "array",
      items: { type: "string", enum: [...FIELDS] },
      description: "読み取り・判断に自信がない項目名",
    },
    warnings: { type: "array", items: { type: "string" }, description: "注意点（日本語で短く）" },
  },
  required: ["doc_type", "date", "vendor", "total", "amount_10", "amount_8", "invoice_number", "payment_method",
    "items", "summary", "category", "low_confidence", "warnings"],
  additionalProperties: false,
};

const SYSTEM = `あなたは日本の領収書・レシート・請求書を記帳用に読み取る担当者です。
画像から取引内容を読み取り、指定のJSONで返してください。
- total は実際に支払った税込総額。「お預り」「お釣り」「ポイント利用前の金額」と取り違えない。
- 和暦は西暦に直す（令和8年=2026年）。年が省略されていたら基準日に最も近い過去の日付にする。
- 登録番号は「T」に続く13桁の数字のみ。見当たらなければ null。
- 税率ごとの対象額が書かれていなければ amount_10 / amount_8 は null。「※」「★」などの軽減税率マークに注意。
- category は候補リストから最も適切なものを1つ選ぶ。判断材料が乏しければ「雑費」にして low_confidence に入れる。
- 文字がかすれている・推測した項目は必ず low_confidence に入れる。
- 領収書でない画像は doc_type を not_receipt にする。`;

function cors(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": APP_ORIGINS.includes(origin) ? origin : APP_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json; charset=utf-8" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // 利用者のログイン（Supabase の JWT）を確認し、その人の権限でDBを触る
  const authHeader = req.headers.get("Authorization") ?? "";
  const userDb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: auth } = await userDb.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""));
  const user = auth?.user;
  if (!user) return json({ error: "unauthorized" }, 401);

  let body: { receipt_id?: string; data?: string; media_type?: string; today?: string; preview?: boolean; preview_id?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const { receipt_id, data, media_type, preview_id } = body;
  const preview = body.preview === true;

  // 本人の領収書か確認（RLS）
  if (receipt_id) {
    const { data: receipt } = await userDb.from("receipts").select("id").eq("id", receipt_id).maybeSingle();
    if (!receipt) return json({ error: "not_found" }, 404);
  }

  // 先に読んだ結果を付ける（1回だけ・24時間以内・本人のもの）
  if (preview_id) {
    if (!receipt_id) return json({ error: "bad_request" }, 400);
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { data: claimed } = await admin.from("scan_previews")
      .update({ used_at: new Date().toISOString(), receipt_id })
      .eq("id", preview_id).eq("user_id", user.id).is("used_at", null).gte("created_at", since)
      .select("model, result").maybeSingle();
    if (!claimed) return json({ error: "preview_not_found", message: "先に読み取った結果が見つかりません。もう一度読み取ってください" }, 404);
    await userDb.from("receipt_extractions").insert({ receipt_id, user_id: user.id, model: claimed.model, result: claimed.result });
    return json({ result: claimed.result });
  }

  const isPdf = media_type === "application/pdf";
  if ((!receipt_id && !preview) || !data || !(isPdf || IMAGE_MIME.includes(media_type as ImageMime))) {
    return json({ error: "bad_request", message: "画像が見つかりません" }, 400);
  }
  if (data.length * 0.75 > MAX_BYTES) return json({ error: "too_large", message: "画像が大きすぎます" }, 413);

  const { data: accounts } = await userDb.from("accounts").select("name").eq("selectable_for_expense", true).eq("archived", false).order("sort_order");
  const categories = (accounts ?? []).map((a: { name: string }) => a.name);
  const today = /^\d{4}-\d{2}-\d{2}$/.test(body.today ?? "") ? body.today! : new Date().toISOString().slice(0, 10);

  const { data: quota, error: qErr } = await admin
    .rpc("consume_scan_quota", { p_user: user.id, p_limit: MONTHLY_LIMIT })
    .single<{ allowed: boolean; used: number; lim: number }>();
  if (qErr || !quota) return json({ error: "server_error" }, 500);
  if (!quota.allowed) {
    return json({ error: "quota_exceeded", message: `今月の読み取り上限（${quota.lim}枚）に達しました。手入力はできます`, used: quota.used, limit: quota.lim }, 429);
  }

  try {
    const source = isPdf
      ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data } }
      : { type: "image" as const, source: { type: "base64" as const, media_type: media_type as ImageMime, data } };
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{
        role: "user",
        content: [
          source,
          { type: "text", text: `基準日: ${today}\n勘定科目の候補: ${categories.join("、") || "消耗品費、旅費交通費、会議費、接待交際費、通信費、雑費"}` },
        ],
      }],
    });
    if (response.stop_reason === "refusal") throw new Error("refusal");
    const text = response.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") throw new Error("no_text");
    const result = JSON.parse(text.text);

    // 形式チェック（怪しいものは黄色表示に回す）
    const low = new Set<string>(result.low_confidence ?? []);
    if (result.invoice_number && !/^T\d{13}$/.test(result.invoice_number)) {
      result.warnings.push(`登録番号の形式が正しくありません（${result.invoice_number}）`);
      result.invoice_number = null;
      low.add("invoice_number");
    }
    if (result.date && !/^\d{4}-\d{2}-\d{2}$/.test(result.date)) { result.date = null; low.add("date"); }
    if (result.date && result.date > today) { result.warnings.push("日付が未来になっています"); low.add("date"); }
    if (categories.length && !categories.includes(result.category)) {
      result.category = categories.includes("雑費") ? "雑費" : categories[0];
      low.add("category");
    }
    if (result.total != null && (result.amount_10 ?? 0) + (result.amount_8 ?? 0) > result.total) {
      result.warnings.push("税率別の金額の合計が総額を超えています"); low.add("amount_10"); low.add("amount_8");
    }
    if (result.total == null) low.add("total");
    result.low_confidence = [...low];

    if (receipt_id) {
      await userDb.from("receipt_extractions").insert({ receipt_id, user_id: user.id, model: MODEL, result });
      return json({ result, used: quota.used, limit: quota.lim });
    }
    const { data: pv, error: pvErr } = await admin.from("scan_previews").insert({ user_id: user.id, model: MODEL, result }).select("id").single();
    if (pvErr || !pv) throw new Error("preview_save_failed");
    return json({ result, preview_id: pv.id, used: quota.used, limit: quota.lim });
  } catch (e) {
    await admin.rpc("refund_scan_quota", { p_user: user.id });
    if (e instanceof Anthropic.RateLimitError) {
      return json({ error: "busy", message: "混み合っています。少し待ってからもう一度お試しください" }, 503);
    }
    console.error("scan error", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    return json({ error: "scan_failed", message: "読み取りに失敗しました。手入力するか撮り直してください" }, 502);
  }
});
