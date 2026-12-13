-- Open tee times ("come play with me" posts) + the safety pieces App Store
-- review expects for user-generated content: private age/gender, user
-- blocks, content reports and community-guidelines acceptance.
-- Spec: docs/OPEN_TEE_TIMES_SPEC.md
--
-- Order matters: SQL functions and policies are validated when created,
-- so tables/helpers come before anything that references them.

-- ── 1. user_blocks ─────────────────────────────────────────────────────
create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

grant select, insert, delete on public.user_blocks to authenticated;
grant select, insert, update, delete on public.user_blocks to service_role;
alter table public.user_blocks enable row level security;

create policy "Blocks: read own" on public.user_blocks
  for select to authenticated using (blocker_id = auth.uid());
create policy "Blocks: create own" on public.user_blocks
  for insert to authenticated with check (blocker_id = auth.uid());
create policy "Blocks: remove own" on public.user_blocks
  for delete to authenticated using (blocker_id = auth.uid());

-- True if the caller and p_other have blocked each other in either
-- direction. Only ever answers about the caller, so it leaks nothing about
-- third parties.
create or replace function public.blocked_with(p_other uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = p_other)
       or (b.blocker_id = p_other and b.blocked_id = auth.uid())
  );
$$;
revoke execute on function public.blocked_with(uuid) from public, anon;
grant execute on function public.blocked_with(uuid) to authenticated, service_role;

-- ── 2. profile_details: age, gender, settings ──────────────────────────
-- Kept out of public.profiles on purpose: profiles has an "authenticated
-- can read all" SELECT policy, so any column there would be readable by
-- every logged-in user regardless of the show/hide toggle.
create table public.profile_details (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  birth_year smallint check (birth_year between 1900 and 2100),
  gender text check (gender in ('male', 'female', 'other', 'undisclosed')),
  show_age_gender boolean not null default false,
  tee_time_push boolean not null default true,
  guidelines_accepted_at timestamptz,
  updated_at timestamptz not null default now()
);

grant select, insert, update on public.profile_details to authenticated;
grant select, insert, update, delete on public.profile_details to service_role;
alter table public.profile_details enable row level security;

create policy "Details: read own" on public.profile_details
  for select to authenticated using (user_id = auth.uid());
create policy "Details: create own" on public.profile_details
  for insert to authenticated with check (user_id = auth.uid());
create policy "Details: update own" on public.profile_details
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Caller-only helpers used by RLS. SECURITY DEFINER so they can read
-- profile_details, but they only ever look at auth.uid().
create or replace function public.i_am_adult()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profile_details d
    where d.user_id = auth.uid()
      and d.birth_year is not null
      and extract(year from current_date)::int - d.birth_year >= 18
  );
$$;

create or replace function public.i_accepted_guidelines()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profile_details d
    where d.user_id = auth.uid() and d.guidelines_accepted_at is not null
  );
$$;

create or replace function public.i_have_profile()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and coalesce(trim(p.full_name), '') <> ''
  );
$$;

revoke execute on function public.i_am_adult() from public, anon;
revoke execute on function public.i_accepted_guidelines() from public, anon;
revoke execute on function public.i_have_profile() from public, anon;
grant execute on function public.i_am_adult() to authenticated, service_role;
grant execute on function public.i_accepted_guidelines() to authenticated, service_role;
grant execute on function public.i_have_profile() to authenticated, service_role;

-- What other users may see: age bracket + gender, only when the user has
-- turned show_age_gender on, never for under-18s, never across a block.
create or replace function public.public_demographics(p_user_ids uuid[])
returns table (user_id uuid, age_bracket text, gender text)
language sql stable security definer
set search_path = public
as $$
  select d.user_id,
         case
           when d.birth_year is null then null
           when extract(year from current_date)::int - d.birth_year < 18 then null
           when extract(year from current_date)::int - d.birth_year < 20 then '18–19'
           else ((extract(year from current_date)::int - d.birth_year) / 10 * 10)::text || 's'
         end,
         nullif(d.gender, 'undisclosed')
  from public.profile_details d
  where auth.uid() is not null
    and d.user_id = any (p_user_ids)
    and (d.show_age_gender or d.user_id = auth.uid())
    and not public.blocked_with(d.user_id);
