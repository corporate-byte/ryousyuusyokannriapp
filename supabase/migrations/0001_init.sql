-- 領収書管理アプリ フェーズ1
-- 方針
--  * すべての利用者データは user_id を持ち、RLS で本人だけが読み書きできる
--  * 物理削除はしない（deleted_at による論理削除）。DELETE はトリガーで拒否する
--  * 取引・領収書・仕訳の変更は audit_log に追記される（電子帳簿保存法：訂正削除履歴）
--  * 税率・控除額などは tax_parameters に適用期間つきで持つ（コードに直書きしない）

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- 事業者プロフィール
-- ---------------------------------------------------------------
create table public.profiles (
  user_id                 uuid primary key references auth.users(id) on delete cascade,
  entity_type             text not null check (entity_type in ('sole', 'corp')),
  business_name           text not null,
  fiscal_year_start_month int  not null default 1 check (fiscal_year_start_month between 1 and 12),
  blue_return             boolean not null default true,          -- 個人：青色申告か
  consumption_tax_status  text not null default 'unknown'
                          check (consumption_tax_status in ('exempt', 'taxable', 'unknown')),
  consumption_tax_method  text check (consumption_tax_method in ('general', 'simplified', 'special_20', 'special_30')),
  invoice_registration_no text check (invoice_registration_no ~ '^T[0-9]{13}$'),
  business_started_on     date,
  drive_folder_id         text,
  spreadsheet_id          text,
  onboarded_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- 勘定科目（利用者ごと。初期設定時にテンプレートから作る）
-- ---------------------------------------------------------------
create table public.accounts (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users(id) on delete cascade,
  code                   text not null,          -- システムが参照する固定コード（例 'cash'）。任意科目は 'custom_xxx'
  name                   text not null,
  category               text not null check (category in ('asset', 'liability', 'equity', 'revenue', 'expense')),
  statement_line         text,                   -- 決算書のどの欄か（青色申告決算書の行番号など）
  default_business_ratio int  not null default 100 check (default_business_ratio between 0 and 100),
  selectable_for_expense boolean not null default false,
  is_system              boolean not null default false,
  sort_order             int  not null default 0,
  archived               boolean not null default false,
  created_at             timestamptz not null default now(),
  unique (user_id, code),
  unique (user_id, name)
);

-- ---------------------------------------------------------------
-- 領収書の原本（画像は利用者のGoogleドライブ。ここには場所とハッシュ値だけ）
-- ---------------------------------------------------------------
create table public.receipts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  drive_file_id   text not null,
  drive_web_link  text,
  sha256          text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime_type       text not null,
  byte_size       bigint not null check (byte_size > 0),
  width           int,
  height          int,
  source          text not null check (source in ('camera', 'gallery', 'pdf', 'video')),
  received_on     date,                         -- 受け取った日（入力期限の判定用）
  status          text not null default 'unconfirmed' check (status in ('unconfirmed', 'confirmed')),
  integrity       text not null default 'ok' check (integrity in ('ok', 'changed', 'missing', 'unchecked')),
  integrity_checked_at timestamptz,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, drive_file_id)
);
create index receipts_user_created on public.receipts (user_id, created_at desc);

