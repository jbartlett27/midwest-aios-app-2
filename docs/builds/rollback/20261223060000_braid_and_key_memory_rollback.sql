-- Takes the braid and the key memory off. Midwest's own records are not touched; the seals and key copies are lost.
begin;
select cron.unschedule(jobname) from cron.job where jobname like 'mw-braid-%';
drop function if exists public.mw_braid_status();
drop schema if exists mw_braid cascade;   -- takes its triggers on the public tables with it
commit;
