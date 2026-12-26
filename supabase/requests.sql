begin;
create table if not exists public.event_requests (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('mic','private')),
 created timestamptz not null default now(),
 status text not null default 'New' check(status in ('New','Contacted','Confirmed','Declined')),
 details jsonb not null check(jsonb_typeof(details)='object')
);
create index if not exists requests_recent on public.event_requests(kind,created desc,id desc);
alter table public.event_requests enable row level security;
revoke all on public.event_requests from public,anon,authenticated;
grant select,insert,update on public.event_requests to service_role;
notify pgrst,'reload schema';
commit;
