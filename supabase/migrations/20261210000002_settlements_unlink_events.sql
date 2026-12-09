-- Samle gjengen — retting: arrangementene lastet ikke etter 20261210000001 («Noe gikk galt» på Hjem)
--
-- event_settlements hadde fremmednøkler til både events og event_members i primærnøkkelen. Da leser
-- PostgREST tabellen som en koblingstabell mellom events og event_members, og events → event_members
-- (som alle appversjoner henter) får tre mulige veier: «more than one relationship was found» (PGRST201).
-- Uten nøkkelen til events er den ingen koblingstabell. Radene forsvinner fortsatt med arrangementet,
-- via deltakerne (from_member/to_member slettes med arrangementet og tar oppgjørene med seg).

alter table public.event_settlements drop constraint if exists event_settlements_event_id_fkey;

-- Les skjemaet på nytt med en gang (skjer også av seg selv etter endringer).
notify pgrst, 'reload schema';
