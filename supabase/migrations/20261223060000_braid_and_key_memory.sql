-- MIDWEST >> the braid (every record sealed on five strands) and the key memory (nobody loses their way in).
-- Ported from DYFRENT (issue4179_db_braid.sql, issue4490 compaction bound) and cut down to Midwest's size.
--
-- THE BRAID. Every insert, change and delete on a sealed table leaves a SHA-256 seal. Event n lands on strand
-- floor(5 * frac(n * (1 - 1/phi))), phi the golden ratio, and again on the next strand clockwise. Each strand is a hash
-- chain: head = sha256(previous head : strand : position : leaf). The turn never repeats, so the strands fill evenly.
-- mw_braid.verify() replays all five chains and compares every live record with its last seal. A record changed behind
-- the app's back, a missing record, an unsealed one, a broken chain and a switched-off trigger all show.
--   What it is: tamper evidence. What it is not: encryption, or protection from someone who owns the whole database and
--   recomputes every chain.
-- THE KEY MEMORY. A person's key is their login row, their passkeys (public keys only; a face or fingerprint never
-- leaves the device) and their linked Google/Apple sign-in. Each change stores a new copy on top of that person's stack.
-- Layer n may hold at most newest / F(n) bytes (F = Fibonacci, F(1) = F(2) = 1). The sum of 1/F(n) is 3.35988..., so a
-- stack is always under 3.36 times its newest copy, enforced at commit. The newest copy is padded and never shrinks, so
-- the copy before it always fits whole: the last state can always be put back with mw_braid.key_restore().
-- Everything is in the schema mw_braid: no API, no app role and no server key can read or write it.
-- Rollback: docs/builds/rollback/20261223060000_braid_and_key_memory_rollback.sql
begin;
set local lock_timeout = '5s';
create extension if not exists pg_cron;
create schema mw_braid;
revoke all on schema mw_braid from public, anon, authenticated, service_role;
alter default privileges in schema mw_braid revoke all on tables from public, anon, authenticated, service_role;

create table mw_braid.reg (
  tbl text primary key, keycol text not null, cols text[] not null, enrolled_at timestamptz not null default now()
);
create sequence mw_braid.ps;
create table mw_braid.pending (
  tbl text not null, rk text not null, op char(1) not null check (op in ('B', 'I', 'U', 'D', 'T', 'R')),
  digest text, ps bigint not null default nextval('mw_braid.ps'), at timestamptz not null default clock_timestamp(),
  primary key (tbl, rk)
);
create table mw_braid.seals (
  strand smallint not null check (strand between 0 and 4), seq bigint not null check (seq >= 1), ev bigint not null,
  copy smallint not null check (copy in (0, 1)), tbl text not null, rk text not null, op char(1) not null, digest text,
  at timestamptz not null, leaf text not null, head text not null, primary key (strand, seq)
);
create index seals_row on mw_braid.seals (tbl, rk, ev desc) where copy = 0;
create index seals_ev on mw_braid.seals (ev);
create table mw_braid.tips (strand smallint primary key check (strand between 0 and 4), seq bigint not null default 0, head text not null default repeat('0', 64));
insert into mw_braid.tips (strand) select generate_series(0, 4);
create table mw_braid.checks (
  id bigint generated always as identity primary key, at timestamptz not null default now(), ok boolean not null, events bigint not null, root text not null, report jsonb not null
);

-- == the turn ==  1 - 1/phi in 64 bit fixed point: 2^64 - floor(2^64 / phi) = 7046029254386353131
create function mw_braid.strand(n bigint) returns smallint language sql immutable parallel safe set search_path = '' as $$
  select pg_catalog.div(pg_catalog.mod(n::numeric * 7046029254386353131, 18446744073709551616) * 5, 18446744073709551616)::smallint
$$;
create function mw_braid.sha(t text) returns text language sql immutable parallel safe as $$
  select encode(sha256(convert_to(t, 'UTF8')), 'hex')
$$;
create function mw_braid.digest(r jsonb, p_cols text[]) returns text language plpgsql immutable parallel safe set search_path = 'pg_catalog' as $$
begin
  return encode(sha256(convert_to((select jsonb_object_agg(c, r -> c) from unnest(p_cols) c)::text, 'UTF8')), 'hex');
end $$;
create function mw_braid.leaf(p_ev bigint, p_tbl text, p_rk text, p_op text, p_digest text, p_at timestamptz) returns text
language sql immutable as $$
  select mw_braid.sha(concat_ws(chr(31), 'midwest-braid-v1', p_ev::text, p_tbl, p_rk, p_op, coalesce(p_digest, '-'), floor(extract(epoch from p_at) * 1000000)::bigint::text))