$$;
revoke execute on function public.public_demographics(uuid[]) from public, anon;
grant execute on function public.public_demographics(uuid[]) to authenticated, service_role;

-- ── 3. content_reports ─────────────────────────────────────────────────
create table public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('tee_time', 'user', 'message')),
  target_id uuid not null,
  reported_user_id uuid references public.profiles(id) on delete set null,
  reason text not null check (reason in ('spam', 'offensive', 'harassment', 'unsafe', 'other')),
  details text check (char_length(details) <= 500),
  status text not null default 'new' check (status in ('new', 'reviewed', 'actioned')),
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index content_reports_status_idx on public.content_reports (status, created_at desc);

grant select, insert on public.content_reports to authenticated;
grant select, insert, update, delete on public.content_reports to service_role;
alter table public.content_reports enable row level security;

create policy "Reports: read own" on public.content_reports
  for select to authenticated using (reporter_id = auth.uid());
create policy "Reports: create own" on public.content_reports
  for insert to authenticated with check (reporter_id = auth.uid());

-- Push the founders when a report comes in (Apple expects reports to be
-- acted on promptly). Same recipient list as the new-signup push.
create or replace function private.notify_admin_new_report()
returns trigger
language plpgsql security definer
set search_path = public
as $function$
declare
  v_recipients uuid[];
begin
  select array_agg(trim(x)::uuid)
  into v_recipients
  from vault.decrypted_secrets s,
       unnest(string_to_array(s.decrypted_secret, ',')) as x
  where s.name = 'new_signup_push_recipients'
    and trim(x) <> '';

  if v_recipients is null then
    select array[decrypted_secret::uuid] into v_recipients
    from vault.decrypted_secrets
    where name = 'admin_user_id';
  end if;

  if v_recipients is null or array_length(v_recipients, 1) is null then
    return new;
  end if;

  perform private.notify_push(
    v_recipients,
    'New content report',
    new.target_type || ' · ' || new.reason,
    jsonb_build_object('type', 'content_report', 'report_id', new.id)
  );
  return new;
end;
$function$;
revoke execute on function private.notify_admin_new_report() from public, anon, authenticated;

create trigger content_reports_notify_admin
  after insert on public.content_reports
  for each row execute function private.notify_admin_new_report();

