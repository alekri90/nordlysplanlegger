-- The vote about the days is over: the organizer is told what it came to, and chooses.
--
-- Until now the days decided themselves, and tables with a price were put out in the same moment. With money that has to be
-- paid before anyone is signed up, nothing goes out by itself: the organizer looks at the answers, the price and the time
-- limit first. A festival without tables (everyone buys their own ticket) still decides itself: there is nothing to pay for.

-- As in 20270103000004, except what happens when the time is up.
create or replace function public.run_festival_votes(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_s event_festival_setup;
  v_days date[];
begin
  for v_e in
    select e.* from events e join event_festival_setup s on s.event_id = e.id
    where e.status::text in ('confirmed', 'date_selected') and s.decided is null and s.handled_at is null and s.vote_until <= p_now + interval '24 hours'
      and s.last_day >= (p_now at time zone e.timezone)::date and extract(hour from p_now at time zone e.timezone) between 9 and 20
    order by e.id
  loop
    begin
      v_s := festival_setup_lock(v_e.id);
      if v_s.decided is not null or v_s.handled_at is not null then continue; end if;
      if v_s.vote_until > p_now then
        -- (Not on top of the invitation itself.)
        if v_s.reminded_at is null and v_e.created_at < p_now - interval '12 hours' then
          update event_festival_setup set reminded_at = p_now where event_id = v_e.id;
          insert into notifications (user_id, type, event_id, actor_id, title, body, data)
          select m.user_id, 'reminder_respond', v_e.id, v_e.organizer_id, 'Hvilke dager vil du? ' || v_e.title,
                 'Avstemningen er ferdig ' || case when (v_s.vote_until at time zone v_e.timezone)::date = (p_now at time zone v_e.timezone)::date then 'i dag' else 'i morgen' end
                   || ' kl. ' || to_char(v_s.vote_until at time zone v_e.timezone, 'HH24:MI') || '. Trykk på dagene du vil.',
                 jsonb_build_object('kind', 'festival_vote_reminder', 'url', '/event/' || v_e.id)
          from event_members m
          where m.event_id = v_e.id and m.user_id is not null and m.status::text <> 'declined'
            and not exists (select 1 from event_festival_answers a where a.member_id = m.id and a.wish is not null);
        end if;
        continue;
      end if;

      v_days := festival_vote_result(v_e);
      if v_days is not null and coalesce(v_e.activity_details -> 'festival' ->> 'noTables', '') = 'true' then
        perform festival_decide_core(v_e.id, v_days, null);
        continue;
      end if;
      update event_festival_setup set handled_at = p_now where event_id = v_e.id;
      insert into notifications (user_id, type, event_id, title, body, data)
      values (v_e.organizer_id, 'all_can', v_e.id,
              case when v_days is null then 'Du må velge dag: ' || v_e.title
                   else 'Avstemningen er ferdig: ' || festival_days_text(v_days, v_s.first_day, v_s.last_day) end,
              case when v_days is not null then v_e.title || '. Velg dag i planen. De andre får ikke beskjed før du har gjort det.'
                   when exists (select 1 from event_festival_answers a join event_members m on m.id = a.member_id where a.event_id = v_e.id and a.wish is not null and m.status::text = 'attending')
                   then 'Avstemningen ble uavgjort. Se hvem som kan når, og velg dag.' else 'Ingen har stemt ennå. Minn dem på det, eller velg dag selv.' end,
              jsonb_build_object('kind', 'festival_vote_open', 'url', '/event/' || v_e.id));
    exception when others then
      perform log_cron_error('run_festival_votes', sqlstate, sqlerrm);
    end;
  end loop;
end $$;