$$;
create function mw_braid.link(p_prev text, p_strand smallint, p_seq bigint, p_leaf text) returns text language sql immutable as $$
  select mw_braid.sha(p_prev || ':' || p_strand || ':' || p_seq || ':' || p_leaf)
$$;
-- the columns a seal covers: all but the ones that only say "someone was here"
create function mw_braid.columns_of(p_rel regclass) returns text[] language sql stable set search_path = 'pg_catalog' as $$
  select array_agg(attname::text order by attname::text collate "C") from pg_attribute
   where attrelid = p_rel and attnum > 0 and not attisdropped and attname not in ('updated_at', 'last_used_at', 'sign_count')
$$;

-- == a write leaves a note ==  (one per record until it is woven; it waits on nothing the write did not already hold)
create function mw_braid.note() returns trigger language plpgsql security definer
set search_path = 'pg_catalog' set "TimeZone" = 'UTC' set "IntervalStyle" = 'postgres' set extra_float_digits = '1' set bytea_output = 'hex' as $$
declare k text := tg_argv[0]; c text[]; o jsonb; w jsonb; d text;
begin
  if tg_op = 'TRUNCATE' then
    delete from mw_braid.pending where tbl = tg_table_name;
    insert into mw_braid.pending (tbl, rk, op) values (tg_table_name, '*', 'T');
    return null;
  end if;
  c := tg_argv[1]::text[];
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then w := to_jsonb(new); d := mw_braid.digest(w, c); end if;
  if tg_op = 'UPDATE' and o ->> k = w ->> k and d = mw_braid.digest(o, c) then return null; end if;
  if o is not null and (w is null or o ->> k <> w ->> k) then
    insert into mw_braid.pending (tbl, rk, op) values (tg_table_name, o ->> k, 'D')
      on conflict (tbl, rk) do update set op = 'D', digest = null, ps = excluded.ps, at = excluded.at;
  end if;
  if w is not null then
    insert into mw_braid.pending (tbl, rk, op, digest) values (tg_table_name, w ->> k, case tg_op when 'INSERT' then 'I' else 'U' end, d)
      on conflict (tbl, rk) do update set op = excluded.op, digest = excluded.digest, ps = excluded.ps, at = excluded.at;
  end if;
  return null;
exception when others then                                  -- never stop someone's work: the check reports the record as unsealed
  raise warning 'mw_braid: no seal note for %: %', tg_table_name, sqlerrm;
  return null;
end $$;

create function mw_braid.append_only() returns trigger language plpgsql as $$
begin raise exception 'mw_braid.% is append-only', tg_table_name using errcode = '42501'; end $$;
create trigger append_only before update or delete on mw_braid.seals for each row execute function mw_braid.append_only();
create trigger append_only_t before truncate on mw_braid.seals for each statement execute function mw_braid.append_only();
create trigger append_only before update or delete on mw_braid.checks for each row execute function mw_braid.append_only();

-- == put a table on the braid ==  its triggers and a first seal of every record, under one lock. Again = start that table over.
create function mw_braid.enrol(p_tbl text) returns bigint language plpgsql security definer
set search_path = 'pg_catalog' set "TimeZone" = 'UTC' set "IntervalStyle" = 'postgres' set extra_float_digits = '1' set bytea_output = 'hex' as $$
declare rel regclass := format('public.%I', p_tbl)::regclass; k text; c text[] := mw_braid.columns_of(rel); n bigint;
begin
  select a.attname into strict k from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
   where i.indrelid = rel and i.indisprimary and i.indnkeyatts = 1;
  execute format('lock table %s in share row exclusive mode', rel);
  set local client_min_messages = warning;
  execute format('drop trigger if exists zz_braid on %s; drop trigger if exists zz_braid_t on %s', rel, rel);
  execute format('create trigger zz_braid after insert or update or delete on %s for each row execute function mw_braid.note(%L, %L)', rel, k, c::text);
  execute format('create trigger zz_braid_t after truncate on %s for each statement execute function mw_braid.note(%L)', rel, k);
  delete from mw_braid.pending where tbl = p_tbl;
  if exists (select 1 from mw_braid.seals where tbl = p_tbl) then insert into mw_braid.pending (tbl, rk, op) values (p_tbl, '*', 'R'); end if;
  execute format('insert into mw_braid.pending (tbl, rk, op, digest) select %L, j ->> %L, ''B'', mw_braid.digest(j, %L::text[]) from (select to_jsonb(t) j from %s t) x', p_tbl, k, c::text, rel);
  get diagnostics n = row_count;
  insert into mw_braid.reg (tbl, keycol, cols) values (p_tbl, k, c) on conflict (tbl) do update set keycol = k, cols = c, enrolled_at = now();
  return n;
