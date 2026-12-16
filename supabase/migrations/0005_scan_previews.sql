-- 動画モード用：保存前に内容だけ読み取った結果を一時的に置く場所
-- 同じ領収書を写したコマを「読み取った内容」でまとめてから保存するため。
-- 保存するときはこの結果をそのまま使い（AIを2回呼ばない）、receipt_extractions に記録する。
create table public.scan_previews (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  model       text not null,
  result      jsonb not null,
  receipt_id  uuid references public.receipts(id) on delete set null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index scan_previews_user_idx on public.scan_previews(user_id, created_at);

alter table public.scan_previews enable row level security;
-- 書き込みは読み取り機能（サーバー側）だけ。本人は読むことだけできる
create policy scan_previews_select_own on public.scan_previews for select to authenticated using (user_id = (select auth.uid()));
