-- MIDWEST >> the braid is signed with DYFRENT's key, plus the last of the security check's findings.
--
-- Until now the seals were plain SHA-256: they show a change, but whoever owns the whole database could change a record
-- and work out every seal again. Now, every 13 minutes, the five strand heads become one hash and DYFRENT signs it
-- (supabase/functions/mw-witness). The key exists only on DYFRENT's servers, never here. Each signed line is then sealed
-- onto the strands like any other event, so every later seal is built on DYFRENT's signature and every later signature
-- covers the ones before it.
--   What it adds: nobody can rebuild the past. A rebuilt chain needs new signatures, and those carry DYFRENT's clock at the
--   moment they are made, not the old dates.
--   What stays: SHA-256 is still the hash (DYFRENT's own hash is built on it too). Every old seal keeps its place and still
--   checks. This is not encryption, and it cannot stop someone who owns the database from wiping it; it shows it.
-- If DYFRENT does not answer, work goes on, sealing goes on, and the next signature covers everything since.
-- Rollback: docs/builds/rollback/20261223210000_braid_dyfrent_key_rollback.sql
begin;
set local lock_timeout = '5s';

create table mw_braid.signed (
  id bigint primary key, ev bigint not null, seqs bigint[] not null check (cardinality(seqs) = 5), heads text[] not null check (cardinality(heads) = 5),
  prev text not null, line text not null, at timestamptz not null, kept_at timestamptz not null default clock_timestamp()
);
create trigger append_only before update or delete on mw_braid.signed for each row execute function mw_braid.append_only();
create trigger append_only_t before truncate on mw_braid.signed for each statement execute function mw_braid.append_only();
-- one row: what is waiting for a signature, and how the last look at the old lines went
create table mw_braid.signing (
  one boolean primary key default true check (one), asked_at timestamptz, id bigint, ev bigint, seqs bigint[], heads text[], prev text, of text,
  looked_at timestamptz, bad bigint[] not null default '{}', sweep bigint not null default 0
);
insert into mw_braid.signing default values;
alter table mw_braid.signed enable row level security;
alter table mw_braid.signing enable row level security;

-- the one hash DYFRENT signs: which signature this is, the line before it, and the five heads in their places
create function mw_braid.sign_of(p_id bigint, p_prev text, p_ev bigint, p_seqs bigint[], p_heads text[]) returns text language sql immutable set search_path = 'pg_catalog' as $$
  select encode(sha256(convert_to(concat_ws(':', 'midwest-braid-head-v1', p_id::text, p_prev, p_ev::text, array_to_string(p_seqs, ','), array_to_string(p_heads, ',')), 'UTF8')), 'hex')
$$;
-- DYFRENT's labeled hash of that (api/_labeled_hash.js: tag, 0, kind text, no name, the hash, the time)
create function mw_braid.dyf_hash(p_of text, p_t text) returns text language sql immutable set search_path = 'pg_catalog' as $$
  select encode(sha256(convert_to('DYFRENT-LABELED-HASH-v1', 'UTF8') || '\x0003000020'::bytea || decode(p_of, 'hex') || '\x0018'::bytea || convert_to(p_t, 'UTF8')), 'hex')
$$;

-- what the signing service asks: is it time, and what should be signed. At most once every ten minutes, whoever calls.
-- (Calls from outside refuse an update with no "where", so every update here has one.)
create function public.mw_braid_sign_next() returns jsonb language plpgsql security definer set search_path = 'pg_catalog' as $$
declare s mw_braid.signing; q bigint[]; h text[]; n bigint; p text; e bigint; sw bigint; again jsonb;
begin
  select * into s from mw_braid.signing for update skip locked;
  if not found or s.asked_at > clock_timestamp() - interval '10 minutes' then return null; end if;
  select array_agg(x.seq order by strand), array_agg(x.head order by strand) into q, h from (select * from mw_braid.tips order by strand for update) x;
  e := (q[1] + q[2] + q[3] + q[4] + q[5]) / 2;
  select l.id, encode(sha256(convert_to(l.line, 'UTF8')), 'hex') into n, p from mw_braid.signed l order by l.id desc limit 1;
  n := coalesce(n, 0) + 1; p := coalesce(p, repeat('0', 64));
  -- old lines to look at again: the last 200, and 300 more in turn
  sw := case when s.sweep >= n then 0 else s.sweep end;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'of', mw_braid.sign_of(l.id, l.prev, l.ev, l.seqs, l.heads), 'line', l.line) order by l.id), '[]') into again
    from mw_braid.signed l where l.id >= n - 200 or (l.id > sw and l.id <= sw + 300);
  update mw_braid.signing set asked_at = clock_timestamp(), id = n, ev = e, seqs = q, heads = h, prev = p, of = mw_braid.sign_of(n, p, e, q, h), sweep = sw + 300 where one returning * into s;
  return jsonb_build_object('id', n, 'of', s.of, 'again', again);
