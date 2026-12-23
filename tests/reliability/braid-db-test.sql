-- Run on a throwaway database that has the braid migration. Never on production. Stops at the first failure.
\set ON_ERROR_STOP on
set client_min_messages = notice;
create or replace function pg_temp.want(what text, ok boolean) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAIL: %', what; end if; raise notice 'ok   %', what; end $$;
grant execute on function pg_temp.want(text, boolean) to public;
create or replace function pg_temp.bad(t text) returns text language sql as $$ select mw_braid.verify() -> 'tables' -> t -> 'bad' -> 0 ->> 'what' $$;
create or replace function pg_temp.ok() returns boolean language sql as $$ select (mw_braid.verify() ->> 'ok')::boolean $$;

select pg_temp.want('golden step is 1 - 1/phi', abs(7046029254386353131.000000000000000000000000000000 / 18446744073709551616 - (1 - 2 / (1 + sqrt(5.000000000000000000000000000000)))) < 1e-18);
select pg_temp.want('the turn goes 1, 3, 0, 2, 4, 1', array_agg(mw_braid.strand(n) order by n) = array[1, 3, 0, 2, 4, 1]::smallint[]) from generate_series(1, 6) n;
select pg_temp.want('strands fill evenly over 10,000 events', max(c) - min(c) <= 4) from (select count(*) c from generate_series(1, 10000) n group by mw_braid.strand(n)) x;
select pg_temp.want('whole at the start', pg_temp.ok());

-- ordinary work stays whole, before and after weaving
insert into jobs (id) values ('t1'), ('t2'); delete from jobs where id = 't2';
select pg_temp.want('whole with notes waiting', pg_temp.ok());
select mw_braid.weave(); select pg_temp.want('whole once woven', pg_temp.ok());

-- tampering behind the triggers' back
begin; set local session_replication_role = replica; delete from jobs where id = 't1'; select pg_temp.want('a removed record shows', pg_temp.bad('jobs') = 'gone'); rollback;
begin; set local session_replication_role = replica; insert into jobs (id) values ('t9'); select pg_temp.want('a slipped-in record shows', pg_temp.bad('jobs') = 'unsealed'); rollback;
begin; set local session_replication_role = replica; update users set role = 'admin' where role is distinct from 'admin'; select pg_temp.want('a quiet promotion to admin shows', pg_temp.bad('users') = 'changed'); rollback;
begin; alter table jobs disable trigger zz_braid; select pg_temp.want('a switched-off trigger shows', not pg_temp.ok()); rollback;
begin; set local session_replication_role = replica; update mw_braid.seals set digest = repeat('0', 64) where strand = 2 and seq = 1; select pg_temp.want('a rewritten seal shows', not pg_temp.ok()); rollback;
begin; set local session_replication_role = replica; update mw_braid.seals set digest = repeat('0', 64), leaf = mw_braid.leaf(ev, tbl, rk, op, repeat('0', 64), at) where ev = 1; select pg_temp.want('a rewritten seal with a matching leaf shows', not (select bool_and((x ->> 'whole')::boolean) from jsonb_array_elements(mw_braid.verify() -> 'strands') x)); rollback;
begin; set local session_replication_role = replica; delete from mw_braid.seals where (strand, seq) in (select strand, max(seq) from mw_braid.seals group by strand); select pg_temp.want('a cut-off chain shows', not pg_temp.ok()); rollback;
do $$ begin update mw_braid.seals set digest = null where seq = 1; raise exception 'FAIL: seals can be edited'; exception when insufficient_privilege then raise notice 'ok   seals cannot be edited'; end $$;

-- a new table joins, a table with a new column is sealed again
create table public.brand_new (id text primary key, v text); insert into brand_new values ('a', 'b');
select pg_temp.want('check passes with a new table', mw_braid.check_now());
select pg_temp.want('the new table is sealed', exists (select 1 from mw_braid.reg where tbl = 'brand_new'));
alter table brand_new add w text default 'x'; select mw_braid.check_now(); select pg_temp.want('a new column is covered', (select 'w' = any(cols) from mw_braid.reg where tbl = 'brand_new') and pg_temp.ok());
truncate brand_new; select mw_braid.weave(); select pg_temp.want('whole after a truncate', pg_temp.ok());
drop table brand_new; select pg_temp.want('a dropped table shows', not pg_temp.ok());
delete from mw_braid.reg where tbl = 'brand_new'; select pg_temp.want('whole once it is retired on purpose', pg_temp.ok());