-- ── 4. tee_times ───────────────────────────────────────────────────────
create table public.tee_times (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  tee_date date not null,
  tee_time time not null,
  open_spots smallint not null check (open_spots between 1 and 3),
  visibility text not null check (visibility in ('friends', 'public')),
  notify_friends boolean not null default false,
  message text check (char_length(message) <= 280),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tee_times_date_idx on public.tee_times (tee_date);
create index tee_times_course_idx on public.tee_times (course_id);
create index tee_times_host_idx on public.tee_times (host_id);

grant select, insert, update, delete on public.tee_times to authenticated;
grant select, insert, update, delete on public.tee_times to service_role;
alter table public.tee_times enable row level security;

-- Others see a post only while it's open and not in the past, only if the
-- viewer has a profile, isn't blocked either way, hasn't reported it, and
-- is either the host's friend or (for public posts) 18+.
create policy "Tee times: read visible" on public.tee_times
  for select to authenticated
  using (
    host_id = auth.uid()
    or (
      status = 'open'
      and tee_date >= current_date
      and public.i_have_profile()
      and not public.blocked_with(host_id)
      and not exists (
        select 1 from public.content_reports r
        where r.reporter_id = auth.uid()
          and r.target_type = 'tee_time'
          and r.target_id = tee_times.id
      )
      and (
        exists (
          select 1 from public.friendships f
          where f.status = 'accepted'
            and ((f.user_id = auth.uid() and f.friend_id = tee_times.host_id)
              or (f.friend_id = auth.uid() and f.user_id = tee_times.host_id))
        )
        or (visibility = 'public' and public.i_am_adult())
      )
    )
  );

create policy "Tee times: create own" on public.tee_times
  for insert to authenticated
  with check (
    host_id = auth.uid()
    and public.i_have_profile()
    and public.i_accepted_guidelines()
    and (visibility = 'friends' or public.i_am_adult())
    and tee_date between current_date and current_date + 60
  );

create policy "Tee times: edit own" on public.tee_times
  for update to authenticated
  using (host_id = auth.uid())
  with check (
    host_id = auth.uid()
    and (visibility = 'friends' or public.i_am_adult())
    and tee_date between current_date and current_date + 60
  );

create policy "Tee times: delete own" on public.tee_times
  for delete to authenticated
  using (host_id = auth.uid());

-- Max 5 new posts per user per 24 hours.
create or replace function private.tee_times_rate_limit()
returns trigger
language plpgsql security definer
set search_path = public
as $function$
begin
  if (
    select count(*) from public.tee_times t
    where t.host_id = new.host_id
      and t.created_at > now() - interval '24 hours'
  ) >= 5 then
    raise exception 'tee_time_rate_limit'
      using hint = 'Max 5 tee times per 24 hours';
  end if;
  return new;
end;
$function$;
revoke execute on function private.tee_times_rate_limit() from public, anon, authenticated;

create trigger tee_times_rate_limit
  before insert on public.tee_times
  for each row execute function private.tee_times_rate_limit();

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;
revoke execute on function private.touch_updated_at() from public, anon, authenticated;

create trigger tee_times_touch_updated_at
  before update on public.tee_times
  for each row execute function private.touch_updated_at();

create trigger profile_details_touch_updated_at
  before update on public.profile_details
  for each row execute function private.touch_updated_at();

-- Push to the host's friends when a post is created with notify_friends.
-- Only on INSERT — edits never re-notify. Skips anyone blocked either way
-- and anyone who turned tee_time_push off. send-push also filters
-- profiles.push_enabled = false.
create or replace function private.notify_tee_time_posted()
returns trigger
language plpgsql security definer
set search_path = public
as $function$
declare
  v_recipients uuid[];
  v_host text;
  v_place text;
begin
  if not new.notify_friends then
    return new;
  end if;

  select array_agg(x.fid)
  into v_recipients
  from (
    select case when f.user_id = new.host_id then f.friend_id else f.user_id end as fid
    from public.friendships f
    where f.status = 'accepted'
      and (f.user_id = new.host_id or f.friend_id = new.host_id)
  ) x
  where not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = x.fid and b.blocked_id = new.host_id)
         or (b.blocker_id = new.host_id and b.blocked_id = x.fid)
    )
    and not exists (
      select 1 from public.profile_details d
      where d.user_id = x.fid and d.tee_time_push = false
    );

  if v_recipients is null or array_length(v_recipients, 1) is null then
    return new;
  end if;

  select coalesce(nullif(trim(full_name), ''), 'A friend') into v_host
  from public.profiles where id = new.host_id;

  select coalesce(club, name) into v_place
  from public.courses where id = new.course_id;

  perform private.notify_push(
    v_recipients,
    v_host || ' posted a tee time',
    v_place || ' · ' || to_char(new.tee_date, 'Dy FMDD Mon') || ', ' || to_char(new.tee_time, 'HH24:MI')
      || ' · ' || new.open_spots
      || case when new.open_spots = 1 then ' spot open' else ' spots open' end,
    jsonb_build_object('type', 'tee_time', 'tee_time_id', new.id)
  );
  return new;
end;
$function$;
revoke execute on function private.notify_tee_time_posted() from public, anon, authenticated;

create trigger tee_times_notify_friends
  after insert on public.tee_times
  for each row execute function private.notify_tee_time_posted();