end $$;
-- To drop or rename a table on purpose: delete its row from mw_braid.reg, or the check reports it missing for good.
-- short-lived counters and old July backups are left out; every other table is sealed, new ones included
create function mw_braid.left_out(p_tbl text) returns boolean language sql immutable as $$
  select p_tbl in ('mw_gate', 'mw_passkey_challenges', 'user_sessions', 'planner_spend') or p_tbl like 'sops\_txn\_backup\_%'
$$;

-- == the weaver ==  moves notes onto the strands, oldest first
create function mw_braid.weave(p_max integer default 4000) returns integer language plpgsql security definer set search_path = 'pg_catalog' as $$
declare p record; q bigint[]; h text[]; e bigint; s smallint; home smallint; lf text; n integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('mw_braid.weave')) then return -1; end if;
  select array_agg(x.seq order by strand), array_agg(x.head order by strand) into q, h from (select * from mw_braid.tips order by strand for update) x;
  e := (q[1] + q[2] + q[3] + q[4] + q[5]) / 2;                 -- each event is two seals, so the count is the clock: no gaps
  for p in with d as (delete from mw_braid.pending y using (select tbl, rk from mw_braid.pending order by ps limit p_max for update skip locked) z
                       where y.tbl = z.tbl and y.rk = z.rk returning y.*) select * from d order by ps loop
    e := e + 1; home := mw_braid.strand(e); lf := mw_braid.leaf(e, p.tbl, p.rk, p.op, p.digest, p.at);
    foreach s in array array[home, ((home + 1) % 5)::smallint] loop
      q[s + 1] := q[s + 1] + 1; h[s + 1] := mw_braid.link(h[s + 1], s, q[s + 1], lf);
      insert into mw_braid.seals values (s, q[s + 1], e, case when s = home then 0 else 1 end, p.tbl, p.rk, p.op, p.digest, p.at, lf, h[s + 1]);
    end loop;
    n := n + 1;
  end loop;
  if n > 0 then update mw_braid.tips t set seq = q[t.strand + 1], head = h[t.strand + 1]; end if;
  return n;
end $$;