-- the key memory
create temp table before_ as select * from users where id = (select min(id) from users);
insert into mw_passkeys (id, user_id, public_key, alg, label) select 'pk-test-0123456789', id, repeat('QUJD', 30), -7, 'Mac' from before_;
create temp table k0 as select mw_braid.key_now((select id from before_)) k;
delete from mw_passkeys where id = 'pk-test-0123456789'; update users set role = 'lost' where id = (select id from before_);
select pg_temp.want('three older copies are held', count(*) >= 3) from mw_braid.key_layers where user_id = (select id from before_);
select pg_temp.want('layer 3 is the whole key from before', kind = 'full' and payload::jsonb = (select k from k0)) from mw_braid.key_layers where user_id = (select id from before_) and layer = 3;
select mw_braid.key_restore((select id from before_), 3);
select pg_temp.want('the lost key is back exactly', mw_braid.key_now((select id from before_)) = (select k from k0));
delete from mw_passkeys where user_id = (select id from before_);
delete from users where id = (select id from before_);
select mw_braid.key_restore((select id from before_), (select min(layer) from mw_braid.key_layers where user_id = (select id from before_) and payload::jsonb -> 'passkeys' <> '[]' and kind = 'full'));
select pg_temp.want('a deleted person comes back with their passkey', exists (select 1 from users where id = (select id from before_)) and exists (select 1 from mw_passkeys where id = 'pk-test-0123456789'));
update mw_passkeys set label = repeat('L', 60), public_key = repeat('A', 2000) where user_id = (select id from before_);
insert into mw_passkeys (id, user_id, public_key, alg, label) select 'pk-big-000000000' || g, id, repeat('A', 2000), -7, 'Mac' from before_, generate_series(1, 6) g;
delete from mw_passkeys where id like 'pk-big-%';
select pg_temp.want('a big key is still whole after it shrinks', kind = 'full' and jsonb_array_length(payload::jsonb -> 'passkeys') = 7) from mw_braid.key_layers where user_id = (select id from before_) and layer = 2;
do $$ declare u text := (select id from before_); begin for i in 1 .. 60 loop update users set role = 'r' || i where id = u; perform mw_braid.key_remember(u); end loop; end $$;
select pg_temp.want('60 changes stay under 3.36', sum(byte_size) < 3.36 * max(byte_size) filter (where layer = 1) and count(*) > 10) from mw_braid.key_layers where user_id = (select id from before_);
select pg_temp.want('the copy before the newest is always whole', bool_and(kind = 'full')) from mw_braid.key_layers where layer = 2;
do $$ begin
  insert into mw_braid.key_layers (user_id, layer, kind, at, print, payload, payload_hash) select user_id, max(layer) + 1, 'full', now(), repeat('0', 64), repeat('x', 9000), mw_braid.sha(repeat('x', 9000)) from mw_braid.key_layers group by user_id limit 1;
  set constraints all immediate; raise exception 'FAIL: the bound let an oversized layer in';
exception when check_violation then raise notice 'ok   the bound refuses an oversized layer'; end $$;
select mw_braid.weave(); select pg_temp.want('whole after all of it', pg_temp.ok());

-- staff work through the app: signed in as a member, a write is sealed; a broken braid never stops the write
insert into mw_identities (auth_uid, kind, user_id) values ('00000000-0000-4000-8000-000000000077', 'user', (select id from before_));
update users set role = 'admin' where id = (select id from before_);
begin;
select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-8000-000000000077', 'role', 'authenticated', 'iat', extract(epoch from now())::bigint + 5)::text, true);
set local role authenticated;
insert into jobs (id) values ('staff1');
select pg_temp.want('an admin sees the status', public.mw_braid_status() ? 'ok');
reset role;
select pg_temp.want('a staff write is noted', exists (select 1 from mw_braid.pending where tbl = 'jobs' and rk = 'staff1')) ;
commit;
begin; alter table mw_braid.pending rename to pending_away; insert into jobs (id) values ('staff2'); alter table mw_braid.pending_away rename to pending;
select pg_temp.want('a broken braid does not stop work, and shows', exists (select 1 from jobs where id = 'staff2') and pg_temp.bad('jobs') = 'unsealed'); rollback;
begin; set local session_replication_role = replica; delete from mw_braid.key_layers where user_id = (select id from before_); select pg_temp.want('a forgotten key shows', not pg_temp.ok()); rollback;

-- nobody from outside reaches it
select pg_temp.want('no app role can use the schema', not bool_or(has_schema_privilege(r, 'mw_braid', 'usage'))) from unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.want('no app role can run its functions', not bool_or(has_function_privilege(r, p.oid, 'execute'))) from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r where pronamespace = 'mw_braid'::regnamespace;
select pg_temp.want('strangers cannot ask for the status', not has_function_privilege('anon', 'public.mw_braid_status()', 'execute'));
