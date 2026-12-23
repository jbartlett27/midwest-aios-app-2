-- Undo of supabase/migrations/20261223020000_sign_in_service.sql. Undo the lock (step 2) FIRST, or nobody can read anything.
-- Passkeys are lost with their table: people add them again.
begin;
alter role authenticator reset pgrst.db_pre_request;
notify pgrst, 'reload config';
drop function if exists public.mw_pre_request(), public.mw_me(), public.mw_gate_hit(text, integer, integer), public.mw_session_user(text),
  public.mw_session_open(text), public.mw_session_close(text), public.mw_auth_uid(text);
drop table if exists public.mw_passkey_challenges, public.mw_passkeys, public.mw_gate, public.mw_clerk_links, public.mw_identities;
drop function if exists mw_private.member();
commit;
