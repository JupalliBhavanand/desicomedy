begin;
alter table public.shows add column if not exists info jsonb not null default '{}'::jsonb;
create or replace view public.event_calendar with (security_invoker=true) as
select c.id,c.title,c.venue,c.starts,c.zone,c.capacity,c.cents,c.poster,c.released,c.remaining,c.sold,s.info
from public.calendar c join public.shows s on s.id=c.id;
revoke all on public.event_calendar from public,anon,authenticated;
grant select on public.event_calendar to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('dcl-event-images','dcl-event-images',true,2097152,array['image/jpeg'])
on conflict(id) do nothing;
notify pgrst,'reload schema';
commit;