-- == verify ==  the five chains in one statement, then each table against its seals in one statement
create function mw_braid.verify() returns jsonb language plpgsql stable security definer
set search_path = 'pg_catalog' set "TimeZone" = 'UTC' set "IntervalStyle" = 'postgres' set extra_float_digits = '1' set bytea_output = 'hex' as $$
declare ch jsonb; r record; v jsonb; rows_ jsonb := '{}'; ok boolean; bad boolean := false; off_ text[]; cut bigint; rel regclass; ks text[];
begin
  with c as (select s.*, lag(head, 1, repeat('0', 64)) over w prev, row_number() over w rn from mw_braid.seals s window w as (partition by strand order by seq)),
  b as (select strand, seq, head, (seq = rn and leaf = mw_braid.leaf(ev, tbl, rk, op, digest, at) and head = mw_braid.link(prev, strand, seq, leaf)
          and strand = (mw_braid.strand(ev) + copy) % 5) good from c),
  t as (select t.strand, t.seq, t.head, (select min(b.seq) from b where b.strand = t.strand and not b.good) broken_at,
          coalesce((select max(b.seq) from b where b.strand = t.strand), 0) = t.seq
          and coalesce((select b.head from b where b.strand = t.strand and b.seq = t.seq), repeat('0', 64)) = t.head tip_ok from mw_braid.tips t),
  e as (select count(*) n, coalesce(max(ev), 0) top, count(*) filter (where c <> 2 or l <> 1) odd from (select ev, count(*) c, count(distinct leaf) l from mw_braid.seals group by ev) x)
  select jsonb_build_object('strands', (select jsonb_agg(jsonb_build_object('strand', strand, 'seals', seq, 'whole', broken_at is null and tip_ok, 'broken_at', broken_at) order by strand) from t),
    'events', e.n, 'paired', e.odd = 0 and e.n = e.top, 'root', mw_braid.sha('midwest-braid-root-v1:' || (select string_agg(head, ':' order by strand) from t))) into ch from e;
  ok := (select bool_and((x ->> 'whole')::boolean) from jsonb_array_elements(ch -> 'strands') x) and (ch ->> 'paired')::boolean;
  for r in select * from mw_braid.reg order by tbl loop
    rel := to_regclass(format('public.%I', r.tbl));
    if rel is null then rows_ := rows_ || jsonb_build_object(r.tbl, jsonb_build_object('missing', true)); bad := true; continue; end if;
    select array_agg(w) into off_ from unnest(array['zz_braid', 'zz_braid_t']) w where not exists (select 1 from pg_trigger g where g.tgrelid = rel and g.tgname = w and g.tgenabled in ('O', 'A'));
    execute format($q$
      with cut as (select coalesce(max(ev), 0) ev from mw_braid.seals where tbl = %1$L and copy = 0 and rk = '*'),
      last as (select distinct on (s.rk) s.rk, s.op, s.digest from mw_braid.seals s, cut where s.tbl = %1$L and s.copy = 0 and s.ev > cut.ev order by s.rk, s.ev desc),
      p as (select rk, op, digest from mw_braid.pending where tbl = %1$L and rk <> '*'), pc as (select exists (select 1 from mw_braid.pending where tbl = %1$L and rk = '*') y),
      seal as (select coalesce(p.rk, l.rk) rk, coalesce(p.op, l.op) op, case when p.rk is not null then p.digest else l.digest end digest
                 from (select last.* from last, pc where not pc.y) l full join p on p.rk = l.rk),
      live as (select j ->> %2$L rk, mw_braid.digest(j, %3$L::text[]) d from (select to_jsonb(t) j from %4$s t) x),
      v as (select coalesce(l.rk, s.rk) rk, case when l.rk is null and s.op <> 'D' then 'gone' when l.rk is null then null
              when s.rk is null then 'unsealed' when s.op = 'D' or s.digest is distinct from l.d then 'changed' else 'whole' end r from live l full join seal s on s.rk = l.rk)
      select jsonb_build_object('live', count(*) filter (where r in ('whole', 'changed', 'unsealed')), 'whole', count(*) filter (where r = 'whole'),
        'bad', coalesce((select jsonb_agg(jsonb_build_object('id', rk, 'what', r)) from (select * from v where r in ('gone', 'changed', 'unsealed') order by r, rk limit 5) z), '[]'),
        'bad_n', count(*) filter (where r in ('gone', 'changed', 'unsealed'))) from v$q$, r.tbl, r.keycol, r.cols::text, rel) into v;
    if off_ is not null then v := v || jsonb_build_object('triggers_off', to_jsonb(off_)); end if;
    if mw_braid.columns_of(rel) <> r.cols then v := v || jsonb_build_object('columns_changed', true); end if;
    if off_ is not null or (v ->> 'bad_n')::int > 0 then bad := true; end if;
    rows_ := rows_ || jsonb_build_object(r.tbl, v);
  end loop;
  select array_agg(u.id order by u.id) into ks from public.users u left join mw_braid.key_layers l on l.user_id = u.id and l.layer = 1
   where l.print is distinct from mw_braid.key_print(mw_braid.key_now(u.id));
  return ch || jsonb_build_object('ok', ok and not bad and ks is null, 'tables', rows_, 'keys_not_remembered', to_jsonb(coalesce(ks, '{}')));
end $$;

-- == the regular check ==  new tables join, a table with new columns is sealed again only if its records are whole
create function mw_braid.check_now() returns boolean language plpgsql security definer set search_path = 'pg_catalog' as $$
declare v jsonb; t record;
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
  insert into mw_braid.checks (ok, events, root, report) values ((v ->> 'ok')::boolean, (v ->> 'events')::bigint, v ->> 'root', v);
  return (v ->> 'ok')::boolean;
end $$;