end $$;

-- what the signing service brings back: the line (its signature already checked there), and which old lines no longer check
create function public.mw_braid_sign_keep(p_id bigint, p_line text, p_checked integer, p_bad bigint[]) returns boolean language plpgsql security definer set search_path = 'pg_catalog' as $$
declare s mw_braid.signing; m text[];
begin
  select * into s from mw_braid.signing for update;
  if s.id is distinct from p_id then return false; end if;
  -- a line that failed stays named until that very line checks again
  update mw_braid.signing set looked_at = clock_timestamp(), id = null,
    bad = coalesce(p_bad, '{}') || array(select b from unnest(s.bad) b where not (b >= p_id - 200 or (b > s.sweep - 300 and b <= s.sweep))) where one;
  if p_line is null then return false; end if;
  m := regexp_match(p_line, '^dyf1::([0-9a-f]{64})\?t=(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)&in=text&of=([0-9a-f]{64})&presence=no&sig=[A-Za-z0-9_-]{86}$');
  if m is null or m[3] <> s.of or m[1] <> mw_braid.dyf_hash(m[3], m[2]) then raise exception 'that line is not about these seals'; end if;
  insert into mw_braid.signed (id, ev, seqs, heads, prev, line, at) values (s.id, s.ev, s.seqs, s.heads, s.prev, p_line, m[2]::timestamptz);
  insert into mw_braid.pending (tbl, rk, op, digest) values ('(dyfrent key)', s.id::text, 'I', encode(sha256(convert_to(p_line, 'UTF8')), 'hex'));
  return true;
end $$;

-- do the signed lines still stand on these very seals
create function mw_braid.verify_signed() returns jsonb language sql stable set search_path = 'pg_catalog' set "TimeZone" = 'UTC' as $$
  with l as (select s.*, encode(sha256(convert_to(line, 'UTF8')), 'hex') sum, regexp_match(line, '^dyf1::([0-9a-f]{64})\?t=([^&]+)&in=text&of=([0-9a-f]{64})&') m,
      row_number() over (order by id) rn, lag(encode(sha256(convert_to(line, 'UTF8')), 'hex'), 1, repeat('0', 64)) over (order by id) before, lag(at) over (order by id) before_at from mw_braid.signed s),
  h as (select l.id, bool_and(coalesce(x.head, repeat('0', 64)) = l.heads[g.n + 1]) ok from l cross join generate_series(0, 4) g(n)
      left join mw_braid.seals x on x.strand = g.n and x.seq = l.seqs[g.n + 1] group by l.id),
  c as (select l.id, coalesce(l.id = l.rn and l.prev = l.before and (l.before_at is null or l.at > l.before_at) and l.m[2]::timestamptz = l.at and l.m[3] = mw_braid.sign_of(l.id, l.prev, l.ev, l.seqs, l.heads)
      and l.m[1] = mw_braid.dyf_hash(l.m[3], l.m[2]) and h.ok
      and (exists (select 1 from mw_braid.seals x where x.tbl = '(dyfrent key)' and x.rk = l.id::text and x.copy = 0 and x.digest = l.sum)
        or exists (select 1 from mw_braid.pending p where p.tbl = '(dyfrent key)' and p.rk = l.id::text and p.digest = l.sum)), false) ok from l join h using (id)),
  gone as (select x.rk::bigint id from mw_braid.seals x where x.tbl = '(dyfrent key)' and x.copy = 0 and not exists (select 1 from mw_braid.signed s where s.id::text = x.rk)),
  bad as (select id from c where not ok union select id from gone union select unnest(bad) from mw_braid.signing)
  select jsonb_build_object('ok', not exists (select 1 from bad), 'lines', (select count(*) from l), 'at', (select max(at) from l), 'events', (select max(ev) from l),
    'bad', coalesce((select jsonb_agg(id order by id) from (select id from bad order by id limit 5) z), '[]'))
$$;

-- the regular check now covers the signatures too
create or replace function mw_braid.check_now() returns boolean language plpgsql security definer set search_path = 'pg_catalog' as $$
declare v jsonb; s jsonb; t record;
begin
  for t in select c.relname::text n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not mw_braid.left_out(c.relname::text)
             and not exists (select 1 from mw_braid.reg r where r.tbl = c.relname) loop
    begin perform set_config('lock_timeout', '2s', true); perform mw_braid.enrol(t.n);
    exception when others then raise warning 'mw_braid: % is not sealed yet: %', t.n, sqlerrm; end;
  end loop;
  v := mw_braid.verify();
  for t in select key n, value x from jsonb_each(v -> 'tables') where value ? 'columns_changed' and (value ->> 'bad_n')::int = 0 and not value ? 'triggers_off' loop
    begin perform set_config('lock_timeout', '2s', true); perform mw_braid.enrol(t.n);
    exception when others then raise warning 'mw_braid: % keeps its old columns: %', t.n, sqlerrm; end;
  end loop;
  s := mw_braid.verify_signed();
  v := v || jsonb_build_object('signed', s, 'ok', (v ->> 'ok')::boolean and (s ->> 'ok')::boolean);
  insert into mw_braid.checks (ok, events, root, report) values ((v ->> 'ok')::boolean, (v ->> 'events')::bigint, v ->> 'root', v);
  return (v ->> 'ok')::boolean;
