-- Run on a throwaway database that has the braid and 20261223210000_braid_dyfrent_key.sql. Never on production.
\set ON_ERROR_STOP on
set client_min_messages = notice;
create or replace function pg_temp.want(what text, ok boolean) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAIL: %', what; end if; raise notice 'ok   %', what; end $$;
create or replace function pg_temp.good() returns boolean language sql as $$ select (mw_braid.verify_signed() ->> 'ok')::boolean and (mw_braid.verify() ->> 'ok')::boolean $$;
-- a line as DYFRENT writes it (the signature itself is the service's to check, braid-sign-test.mjs)
create or replace function pg_temp.line(p_of text, p_t text) returns text language sql as $$ select 'dyf1::' || mw_braid.dyf_hash(p_of, p_t) || '?t=' || p_t || '&in=text&of=' || p_of || '&presence=no&sig=' || repeat('A', 86) $$;
create or replace function pg_temp.turn(p_t text, p_bad bigint[] default '{}') returns boolean language plpgsql as $$
declare j jsonb; begin perform mw_braid.weave(); update mw_braid.signing set asked_at = null; j := public.mw_braid_sign_next(); return public.mw_braid_sign_keep((j ->> 'id')::bigint, pg_temp.line(j ->> 'of', p_t), 0, p_bad); end $$;

select pg_temp.want('the labeled hash is DYFRENT''s, on a real line', mw_braid.dyf_hash('ba9c736f19e7f60b7f6764adb0b7908c0a2b394e09b6c09863528c7f2bc86095', '2026-12-23T20:56:03.649Z') = 'c82baf3580e0af987f36d60c6ea1d9a618c87b8873456c1dd509f1dd57a9f219');
select pg_temp.want('whole before any signature', pg_temp.good());
select pg_temp.want('the first signature is kept', pg_temp.turn('2026-12-23T21:00:00.000Z'));
select pg_temp.want('whole with the line waiting', pg_temp.good());
insert into jobs (id) values ('sg1');
select pg_temp.want('the second signature is kept', pg_temp.turn('2026-12-23T21:13:00.000Z'));
select mw_braid.weave(); select pg_temp.want('whole once the lines are woven in', pg_temp.good());
select pg_temp.want('each line is on the strands', count(*) = 4) from mw_braid.seals where tbl = '(dyfrent key)';
select pg_temp.want('the second covers the first', (select ev from mw_braid.signed where id = 2) > (select ev from mw_braid.signed where id = 1) and (select prev from mw_braid.signed where id = 2) <> repeat('0', 64));
select pg_temp.want('nobody can hurry it', (public.mw_braid_sign_next() is null));
update mw_braid.signing set asked_at = null; select pg_temp.want('no answer from DYFRENT keeps nothing and breaks nothing', not public.mw_braid_sign_keep((public.mw_braid_sign_next() ->> 'id')::bigint, null, 0, '{}') and pg_temp.good());
do $$ declare j jsonb; begin update mw_braid.signing set asked_at = null; j := public.mw_braid_sign_next();
  perform public.mw_braid_sign_keep((j ->> 'id')::bigint, pg_temp.line(repeat('a', 64), '2026-12-23T21:26:00.000Z'), 0, '{}'); raise exception 'FAIL: a line about something else was kept';
exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   a line about something else is refused'; end $$;
select pg_temp.want('a late answer to an old question is refused', not public.mw_braid_sign_keep(1, 'x', 0, '{}'));

-- the owner rebuilds a whole strand so the plain check is happy: the signature is not
create or replace function pg_temp.rebuild(p_ev bigint) returns void language plpgsql as $$
declare r record; prev text; lf text; begin
  update mw_braid.seals set digest = repeat('0', 64) where ev = p_ev;
  update mw_braid.seals set leaf = mw_braid.leaf(ev, tbl, rk, op, digest, at) where ev = p_ev;
  for i in 0 .. 4 loop prev := repeat('0', 64);
    for r in select * from mw_braid.seals where strand = i order by seq loop prev := mw_braid.link(prev, r.strand, r.seq, r.leaf); update mw_braid.seals set head = prev where strand = i and seq = r.seq; end loop;
    update mw_braid.tips set head = prev where strand = i; end loop; end $$;
begin; set local session_replication_role = replica; insert into jobs (id) values ('sg2'); delete from jobs where id = 'sg2';
select pg_temp.rebuild(1);
select pg_temp.want('a rebuilt history passes the plain chain check', (select bool_and((x ->> 'whole')::boolean) from jsonb_array_elements(mw_braid.verify() -> 'strands') x));
select pg_temp.want('and is caught by the signature', not (mw_braid.verify_signed() ->> 'ok')::boolean);
select pg_temp.want('the regular check says so', not mw_braid.check_now()); rollback;

begin; set local session_replication_role = replica; update mw_braid.signed set line = replace(line, '21:00:00', '20:00:00') where id = 1; select pg_temp.want('a redated line shows', not pg_temp.good()); rollback;
begin; set local session_replication_role = replica; delete from mw_braid.signed where id = 2; select pg_temp.want('a removed last line shows', not pg_temp.good()); rollback;
begin; set local session_replication_role = replica; delete from mw_braid.signed where id = 1; select pg_temp.want('a removed first line shows', not pg_temp.good()); rollback;
begin; set local session_replication_role = replica; update mw_braid.signed set line = left(line, -86) || repeat('B', 86) where id = 1; select pg_temp.want('a swapped signature shows', not pg_temp.good()); rollback;
begin; select pg_temp.turn('2026-12-23T21:39:00.000Z', array[1]); select pg_temp.want('a line the service could not check shows', not pg_temp.good());
select pg_temp.turn('2026-12-23T21:52:00.000Z'); select pg_temp.want('and clears once it checks again', pg_temp.good()); rollback;
do $$ begin delete from mw_braid.signed; raise exception 'FAIL: signed lines can be removed'; exception when insufficient_privilege then raise notice 'ok   signed lines cannot be removed'; end $$;

select pg_temp.want('the regular check passes', mw_braid.check_now());
select pg_temp.want('only the server can sign', not bool_or(has_function_privilege(r, f::regprocedure, 'execute'))) from unnest(array['anon', 'authenticated']) r, unnest(array['public.mw_braid_sign_next()', 'public.mw_braid_sign_keep(bigint, text, integer, bigint[])']) f;
select pg_temp.want('the server can', bool_and(has_function_privilege('service_role', f::regprocedure, 'execute'))) from unnest(array['public.mw_braid_sign_next()', 'public.mw_braid_sign_keep(bigint, text, integer, bigint[])']) f;
select pg_temp.want('nobody outside can run the rest', not bool_or(has_function_privilege(r, p.oid, 'execute'))) from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r where pronamespace = 'mw_braid'::regnamespace;