-- == the key memory ================================================================================================
create function mw_braid.fib(n integer) returns numeric language plpgsql immutable strict as $$
declare a numeric := 1; b numeric := 1; begin for i in 3 .. n loop select b, a + b into a, b; end loop; return b; end $$;
create table mw_braid.key_layers (
  user_id text not null, layer integer not null check (layer between 1 and 90), kind text not null check (kind in ('full', 'print')),
  at timestamptz not null, print text not null check (print ~ '^[0-9a-f]{64}$'), payload text not null,
  byte_size integer not null generated always as (octet_length(payload)) stored,
  payload_hash text not null, check (payload_hash = mw_braid.sha(payload)), check (layer > 1 or kind = 'full'), primary key (user_id, layer)
);
create function mw_braid.key_bound() returns trigger language plpgsql security definer set search_path = 'pg_catalog' as $$
declare u text := coalesce(new.user_id, old.user_id); newest numeric; total numeric; n int; top int; bad int;
begin
  select max(byte_size) filter (where layer = 1), sum(byte_size), count(*), max(layer) into newest, total, n, top from mw_braid.key_layers where user_id = u;
  if n = 0 then return null; end if;
  if newest is null or n <> top then raise exception 'key memory of %: layers must run 1, 2, 3 with no gap', u using errcode = '23514'; end if;
  if total >= 3.36 * newest then raise exception 'key memory of %: over 3.36 times the newest copy', u using errcode = '23514'; end if;
  select min(layer) into bad from mw_braid.key_layers where user_id = u and byte_size * mw_braid.fib(layer) > newest;
  if bad is not null then raise exception 'key memory of %: layer % is over newest / F(%)', u, bad, bad using errcode = '23514'; end if;
  return null;
end $$;
create constraint trigger key_bound after insert or update or delete on mw_braid.key_layers deferrable initially deferred for each row execute function mw_braid.key_bound();

create function mw_braid.key_now(p_user text) returns jsonb language sql stable security definer set search_path = 'pg_catalog' as $$
  select jsonb_build_object('user', to_jsonb(u),
    'passkeys', coalesce((select jsonb_agg(to_jsonb(k) order by k.id) from public.mw_passkeys k where k.user_id = u.id), '[]'),
    'links', coalesce((select jsonb_agg(to_jsonb(l) order by l.clerk_sub) from public.mw_clerk_links l where l.user_id = u.id), '[]')) from public.users u where u.id = p_user
$$;
-- what makes two copies the same key: everything but the "last used" marks
create function mw_braid.key_print(k jsonb) returns text language sql immutable as $$
  select mw_braid.sha(jsonb_set(k, '{passkeys}', coalesce((select jsonb_agg(x - 'last_used_at' - 'sign_count' - 'backed_up') from jsonb_array_elements(k -> 'passkeys') x), '[]'))::text)
$$;
create function mw_braid.key_remember(p_user text) returns boolean language plpgsql security definer set search_path = 'pg_catalog' as $$
declare k jsonb; pr text; body text; size int; olds mw_braid.key_layers[]; o mw_braid.key_layers; cap int; n int := 1; form text; kd text;
begin
  perform pg_advisory_xact_lock(hashtext('mw_braid.key:' || p_user));
  k := mw_braid.key_now(p_user);
  if k is null then return false; end if;                     -- a removed person keeps their last copy, so a mistake can be undone
  pr := mw_braid.key_print(k);
  select array_agg(l order by layer) into olds from mw_braid.key_layers l where user_id = p_user;
  if olds[1].print = pr then return false; end if;
  body := k::text;
  size := greatest(8192 * ceil(octet_length(body) / 8192.0)::int, coalesce(olds[1].byte_size, 0));
  delete from mw_braid.key_layers where user_id = p_user;
  body := body || repeat(' ', size - octet_length(body));
  insert into mw_braid.key_layers (user_id, layer, kind, at, print, payload, payload_hash) values (p_user, 1, 'full', now(), pr, body, mw_braid.sha(body));
  foreach o in array coalesce(olds, '{}') loop
    n := n + 1; exit when n > 90;
    cap := floor(size / mw_braid.fib(n)); form := rtrim(o.payload, ' '); kd := o.kind;
    if octet_length(form) > cap then form := o.print; kd := 'print'; end if;
    exit when octet_length(form) > cap;
    insert into mw_braid.key_layers (user_id, layer, kind, at, print, payload, payload_hash) values (p_user, n, kd, o.at, o.print, form, mw_braid.sha(form));
  end loop;
  return true;
end $$;
create function mw_braid.key_changed() returns trigger language plpgsql security definer set search_path = 'pg_catalog' as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  perform mw_braid.key_remember(case tg_table_name when 'users' then r ->> 'id' else r ->> 'user_id' end);
  return null;
exception when others then                                  -- same rule: the check reports a key that is not remembered
  raise warning 'mw_braid: key not remembered: %', sqlerrm;
  return null;
end $$;
-- at commit, once the whole change is in
create constraint trigger zy_key_memory after insert or update on public.users deferrable initially deferred for each row execute function mw_braid.key_changed();
create constraint trigger zy_key_memory after insert or delete or update of id, user_id, public_key, label on public.mw_passkeys deferrable initially deferred for each row execute function mw_braid.key_changed();
create constraint trigger zy_key_memory after insert or update or delete on public.mw_clerk_links deferrable initially deferred for each row execute function mw_braid.key_changed();

