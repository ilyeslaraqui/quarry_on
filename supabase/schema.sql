-- Quarry On database. Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to re-run: it drops and recreates the functions, and only creates tables if missing.

-- The game day follows London time (change here AND in js/config.js if you want another zone).
create or replace function public.game_today() returns date
language sql stable as $$ select (now() at time zone 'Europe/London')::date $$;

-- ---------------------------------------------------------------- tables
create table if not exists public.profiles (
  id         uuid primary key references auth.users on delete cascade,
  name       text not null check (char_length(name) between 1 and 20),
  code       text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  created_at timestamptz not null default now()
);

create table if not exists public.friendships (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  friend_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

create table if not exists public.answers (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day        date not null,
  idx        smallint not null check (idx between 0 and 6),
  prompt_id  text not null check (char_length(prompt_id) <= 16),
  answer_key text check (char_length(answer_key) <= 80),   -- null = no answer in time
  raw        text check (char_length(raw) <= 60),
  created_at timestamptz not null default now(),
  primary key (user_id, day, idx)
);
-- The stone each answer earned, saved when it was given, so old digs keep their score even after
-- the answer lists are rebuilt. (Added in v2: safe to run on an existing database.)
alter table public.answers add column if not exists tier text check (char_length(tier) <= 12);
create index if not exists answers_day_prompt on public.answers (day, prompt_id);
create index if not exists answers_prompt on public.answers (prompt_id);

-- ---------------------------------------------------------------- table access
-- Newer Supabase projects don't give the app's roles access to new tables automatically, so grant
-- exactly what the app needs. Row level security below still limits which rows each player can touch.
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.friendships to authenticated;
grant select, insert on public.answers to authenticated;
revoke all on public.profiles, public.friendships, public.answers from anon;

-- ---------------------------------------------------------------- row level security
alter table public.profiles    enable row level security;
alter table public.friendships enable row level security;
alter table public.answers     enable row level security;

drop policy if exists "profiles: read self and friends" on public.profiles;
create policy "profiles: read self and friends" on public.profiles for select to authenticated
  using (id = auth.uid() or exists (select 1 from public.friendships f where f.user_id = auth.uid() and f.friend_id = profiles.id));
drop policy if exists "profiles: create own" on public.profiles;
create policy "profiles: create own" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "friendships: read own" on public.friendships;
create policy "friendships: read own" on public.friendships for select to authenticated using (user_id = auth.uid());

-- You can only read your own answers directly, and only add answers for today (or yesterday, so a
-- dive started just before midnight can finish). No updates or deletes: one dive per day.
drop policy if exists "answers: read own" on public.answers;
create policy "answers: read own" on public.answers for select to authenticated using (user_id = auth.uid());
drop policy if exists "answers: add own today" on public.answers;
create policy "answers: add own today" on public.answers for insert to authenticated
  with check (user_id = auth.uid() and day between public.game_today() - 1 and public.game_today());

-- ---------------------------------------------------------------- helper
-- Days that are still "live" (today and yesterday) are spoiler-protected: you only see other people's
-- answers for a prompt after you've answered it yourself, and friends' dives after you've finished yours.
create or replace function public.finished(u uuid, d date) returns boolean
language sql stable security definer set search_path = public as $$
  select count(*) >= 7 from answers where user_id = u and day = d
$$;

-- ---------------------------------------------------------------- functions the app calls
drop function if exists public.answer_counts(date, date);
create function public.answer_counts(d_from date, d_to date)
returns table (day date, prompt_id text, answer_key text, n bigint)
language sql stable security definer set search_path = public as $$
  select a.day, a.prompt_id, a.answer_key, count(*)
  from answers a
  where a.day between d_from and d_to
    and a.answer_key is not null
    and d_to - d_from <= 31
    and (a.day < game_today() - 1
         or exists (select 1 from answers m where m.user_id = auth.uid() and m.day = a.day and m.prompt_id = a.prompt_id))
  group by a.day, a.prompt_id, a.answer_key
$$;

-- All-time counts for prompts (used by Unlimited mode).
drop function if exists public.prompt_counts(text[]);
create function public.prompt_counts(pids text[])
returns table (prompt_id text, answer_key text, n bigint)
language sql stable security definer set search_path = public as $$
  select a.prompt_id, a.answer_key, count(*)
  from answers a
  where a.prompt_id = any(pids) and a.answer_key is not null and a.day < game_today()
  group by a.prompt_id, a.answer_key
$$;

-- Everyone who finished a day's dive, anonymised (player numbers, no ids), for population ranking.
drop function if exists public.day_population(date);
create function public.day_population(d date)
returns table (player bigint, idx smallint, prompt_id text, answer_key text, tier text)
language sql stable security definer set search_path = public as $$
  with done as (
    select user_id from answers where day = d group by user_id having count(*) >= 7
  ), numbered as (
    select user_id, row_number() over (order by md5(user_id::text || d::text)) as player from done
  )
  select n.player, a.idx, a.prompt_id, a.answer_key, a.tier
  from answers a join numbered n using (user_id)
  where a.day = d
    and (d < game_today() - 1 or finished(auth.uid(), d))
$$;

drop function if exists public.my_friends(date);
create function public.my_friends(d date)
returns table (id uuid, name text, code text, answered bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.code,
         (select count(*) from answers a where a.user_id = p.id and a.day = d)
  from friendships f join profiles p on p.id = f.friend_id
  where f.user_id = auth.uid()
  order by p.name
$$;

drop function if exists public.friends_answers(date, date);
create function public.friends_answers(d_from date, d_to date)
returns table (friend_id uuid, name text, day date, idx smallint, prompt_id text, answer_key text, tier text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, a.day, a.idx, a.prompt_id, a.answer_key, a.tier
  from friendships f
  join profiles p on p.id = f.friend_id
  join answers a on a.user_id = f.friend_id
  where f.user_id = auth.uid()
    and a.day between d_from and d_to
    and d_to - d_from <= 31
    and finished(f.friend_id, a.day)
    and (a.day < game_today() - 1 or finished(auth.uid(), a.day))
$$;

drop function if exists public.add_friend(text);
create function public.add_friend(friend_code text)
returns table (id uuid, name text, code text)
language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select p.id into fid from profiles p where p.code = upper(trim(friend_code));
  if fid is null then raise exception 'No diver has that code'; end if;
  if fid = auth.uid() then raise exception 'That''s your own code'; end if;
  insert into friendships (user_id, friend_id) values (auth.uid(), fid), (fid, auth.uid()) on conflict do nothing;
  return query select p.id, p.name, p.code from profiles p where p.id = fid;
end $$;

drop function if exists public.remove_friend(uuid);
create function public.remove_friend(fid uuid)
returns void
language sql security definer set search_path = public as $$
  delete from friendships
  where (user_id = auth.uid() and friend_id = fid) or (user_id = fid and friend_id = auth.uid())
$$;

-- Only signed-in users may call these.
revoke execute on function public.answer_counts(date, date), public.prompt_counts(text[]), public.day_population(date),
  public.my_friends(date), public.friends_answers(date, date), public.add_friend(text), public.remove_friend(uuid),
  public.finished(uuid, date) from public, anon;
grant execute on function public.answer_counts(date, date), public.prompt_counts(text[]), public.day_population(date),
  public.my_friends(date), public.friends_answers(date, date), public.add_friend(text), public.remove_friend(uuid)
  to authenticated;

-- ---------------------------------------------------------------- flags (added in v12)
-- "This stone looks wrong" reports from the answer table. Players can only add and read their own;
-- you read them all in Supabase → Table Editor → flags (or SQL: select * from flags order by created_at desc).
create table if not exists public.flags (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  prompt_id  text not null check (char_length(prompt_id) <= 16),
  answer_key text not null check (char_length(answer_key) between 1 and 80),
  label      text check (char_length(label) <= 80),
  tier       text check (char_length(tier) <= 12),
  kind       text not null check (kind in ('rarer', 'commoner', 'wrong', 'missing')),
  created_at timestamptz not null default now(),
  primary key (user_id, prompt_id, answer_key)
);
grant select, insert, update on public.flags to authenticated;
revoke all on public.flags from anon;
alter table public.flags enable row level security;
drop policy if exists "flags: own" on public.flags;
create policy "flags: own" on public.flags for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