end $$;

create or replace function public.mw_braid_status() returns jsonb language sql stable security definer set search_path = 'pg_catalog' as $$
  select case when mw_private.member() is distinct from 'admin' then null else (
    select jsonb_build_object('ok', c.ok, 'at', c.at, 'events', c.events, 'root', left(c.root, 12), 'waiting', (select count(*) from mw_braid.pending),
      'strands', (select jsonb_agg(jsonb_build_object('seals', x -> 'seals', 'whole', x -> 'whole') order by (x ->> 'strand')::int) from jsonb_array_elements(c.report -> 'strands') x),
      'tables', (select count(*) from jsonb_object_keys(c.report -> 'tables')), 'records', (select sum((value ->> 'live')::bigint) from jsonb_each(c.report -> 'tables')),
      'trouble', (select coalesce(jsonb_agg(key order by key), '[]') from jsonb_each(c.report -> 'tables') where coalesce((value ->> 'bad_n')::int, 1) > 0 or value ? 'triggers_off'),
      'signed', (select jsonb_build_object('at', max(s.at), 'lines', count(*), 'ok', coalesce((c.report -> 'signed' ->> 'ok')::boolean, true)) from mw_braid.signed s),
      'keys', (select count(distinct user_id) from mw_braid.key_layers l where layer = 1 and exists (select 1 from public.users u where u.id = l.user_id)) - jsonb_array_length(c.report -> 'keys_not_remembered'), 'people', (select count(*) from public.users))
      from mw_braid.checks c order by c.id desc limit 1) end
$$;

revoke all on function mw_braid.sign_of(bigint, text, bigint, bigint[], text[]), mw_braid.dyf_hash(text, text), mw_braid.verify_signed() from public, anon, authenticated, service_role;
revoke all on function public.mw_braid_sign_next(), public.mw_braid_sign_keep(bigint, text, integer, bigint[]) from public, anon, authenticated;
grant execute on function public.mw_braid_sign_next(), public.mw_braid_sign_keep(bigint, text, integer, bigint[]) to service_role;

-- == the security check's findings ==
-- Functions that only ever run as triggers cannot be called by hand any more (a trigger does not need the grant).
revoke execute on function public.bank_txn_tombstone_on_delete(), public.bank_txn_tombstone_on_insert(), public.enforce_period_lock(), public.guard_document_status_registry(),
  public.jobs_track_closed_date(), public.mw_accounts_guard(), public.mw_accounts_touch(), public.mw_ledger_audit_row(), public.update_updated_at() from public, anon, authenticated;
-- Functions that looked names up in whatever schema the caller had first now say where to look.
alter function public.mw_js_parsefloat(text) set search_path = public, pg_temp;
alter function public.mw_amt2(text) set search_path = public, pg_temp;
alter function public.mw_manualtxn_fingerprint(text) set search_path = public, pg_temp;
alter function public.mw_manualtxn_acct_key(text) set search_path = public, pg_temp;
alter function mw_braid.append_only() set search_path = pg_catalog;
alter function mw_braid.fib(integer) set search_path = pg_catalog;
alter function mw_braid.key_print(jsonb) set search_path = pg_catalog;
alter function mw_braid.left_out(text) set search_path = pg_catalog;
alter function mw_braid.sha(text) set search_path = pg_catalog;
alter function mw_braid.link(text, smallint, bigint, text) set search_path = pg_catalog;
alter function mw_braid.leaf(bigint, text, text, text, text, timestamptz) set search_path = pg_catalog;

-- == the clock == two minutes after each check. The call carries no key and no data.
create extension if not exists pg_net;
revoke all on schema net from public, anon, authenticated;
select cron.schedule('mw-braid-sign', '2,15,28,41,54 * * * *', $c$select net.http_post(url := 'https://kogjthgceejpzxnekprr.supabase.co/functions/v1/mw-witness', body := '{}'::jsonb, timeout_milliseconds := 45000)$c$);

do $$ begin if not mw_braid.check_now() then raise exception 'the braid is not whole: %', (select report from mw_braid.checks order by id desc limit 1); end if; end $$;
commit;
