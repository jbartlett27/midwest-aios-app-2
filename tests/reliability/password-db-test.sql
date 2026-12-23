-- Run after the migrations up to 20261223050000 on a throwaway database with USR-000 master (m-pass) and USR-003 lisa (l-pass).
\set ON_ERROR_STOP 1
begin;
do $$ declare s jsonb; h text; t0 timestamptz; a interval; b interval; r jsonb; begin
 assert (select bool_and(password ~ '^\$2a\$11\$') from users), 'hashed';
 assert mw_login('lisa','l-pass')->>'session' ~ '^[0-9a-f]{64}$' and mw_login('lisa','L-pass') is null and mw_login('nobody','x') is null and mw_login('lisa',null) is null,'login';
 assert not (mw_login('lisa','l-pass') ? 'password'),'no pw out';
 select password into h from users where id='USR-003'; assert mw_login('lisa',h) is null,'the hash is not a password';
 t0:=clock_timestamp(); perform mw_check_login('lisa','bad'); a:=clock_timestamp()-t0; t0:=clock_timestamp(); perform mw_check_login('nobody','bad'); b:=clock_timestamp()-t0; raise notice 'known % unknown %',a,b;
 s:=mw_login('master','m-pass'); insert into mw_identities(auth_uid,user_id) values(gen_random_uuid(),'USR-003');
 r:=mw_user_save(s->>'session','{"id":"USR-003","password":"short"}'); assert r->>'code'='short','short';
 r:=mw_user_save(s->>'session',jsonb_build_object('id','USR-003','password',repeat('é',100)||'A')); assert (r->>'ok')::bool and not r->'user' ? 'password','save';
 assert mw_check_login('lisa',repeat('é',100)||'A') is not null and mw_check_login('lisa',repeat('é',100)||'B') is null,'past 72 bytes';
 assert (select tokens_after > now()-interval '1 min' from mw_identities where user_id='USR-003') and not exists(select 1 from user_sessions where user_id='USR-003'),'ended';
 r:=mw_user_save(s->>'session','{"id":"USR-003","name":"Lisa B"}'); assert mw_check_login('lisa',repeat('é',100)||'A') is not null,'name change keeps password';
 update users set password='plain again' where id='USR-003'; assert (select password like '$2a$11$%' from users where id='USR-003') and mw_check_login('lisa','plain again') is not null,'trigger';
 r:=mw_user_save(s->>'session','{"id":"U9","username":"new","name":"New","password":"longenough"}'); assert (r->>'ok')::bool and mw_check_login('new','longenough') is not null,'new';
 raise notice 'PASSWORDS OK'; end $$;
rollback;