-- AIの読み取り結果（生データを残す）
create table public.receipt_extractions (
  id          uuid primary key default gen_random_uuid(),
  receipt_id  uuid not null references public.receipts(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  model       text not null,
  result      jsonb not null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- 取引（経費・売上）
-- ---------------------------------------------------------------
create table public.transactions (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users(id) on delete cascade,
  kind                  text not null check (kind in ('expense', 'income')),
  txn_date              date not null,
  counterparty          text not null default '',
  total_amount          bigint not null check (total_amount > 0),     -- 税込
  amount_10             bigint check (amount_10 >= 0),               -- 10%対象（税込）
  amount_8              bigint check (amount_8 >= 0),                -- 8%対象（税込）
  tax_10                bigint check (tax_10 >= 0),
  tax_8                 bigint check (tax_8 >= 0),
  invoice_number        text check (invoice_number ~ '^T[0-9]{13}$'),
  is_qualified_invoice  boolean not null default false,
  payment_source        text not null check (payment_source in ('cash', 'bank', 'card', 'owner', 'e_money', 'receivable')),
  account_id            uuid not null references public.accounts(id),
  business_ratio        int not null default 100 check (business_ratio between 0 and 100),
  description           text not null default '',
  memo                  text not null default '',
  receipt_id            uuid references public.receipts(id),
  status                text not null default 'confirmed' check (status in ('draft', 'confirmed')),
  version               int not null default 1,
  deleted_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index transactions_user_date on public.transactions (user_id, txn_date desc) where deleted_at is null;
create index transactions_user_amount on public.transactions (user_id, total_amount) where deleted_at is null;
create index transactions_user_counterparty on public.transactions (user_id, counterparty) where deleted_at is null;

-- ---------------------------------------------------------------
-- 仕訳（取引から自動生成。期首残高などの手入力仕訳も入る）
-- ---------------------------------------------------------------
create table public.journal_entries (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  transaction_id  uuid unique references public.transactions(id),
  entry_date      date not null,
  entry_type      text not null default 'normal' check (entry_type in ('normal', 'opening', 'closing')),
  description     text not null default '',
  deleted_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index journal_entries_user_date on public.journal_entries (user_id, entry_date) where deleted_at is null;

create table public.journal_lines (
  id          uuid primary key default gen_random_uuid(),
  entry_id    uuid not null references public.journal_entries(id),
  user_id     uuid not null references auth.users(id) on delete cascade,
  line_no     int  not null,
  side        text not null check (side in ('debit', 'credit')),
  account_id  uuid not null references public.accounts(id),
  amount      bigint not null check (amount > 0),
  unique (entry_id, line_no)
);

-- ---------------------------------------------------------------
-- 期首残高（年ごと）
-- ---------------------------------------------------------------
create table public.opening_balances (
  user_id      uuid not null references auth.users(id) on delete cascade,
  fiscal_year  int  not null,
  account_id   uuid not null references public.accounts(id),
  amount       bigint not null,
  updated_at   timestamptz not null default now(),
  primary key (user_id, fiscal_year, account_id)
);

-- ---------------------------------------------------------------
-- 学習（支払先 → 勘定科目・事業割合）
-- ---------------------------------------------------------------
create table public.vendor_rules (
  user_id         uuid not null references auth.users(id) on delete cascade,
  vendor_key      text not null,
  account_id      uuid not null references public.accounts(id),
  business_ratio  int  not null default 100 check (business_ratio between 0 and 100),
  updated_at      timestamptz not null default now(),
  primary key (user_id, vendor_key)
);

-- ---------------------------------------------------------------
-- 税率・控除額・特例（適用期間つき）。全員が読める。書き込みは管理者だけ
-- ---------------------------------------------------------------
create table public.tax_parameters (
  id            bigserial primary key,
  key           text not null,
  entity_type   text check (entity_type in ('sole', 'corp')),   -- null は共通
  value         jsonb not null,
  valid_from    date not null,
  valid_to      date,
  needs_review  boolean not null default true,
  note          text not null default '',
  source_url    text,
  updated_at    timestamptz not null default now()
);
create index tax_parameters_key on public.tax_parameters (key, valid_from);

-- ---------------------------------------------------------------
-- 訂正・削除の履歴（追記のみ）
-- ---------------------------------------------------------------
create table public.audit_log (
  id          bigserial primary key,
  user_id     uuid not null,
  table_name  text not null,
  row_id      uuid not null,
  action      text not null check (action in ('insert', 'update', 'soft_delete')),
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
create index audit_log_row on public.audit_log (table_name, row_id, changed_at);

-- ---------------------------------------------------------------
-- Google連携（サーバーだけが触る。RLS ポリシーを作らない）
-- ---------------------------------------------------------------
create table public.google_credentials (
  user_id                  uuid primary key references auth.users(id) on delete cascade,
  refresh_token_encrypted  text not null,
  scope                    text,
  updated_at               timestamptz not null default now()
);

create table public.sheet_sync_state (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  dirty_since     timestamptz,
  last_synced_at  timestamptz,
  last_error      text
);

-- ---------------------------------------------------------------
-- AI読み取りの利用回数
-- ---------------------------------------------------------------
create table public.scan_quota (
  user_id  uuid not null references auth.users(id) on delete cascade,
  month    text not null,
  count    int  not null default 0,
  primary key (user_id, month)
);

-- ===============================================================
-- トリガー
-- ===============================================================

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger receipts_touch before update on public.receipts for each row execute function public.touch_updated_at();
create trigger transactions_touch before update on public.transactions for each row execute function public.touch_updated_at();
create trigger journal_entries_touch before update on public.journal_entries for each row execute function public.touch_updated_at();

-- 物理削除の禁止
create or replace function public.forbid_delete() returns trigger
language plpgsql as $$
begin
  raise exception '% は削除できません（deleted_at で論理削除してください）', tg_table_name;
end $$;

create trigger receipts_no_delete before delete on public.receipts for each row execute function public.forbid_delete();
create trigger transactions_no_delete before delete on public.transactions for each row execute function public.forbid_delete();
create trigger journal_entries_no_delete before delete on public.journal_entries for each row execute function public.forbid_delete();
create trigger receipt_extractions_no_delete before delete on public.receipt_extractions for each row execute function public.forbid_delete();

-- 原本の識別情報（ドライブのファイル・ハッシュ値）は変更できない
create or replace function public.receipts_immutable() returns trigger
language plpgsql as $$
begin
  if new.drive_file_id is distinct from old.drive_file_id
     or new.sha256 is distinct from old.sha256
     or new.byte_size is distinct from old.byte_size
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception '領収書の原本情報は変更できません';
  end if;
  return new;
end $$;
create trigger receipts_immutable before update on public.receipts for each row execute function public.receipts_immutable();

-- 取引の版数を自動で上げる
create or replace function public.transactions_bump_version() returns trigger
language plpgsql as $$
begin
  if row(new.*) is distinct from row(old.*) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;
create trigger transactions_version before update on public.transactions for each row execute function public.transactions_bump_version();

-- 履歴（audit_log）への追記
create or replace function public.write_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'insert';
  elsif (to_jsonb(new) ? 'deleted_at') and (to_jsonb(old)->>'deleted_at') is null and (to_jsonb(new)->>'deleted_at') is not null then
    v_action := 'soft_delete';
  else
    v_action := 'update';
  end if;
  insert into audit_log(user_id, table_name, row_id, action, old_data, new_data, changed_by)
  values (
    (to_jsonb(new)->>'user_id')::uuid, tg_table_name, (to_jsonb(new)->>'id')::uuid, v_action,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    to_jsonb(new), auth.uid()
  );
  return new;
end $$;

create trigger receipts_audit after insert or update on public.receipts for each row execute function public.write_audit_log();
create trigger transactions_audit after insert or update on public.transactions for each row execute function public.write_audit_log();
create trigger journal_entries_audit after insert or update on public.journal_entries for each row execute function public.write_audit_log();

-- 仕訳行は入れ替え式なので、消える行も履歴に残す
create or replace function public.journal_lines_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into audit_log(user_id, table_name, row_id, action, old_data, new_data, changed_by)
    values (old.user_id, 'journal_lines', old.id, 'soft_delete', to_jsonb(old), null, auth.uid());
    return old;
  end if;
  insert into audit_log(user_id, table_name, row_id, action, old_data, new_data, changed_by)
  values (new.user_id, 'journal_lines', new.id, 'insert', null, to_jsonb(new), auth.uid());
  return new;
end $$;
create trigger journal_lines_audit after insert or delete on public.journal_lines for each row execute function public.journal_lines_audit();

-- スプレッドシートの再反映が必要な印
create or replace function public.mark_sheet_dirty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := coalesce((to_jsonb(new)->>'user_id')::uuid, (to_jsonb(old)->>'user_id')::uuid);
begin
  insert into sheet_sync_state(user_id, dirty_since) values (v_user, now())
  on conflict (user_id) do update set dirty_since = coalesce(sheet_sync_state.dirty_since, now());
  return null;
end $$;
create trigger transactions_sheet_dirty after insert or update on public.transactions for each row execute function public.mark_sheet_dirty();

-- ===============================================================
-- 関数（RPC）
-- ===============================================================

-- 取引と仕訳をまとめて保存する。仕訳行はアプリ側（src/lib/domain/journal.ts）で作って渡す
create or replace function public.save_transaction(p_txn jsonb, p_lines jsonb)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_id    uuid := nullif(p_txn->>'id', '')::uuid;
  v_entry uuid;
  v_debit bigint;
  v_credit bigint;
  v_line  jsonb;
  v_no    int := 0;
begin
  if v_uid is null then raise exception 'ログインが必要です'; end if;

  select coalesce(sum((l->>'amount')::bigint) filter (where l->>'side' = 'debit'), 0),
         coalesce(sum((l->>'amount')::bigint) filter (where l->>'side' = 'credit'), 0)
    into v_debit, v_credit
    from jsonb_array_elements(p_lines) l;
  if v_debit <> v_credit or v_debit = 0 then
    raise exception '仕訳の借方と貸方が一致しません（借方 % / 貸方 %）', v_debit, v_credit;
  end if;

  if v_id is null then
    insert into transactions(
      user_id, kind, txn_date, counterparty, total_amount, amount_10, amount_8, tax_10, tax_8,
      invoice_number, is_qualified_invoice, payment_source, account_id, business_ratio,
      description, memo, receipt_id, status)
    values (
      v_uid, p_txn->>'kind', (p_txn->>'txn_date')::date, coalesce(p_txn->>'counterparty', ''),
      (p_txn->>'total_amount')::bigint, (p_txn->>'amount_10')::bigint, (p_txn->>'amount_8')::bigint,
      (p_txn->>'tax_10')::bigint, (p_txn->>'tax_8')::bigint,
      nullif(p_txn->>'invoice_number', ''), coalesce((p_txn->>'is_qualified_invoice')::boolean, false),
      p_txn->>'payment_source', (p_txn->>'account_id')::uuid, coalesce((p_txn->>'business_ratio')::int, 100),
      coalesce(p_txn->>'description', ''), coalesce(p_txn->>'memo', ''),
      nullif(p_txn->>'receipt_id', '')::uuid, coalesce(p_txn->>'status', 'confirmed'))
    returning id into v_id;
  else
    update transactions set
      kind = p_txn->>'kind',
      txn_date = (p_txn->>'txn_date')::date,
      counterparty = coalesce(p_txn->>'counterparty', ''),
      total_amount = (p_txn->>'total_amount')::bigint,
      amount_10 = (p_txn->>'amount_10')::bigint,
      amount_8 = (p_txn->>'amount_8')::bigint,
      tax_10 = (p_txn->>'tax_10')::bigint,
      tax_8 = (p_txn->>'tax_8')::bigint,
      invoice_number = nullif(p_txn->>'invoice_number', ''),
      is_qualified_invoice = coalesce((p_txn->>'is_qualified_invoice')::boolean, false),
      payment_source = p_txn->>'payment_source',
      account_id = (p_txn->>'account_id')::uuid,
      business_ratio = coalesce((p_txn->>'business_ratio')::int, 100),
      description = coalesce(p_txn->>'description', ''),
      memo = coalesce(p_txn->>'memo', ''),
      status = coalesce(p_txn->>'status', 'confirmed')
    where id = v_id and user_id = v_uid and deleted_at is null;
    if not found then raise exception '取引が見つかりません'; end if;
  end if;

  insert into journal_entries(user_id, transaction_id, entry_date, description)
  values (v_uid, v_id, (p_txn->>'txn_date')::date, coalesce(p_txn->>'counterparty', '') || ' ' || coalesce(p_txn->>'description', ''))
  on conflict (transaction_id) do update set entry_date = excluded.entry_date, description = excluded.description, deleted_at = null
  returning id into v_entry;

  delete from journal_lines where entry_id = v_entry;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_no := v_no + 1;
    insert into journal_lines(entry_id, user_id, line_no, side, account_id, amount)
    values (v_entry, v_uid, v_no, v_line->>'side', (v_line->>'account_id')::uuid, (v_line->>'amount')::bigint);
  end loop;

  if nullif(p_txn->>'receipt_id', '') is not null then
    update receipts set status = 'confirmed', received_on = coalesce(received_on, (p_txn->>'txn_date')::date)
    where id = (p_txn->>'receipt_id')::uuid and user_id = v_uid;
  end if;

  return v_id;
end $$;

-- 取引の論理削除（仕訳も一緒に）
create or replace function public.soft_delete_transaction(p_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  update transactions set deleted_at = now() where id = p_id and user_id = auth.uid() and deleted_at is null;
  if not found then raise exception '取引が見つかりません'; end if;
  update journal_entries set deleted_at = now() where transaction_id = p_id and user_id = auth.uid();
end $$;

-- AI読み取りの利用枠を1回分確保する（Edge Function から service role で呼ぶ）
create or replace function public.consume_scan_quota(p_user uuid, p_limit int)
returns table(allowed boolean, used int, lim int)
language plpgsql security definer set search_path = public as $$
declare
  v_month text := to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM');
  v_count int;
begin
  insert into scan_quota(user_id, month) values (p_user, v_month) on conflict do nothing;
  update scan_quota set count = count + 1
   where user_id = p_user and month = v_month and count < p_limit
  returning count into v_count;
  if v_count is null then
    select count into v_count from scan_quota where user_id = p_user and month = v_month;
    return query select false, v_count, p_limit;
  else
    return query select true, v_count, p_limit;
  end if;
end $$;

create or replace function public.refund_scan_quota(p_user uuid)
returns void language sql security definer set search_path = public as $$
  update scan_quota set count = greatest(count - 1, 0)
   where user_id = p_user and month = to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM');
$$;

revoke all on function public.consume_scan_quota(uuid, int) from public, anon, authenticated;
revoke all on function public.refund_scan_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_scan_quota(uuid, int) to service_role;
grant execute on function public.refund_scan_quota(uuid) to service_role;

-- ===============================================================
-- RLS
-- ===============================================================
alter table public.profiles            enable row level security;
alter table public.accounts            enable row level security;
alter table public.receipts            enable row level security;
alter table public.receipt_extractions enable row level security;
alter table public.transactions        enable row level security;
alter table public.journal_entries     enable row level security;
alter table public.journal_lines       enable row level security;
alter table public.opening_balances    enable row level security;
alter table public.vendor_rules        enable row level security;
alter table public.tax_parameters      enable row level security;
alter table public.audit_log           enable row level security;
alter table public.google_credentials  enable row level security;
alter table public.sheet_sync_state    enable row level security;
alter table public.scan_quota          enable row level security;

-- 本人のデータだけ（DELETE のポリシーは作らない＝削除できない）
create policy own_select on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_update on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_select on public.accounts for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.accounts for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_update on public.accounts for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_select on public.receipts for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.receipts for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_update on public.receipts for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_select on public.receipt_extractions for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.receipt_extractions for insert to authenticated with check (user_id = (select auth.uid()));

create policy own_select on public.transactions for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.transactions for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_update on public.transactions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_select on public.journal_entries for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.journal_entries for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_update on public.journal_entries for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_select on public.journal_lines for select to authenticated using (user_id = (select auth.uid()));
create policy own_insert on public.journal_lines for insert to authenticated with check (user_id = (select auth.uid()));
-- 仕訳行の入れ替えのため、本人の行に限り削除を許す（履歴はトリガーで残る）
create policy own_delete on public.journal_lines for delete to authenticated using (user_id = (select auth.uid()));

create policy own_all on public.opening_balances for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_all on public.vendor_rules for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy read_all on public.tax_parameters for select to authenticated using (true);
create policy own_select on public.audit_log for select to authenticated using (user_id = (select auth.uid()));
create policy own_select on public.sheet_sync_state for select to authenticated using (user_id = (select auth.uid()));
create policy own_select on public.scan_quota for select to authenticated using (user_id = (select auth.uid()));
-- google_credentials にはポリシーを作らない（service role 専用）
