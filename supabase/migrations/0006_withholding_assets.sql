-- 売上の源泉徴収税額と、10万円以上の買い物の扱い（減価償却）を取引に持たせる
alter table public.transactions
  add column if not exists withholding_tax bigint check (withholding_tax >= 0),
  add column if not exists asset_treatment text check (asset_treatment in ('expense', 'small_special', 'lump_3y', 'depreciate')),
  add column if not exists asset_name text not null default '';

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
      description, memo, receipt_id, status, withholding_tax, asset_treatment, asset_name)
    values (
      v_uid, p_txn->>'kind', (p_txn->>'txn_date')::date, coalesce(p_txn->>'counterparty', ''),
      (p_txn->>'total_amount')::bigint, (p_txn->>'amount_10')::bigint, (p_txn->>'amount_8')::bigint,
      (p_txn->>'tax_10')::bigint, (p_txn->>'tax_8')::bigint,
      nullif(p_txn->>'invoice_number', ''), coalesce((p_txn->>'is_qualified_invoice')::boolean, false),
      p_txn->>'payment_source', (p_txn->>'account_id')::uuid, coalesce((p_txn->>'business_ratio')::int, 100),
      coalesce(p_txn->>'description', ''), coalesce(p_txn->>'memo', ''),
      nullif(p_txn->>'receipt_id', '')::uuid, coalesce(p_txn->>'status', 'confirmed'),
      (p_txn->>'withholding_tax')::bigint, nullif(p_txn->>'asset_treatment', ''), coalesce(p_txn->>'asset_name', ''))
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
      status = coalesce(p_txn->>'status', 'confirmed'),
      withholding_tax = (p_txn->>'withholding_tax')::bigint,
      asset_treatment = nullif(p_txn->>'asset_treatment', ''),
      asset_name = coalesce(p_txn->>'asset_name', '')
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
