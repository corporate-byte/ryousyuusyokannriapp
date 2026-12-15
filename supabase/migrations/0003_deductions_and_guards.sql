-- 所得控除の入力（税額の見込み計算用）と、保存処理の安全チェック

create table public.deductions (
  user_id      uuid not null references auth.users(id) on delete cascade,
  fiscal_year  int  not null,
  key          text not null,     -- 'social_insurance' / 'small_business_mutual' / 'life_insurance' など
  amount       bigint not null default 0 check (amount >= 0),
  memo         text not null default '',
  updated_at   timestamptz not null default now(),
  primary key (user_id, fiscal_year, key)
);
alter table public.deductions enable row level security;
create policy own_all on public.deductions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 外部キーの確認は RLS を通らないので、他人の科目や領収書を指定できないように確認する
create or replace function public.guard_own_refs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from accounts where id = new.account_id and user_id = new.user_id) then
    raise exception '勘定科目が見つかりません';
  end if;
  if tg_table_name = 'transactions' then
    if (to_jsonb(new)->>'receipt_id') is not null
       and not exists (select 1 from receipts where id = (to_jsonb(new)->>'receipt_id')::uuid and user_id = new.user_id) then
      raise exception '領収書が見つかりません';
    end if;
  end if;
  return new;
end $$;

create trigger transactions_guard before insert or update on public.transactions
  for each row execute function public.guard_own_refs();
create trigger journal_lines_guard before insert or update on public.journal_lines
  for each row execute function public.guard_own_refs();
create trigger opening_balances_guard before insert or update on public.opening_balances
  for each row execute function public.guard_own_refs();
create trigger vendor_rules_guard before insert or update on public.vendor_rules
  for each row execute function public.guard_own_refs();

-- 仕訳ヘッダが本人のものか（journal_lines → journal_entries）
create or replace function public.guard_entry_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from journal_entries where id = new.entry_id and user_id = new.user_id) then
    raise exception '仕訳が見つかりません';
  end if;
  return new;
end $$;
create trigger journal_lines_entry_guard before insert or update on public.journal_lines
  for each row execute function public.guard_entry_owner();

-- 抽出結果も本人の領収書に限る
create or replace function public.guard_extraction_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from receipts where id = new.receipt_id and user_id = new.user_id) then
    raise exception '領収書が見つかりません';
  end if;
  return new;
end $$;
create trigger receipt_extractions_guard before insert on public.receipt_extractions
  for each row execute function public.guard_extraction_owner();

-- 重複の疑い（同じ日・同じ金額・似た支払先）を探す
create or replace function public.find_possible_duplicates(p_date date, p_amount bigint, p_exclude uuid default null)
returns table(id uuid, txn_date date, counterparty text, total_amount bigint)
language sql stable security invoker set search_path = public as $$
  select t.id, t.txn_date, t.counterparty, t.total_amount
    from transactions t
   where t.user_id = auth.uid() and t.deleted_at is null
     and t.total_amount = p_amount
     and t.txn_date between p_date - 1 and p_date + 1
     and (p_exclude is null or t.id <> p_exclude)
   limit 5;
$$;

-- 帳簿の明細（スプシ反映・集計用）
create or replace view public.ledger_lines with (security_invoker = true) as
select l.user_id, e.entry_date, e.entry_type, e.transaction_id, l.line_no, l.side, l.amount,
       a.id as account_id, a.code as account_code, a.name as account_name, a.category, a.statement_line,
       e.description
  from journal_lines l
  join journal_entries e on e.id = l.entry_id and e.deleted_at is null
  join accounts a on a.id = l.account_id;
