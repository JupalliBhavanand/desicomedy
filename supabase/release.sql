-- Legacy upgrade only. A fresh install using schema.sql already includes this feature.
begin;
do $upgrade$
begin
  perform pg_advisory_xact_lock(743158, 1);
  if exists (
    select 1 from pg_catalog.pg_attribute
    where attrelid='public.shows'::regclass and attname='released'
      and attnum>0 and not attisdropped
  ) then
    raise notice 'Skipped legacy upgrade: shows.released exists. Release counts, calendar and reservation function were preserved.';
    return;
  end if;
  execute $legacy$
alter table public.shows add column released integer;
update public.shows set released=capacity where released is null;
alter table public.shows alter column released set not null, alter column released set default 0,
 add constraint released_in_range check(released between 0 and capacity);
create or replace view public.calendar with (security_invoker=true) as
select s.id,s.title,s.venue,s.starts,s.zone,s.capacity,s.cents,s.poster,
 s.released-count(o.id) as remaining, count(o.id) filter(where o.state='paid') as sold,s.released
from public.shows s left join public.orders o on s.id=o.show_id and o.state<>'expired'
group by s.id;
create or replace function public.reserve(p_show uuid,p_email text) returns public.orders
language plpgsql set search_path=public as $$
declare s shows; o orders;
begin
 select * into s from shows where id=p_show for update;
 if not found or s.starts <= clock_timestamp()+interval '35 minutes' then raise exception 'Closed'; end if;
 select * into o from orders where show_id=p_show and email=p_email and state<>'expired';
 if found then return o; end if;
 if (select count(*) from orders where show_id=p_show and state<>'expired')>=s.released then raise exception 'Sold out'; end if;
 insert into orders(show_id,email) values(p_show,p_email) returning * into o;
 return o;
end $$;
revoke execute on function public.reserve(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve(uuid,text) to service_role;
$legacy$;
  notify pgrst,'reload schema';
end
$upgrade$;
commit;
