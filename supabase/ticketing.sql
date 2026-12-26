begin;
-- Apply after event-details.sql. Each RPC commits or rolls back as a unit.
alter table public.orders
 add column if not exists ticket_show jsonb,
 add column if not exists paid_at timestamptz,
 add column if not exists stripe_payment text,
 add column if not exists mail_after timestamptz not null default now(),
 add column if not exists mail_attempts integer not null default 0;
create unique index if not exists payment_once on public.orders(stripe_payment) where stripe_payment is not null;
create index if not exists pending_mail on public.orders(mail_after) where state='paid' and (not buyer_sent or not admin_sent);
create index if not exists open_orders on public.orders(created) where state='held';

-- The show lock serializes the test and insert for the last available seat.
create or replace function public.reserve(p_show uuid,p_email text) returns public.orders
language plpgsql security definer set search_path='' as $$
declare s public.shows; o public.orders;
begin
 p_email:=lower(trim(p_email));
 if length(p_email)>254 or position('@' in p_email)<2 then raise exception 'Invalid email'; end if;
 select * into s from public.shows where id=p_show for update;
 if not found or s.starts <= clock_timestamp()+interval '35 minutes' then raise exception 'Closed'; end if;
 select * into o from public.orders where show_id=p_show and email=p_email and state<>'expired';
 if found then return o; end if;
 if (select count(*) from public.orders where show_id=p_show and state<>'expired')>=s.released then raise exception 'Sold out'; end if;
 insert into public.orders(show_id,email,created) values(p_show,p_email,clock_timestamp()) returning * into o;
 return o;
end $$;

-- Only a server-verified Stripe session may complete a hold.
create or replace function public.settle(p_order uuid,p_session text,p_payment text,p_amount integer,p_currency text)
returns public.orders language plpgsql security definer set search_path='' as $$
declare o public.orders; s public.shows;
begin
 select * into strict o from public.orders where id=p_order for update;
 select * into strict s from public.shows where id=o.show_id;
 if p_session !~ '^cs_live_[A-Za-z0-9_]+$' or o.session is null or o.session is distinct from p_session or p_currency is distinct from 'usd'
 or p_amount is distinct from s.cents or coalesce(p_payment,'')='' then raise exception 'Payment mismatch'; end if;
 if o.state='paid' and o.stripe_payment is not distinct from p_payment then return o; end if;
 if o.state<>'held' then raise exception 'Order unavailable'; end if;
 update public.orders set state='paid',code=gen_random_uuid(),paid_at=clock_timestamp(),
 stripe_payment=p_payment,ticket_show=to_jsonb(s),buyer_sent=false,admin_sent=false,mail_after=clock_timestamp()
 where id=o.id returning * into o;
 return o;
end $$;

-- Claim each pending delivery for two minutes. Crashes release the lease automatically.
create or replace function public.claim_mail(p_order uuid) returns setof public.orders
language sql security definer set search_path='' as $$
 update public.orders set mail_after=clock_timestamp()+interval '2 minutes',mail_attempts=mail_attempts+1
 where id=p_order and state='paid' and session ~ '^cs_live_' and stripe_payment is not null and (not buyer_sent or not admin_sent) and mail_after<=clock_timestamp()
 returning *;
$$;

create table if not exists public.request_limits(
 bucket text primary key, hits integer not null, resets timestamptz not null
);
alter table public.request_limits enable row level security;
revoke all on public.request_limits from public,anon,authenticated;
create index if not exists limit_expiry on public.request_limits(resets);
create or replace function public.allow_request(p_bucket text,p_max integer,p_seconds integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer; t timestamptz:=clock_timestamp();
begin
 if random()<0.01 then delete from public.request_limits where resets<t-interval '1 hour'; end if;
 insert into public.request_limits as r values(p_bucket,1,t+make_interval(secs=>p_seconds))
 on conflict(bucket) do update set hits=case when r.resets<=t then 1 else r.hits+1 end,
 resets=case when r.resets<=t then excluded.resets else r.resets end returning hits into n;
 return n<=p_max;
end $$;

revoke all on function public.reserve(uuid,text),public.settle(uuid,text,text,integer,text),public.claim_mail(uuid),public.allow_request(text,integer,integer) from public,anon,authenticated;
grant execute on function public.reserve(uuid,text),public.settle(uuid,text,text,integer,text),public.claim_mail(uuid),public.allow_request(text,integer,integer) to service_role;
revoke all on public.orders from service_role;
grant select,update(session,state,used_at,buyer_sent,admin_sent,mail_after) on public.orders to service_role;
-- Block accidental state changes even through a general REST update.
create or replace function public.guard_ticket() returns trigger language plpgsql set search_path='' as $$
begin
 if (old.session is null and new.session is not null and new.session !~ '^cs_live_[A-Za-z0-9_]+$')
 or (old.session is not null and old.session is distinct from new.session)
 or (old.used_at is not null and old.used_at is distinct from new.used_at)
 or (new.used_at is not null and new.state<>'paid')
 or (old.state<>'held' and (new.state<>old.state or new.code is distinct from old.code))
 then raise exception 'Invalid order transition'; end if;
 return new;
end $$;
drop trigger if exists ticket_guard on public.orders;
create trigger ticket_guard before update on public.orders for each row execute function public.guard_ticket();
notify pgrst,'reload schema';
commit;