-- ── 5. Overview RPC (list + distance + club filter) ────────────────────
-- SECURITY INVOKER: the tee_times RLS above decides what the caller sees.
-- p_scope: 'all' | 'friends'.  p_sort: 'near' | 'soon'.
-- p_club + p_country: club page filter (clubs are still text-identified).
create or replace function public.open_tee_times(
  p_lat double precision default null,
  p_lng double precision default null,
  p_scope text default 'all',
  p_sort text default 'near',
  p_club text default null,
  p_country text default null,
  p_limit int default 100
)
returns table (
  id uuid,
  host_id uuid,
  host_name text,
  host_avatar_url text,
  host_handicap numeric,
  host_age_bracket text,
  host_gender text,
  is_own boolean,
  is_friend boolean,
  course_id uuid,
  course_name text,
  club text,
  country text,
  flag text,
  tee_date date,
  tee_time time,
  open_spots smallint,
  visibility text,
  notify_friends boolean,
  message text,
  status text,
  distance_km double precision
)
language sql stable security invoker
set search_path = public
as $$
  with my_friends as (
    select case when f.user_id = auth.uid() then f.friend_id else f.user_id end as fid
    from public.friendships f
    where f.status = 'accepted'
      and (f.user_id = auth.uid() or f.friend_id = auth.uid())
  ),
  candidates as (
    select
      t.id,
      t.host_id,
      p.full_name as host_name,
      p.avatar_url as host_avatar_url,
      p.handicap as host_handicap,
      dm.age_bracket as host_age_bracket,
      dm.gender as host_gender,
      (t.host_id = auth.uid()) as is_own,
      (t.host_id in (select fid from my_friends)) as is_friend,
      t.course_id,
      c.name as course_name,
      c.club,
      c.country,
      c.flag,
      t.tee_date,
      t.tee_time,
      t.open_spots,
      t.visibility,
      t.notify_friends,
      t.message,
      t.status,
      case
        when p_lat is null or p_lng is null or c.latitude is null or c.longitude is null then null
        else 6371 * 2 * asin(sqrt(
          power(sin(radians(c.latitude - p_lat) / 2), 2)
          + cos(radians(p_lat)) * cos(radians(c.latitude))
            * power(sin(radians(c.longitude - p_lng) / 2), 2)
        ))
      end as distance_km
    from public.tee_times t
    join public.courses c on c.id = t.course_id
    join public.profiles p on p.id = t.host_id
    left join lateral public.public_demographics(array[t.host_id]) dm on true
    where t.tee_date >= current_date
      and (t.host_id = auth.uid() or not coalesce(p.is_hidden, false))
      and (p_club is null or (c.club = p_club and c.country = p_country))
      and (p_scope <> 'friends' or t.host_id = auth.uid() or t.host_id in (select fid from my_friends))
  )
  select *
  from candidates r
  order by
    r.is_own desc,
    case when p_sort = 'near' then r.distance_km end asc nulls last,
    r.tee_date,
    r.tee_time
  limit least(greatest(p_limit, 1), 200);
$$;
revoke execute on function public.open_tee_times(double precision, double precision, text, text, text, text, int) from public, anon;
grant execute on function public.open_tee_times(double precision, double precision, text, text, text, text, int) to authenticated, service_role;

-- ── 6. Messaging: honour blocks + allow replies to tee-time posts ──────
-- New conversations were allowed with friends or with people who opted
-- into allow_messages_from_strangers. Add: the other person has an open
-- tee time the caller can see (RLS on tee_times applies inside this
-- subquery). And never across a block.
drop policy if exists "Participants manage their conversations" on public.conversations;

create policy "Participants manage their conversations"
  on public.conversations
  for all
  to authenticated
  using (auth.uid() = participant_1 or auth.uid() = participant_2)
  with check (
    (auth.uid() = participant_1 or auth.uid() = participant_2)
    and not public.blocked_with(case when auth.uid() = participant_1 then participant_2 else participant_1 end)
    and (
      exists (
        select 1 from public.friendships f
        where f.status = 'accepted'
          and ((f.user_id = participant_1 and f.friend_id = participant_2)
            or (f.user_id = participant_2 and f.friend_id = participant_1))
      )
      or exists (
        select 1 from public.profiles p
        where p.id = case when auth.uid() = participant_1 then participant_2 else participant_1 end
          and p.allow_messages_from_strangers = true
      )
      or exists (
        select 1 from public.tee_times t
        where t.host_id = case when auth.uid() = participant_1 then participant_2 else participant_1 end
          and t.status = 'open'
          and t.tee_date >= current_date
      )
    )
  );

drop policy if exists "Participants send messages as themselves" on public.messages;

create policy "Participants send messages as themselves"
  on public.messages
  for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
        and (c.participant_1 = auth.uid() or c.participant_2 = auth.uid())
        and not public.blocked_with(
          case when c.participant_1 = auth.uid() then c.participant_2 else c.participant_1 end
        )
    )
  );
