-- トリガー用の関数は API から直接呼べないようにする（トリガーとしては今まで通り動く）
revoke execute on function public.write_audit_log() from public, anon, authenticated;
revoke execute on function public.journal_lines_audit() from public, anon, authenticated;
revoke execute on function public.mark_sheet_dirty() from public, anon, authenticated;
revoke execute on function public.guard_own_refs() from public, anon, authenticated;
revoke execute on function public.guard_entry_owner() from public, anon, authenticated;
revoke execute on function public.guard_extraction_owner() from public, anon, authenticated;

alter function public.touch_updated_at() set search_path = public;
alter function public.forbid_delete() set search_path = public;
alter function public.receipts_immutable() set search_path = public;
alter function public.transactions_bump_version() set search_path = public;