-- put a person's key back as it was: their login, passkeys and linked sign-in. Database owner only.
create function mw_braid.key_restore(p_user text, p_layer integer) returns text language plpgsql security definer set search_path = 'pg_catalog' as $$
declare l mw_braid.key_layers; k jsonb; sets text;
begin
  select * into l from mw_braid.key_layers where user_id = p_user and layer = p_layer;
  if not found or l.kind <> 'full' then raise exception 'no whole copy at layer % for %', p_layer, p_user; end if;
  k := l.payload::jsonb;
  if mw_braid.key_print(k) <> l.print then raise exception 'that copy does not match its own print'; end if;
  insert into public.users select * from jsonb_populate_record(null::public.users, k -> 'user') on conflict (id) do nothing;
  select string_agg(format('%1$I = r.%1$I', attname), ', ') into sets from pg_attribute where attrelid = 'public.users'::regclass and attnum > 0 and not attisdropped and attname <> 'id' and attgenerated = '';
  execute format('update public.users u set %s from jsonb_populate_record(null::public.users, $1) r where u.id = r.id', sets) using k -> 'user';
  delete from public.mw_passkeys where user_id = p_user;
  insert into public.mw_passkeys select * from jsonb_populate_recordset(null::public.mw_passkeys, k -> 'passkeys');
  delete from public.mw_clerk_links where user_id = p_user;
  insert into public.mw_clerk_links select * from jsonb_populate_recordset(null::public.mw_clerk_links, k -> 'links');
  return 'restored ' || p_user || ' as of ' || l.at;
end $$;

-- == what an admin sees in the app ==  counts and yes or no, never a record, a hash or a key
create function public.mw_braid_status() returns jsonb language sql stable security definer set search_path = 'pg_catalog' as $$
  select case when mw_private.member() is distinct from 'admin' then null else (
    select jsonb_build_object('ok', c.ok, 'at', c.at, 'events', c.events, 'root', left(c.root, 12), 'waiting', (select count(*) from mw_braid.pending),
      'strands', (select jsonb_agg(jsonb_build_object('seals', x -> 'seals', 'whole', x -> 'whole') order by (x ->> 'strand')::int) from jsonb_array_elements(c.report -> 'strands') x),
      'tables', (select count(*) from jsonb_object_keys(c.report -> 'tables')), 'records', (select sum((value ->> 'live')::bigint) from jsonb_each(c.report -> 'tables')),
      'trouble', (select coalesce(jsonb_agg(key order by key), '[]') from jsonb_each(c.report -> 'tables') where coalesce((value ->> 'bad_n')::int, 1) > 0 or value ? 'triggers_off'),
      'keys', (select count(distinct user_id) from mw_braid.key_layers l where layer = 1 and exists (select 1 from public.users u where u.id = l.user_id)) - jsonb_array_length(c.report -> 'keys_not_remembered'), 'people', (select count(*) from public.users))
      from mw_braid.checks c order by c.id desc limit 1) end
$$;
do $$ declare t text; begin foreach t in array array['reg', 'pending', 'seals', 'tips', 'checks', 'key_layers'] loop execute format('alter table mw_braid.%I enable row level security', t); end loop; end $$;
revoke all on all functions in schema mw_braid from public, anon, authenticated, service_role;
revoke all on function public.mw_braid_status() from public, anon;
grant execute on function public.mw_braid_status() to authenticated;

-- == start == seal what is there, remember every key, and prove it before keeping it
select mw_braid.enrol(relname::text) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not mw_braid.left_out(relname::text) order by relname;
select mw_braid.key_remember(id) from public.users order by id;
do $$
declare v jsonb;
begin
  while mw_braid.weave(5000) > 0 loop end loop;
  if not mw_braid.check_now() then raise exception 'the braid is not whole: %', (select report from mw_braid.checks order by id desc limit 1); end if;
  if (select count(*) from mw_braid.key_layers where layer = 1) <> (select count(*) from public.users) then raise exception 'a key is not remembered'; end if;
end $$;
select cron.schedule('mw-braid-weave', '* * * * *', 'select mw_braid.weave()');
select cron.schedule('mw-braid-check', '0,13,26,39,52 * * * *', 'select mw_braid.check_now()');
select cron.schedule('mw-braid-tidy', '7 9 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '3 days'$c$);
commit;
