-- Open tee times: pick which friends see a post.
-- Spec: docs/OPEN_TEE_TIMES_SPEC.md (§1 "Visibility per post", §2 tee_time_audience).
--
-- A "friends" post with no audience rows = all friends (as before).
-- A "friends" post WITH audience rows = only those friends see it and only
-- they get the push. "Everyone" posts ignore the audience.
--
-- Builds on 20261213_open_tee_times.sql. Replaces:
--   · policy "Tee times: read visible"  (friend branch now honours the audience)
--   · function private.notify_tee_time_posted() (push only to the audience)
--   · trigger tee_times_notify_friends (now DEFERRED, so it sees audience rows
--     inserted later in the same transaction by create_tee_time())

-- ── 1. tee_time_audience ───────────────────────────────────────────────
create table public.tee_time_audience (
  tee_time_id uuid not null references public.tee_times(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tee_time_id, user_id)
);
create index tee_time_audience_user_idx on public.tee_time_audience (user_id);

grant select, insert, delete on public.tee_time_audience to authenticated;
grant select, insert, update, delete on public.tee_time_audience to service_role;
alter table public.tee_time_audience enable row level security;

-- Caller-only helpers. SECURITY DEFINER so RLS on tee_times and
-- tee_time_audience can reference each other without recursion; both only
-- ever answer about auth.uid().
create or replace function public.i_host_tee_time(p_tee_time uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.tee_times t
    where t.id = p_tee_time and t.host_id = auth.uid()
  );
$$;

-- True when the post has no audience (= all friends) or the caller is in it.
create or replace function public.tee_time_audience_allows_me(p_tee_time uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select not exists (
           select 1 from public.tee_time_audience a where a.tee_time_id = p_tee_time
         )
      or exists (
           select 1 from public.tee_time_audience a
           where a.tee_time_id = p_tee_time and a.user_id = auth.uid()
         );
$$;

revoke execute on function public.i_host_tee_time(uuid) from public, anon;
revoke execute on function public.tee_time_audience_allows_me(uuid) from public, anon;
grant execute on function public.i_host_tee_time(uuid) to authenticated, service_role;
grant execute on function public.tee_time_audience_allows_me(uuid) to authenticated, service_role;

-- Only the host reads or changes the audience of their own post, and can
-- only add accepted friends.
create policy "Audience: host reads" on public.tee_time_audience
  for select to authenticated
  using (public.i_host_tee_time(tee_time_id));

create policy "Audience: host adds friends" on public.tee_time_audience
  for insert to authenticated
  with check (
    public.i_host_tee_time(tee_time_id)
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.user_id = auth.uid() and f.friend_id = tee_time_audience.user_id)
          or (f.friend_id = auth.uid() and f.user_id = tee_time_audience.user_id))
    )
  );

create policy "Audience: host removes" on public.tee_time_audience
  for delete to authenticated
  using (public.i_host_tee_time(tee_time_id));

-- ── 2. tee_times read policy: friend branch honours the audience ───────
drop policy if exists "Tee times: read visible" on public.tee_times;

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
        (
          exists (
            select 1 from public.friendships f
            where f.status = 'accepted'
              and ((f.user_id = auth.uid() and f.friend_id = tee_times.host_id)
                or (f.friend_id = auth.uid() and f.user_id = tee_times.host_id))
          )
          and (visibility = 'public' or public.tee_time_audience_allows_me(tee_times.id))
        )
        or (visibility = 'public' and public.i_am_adult())
      )
    )
  );

-- ── 3. Push only to the audience; fire at commit ───────────────────────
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
    )
    -- Selected friends only, when the host picked an audience.
    and (
      new.visibility <> 'friends'
      or not exists (select 1 from public.tee_time_audience a where a.tee_time_id = new.id)
      or exists (select 1 from public.tee_time_audience a where a.tee_time_id = new.id and a.user_id = x.fid)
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

-- Deferred to commit so it sees the audience rows create_tee_time() adds
-- after the tee_times insert. Still INSERT-only: edits never re-notify.
drop trigger if exists tee_times_notify_friends on public.tee_times;

create constraint trigger tee_times_notify_friends
  after insert on public.tee_times
  deferrable initially deferred
  for each row execute function private.notify_tee_time_posted();

-- ── 4. RPCs: create with audience in one transaction; replace audience ─
-- SECURITY INVOKER: tee_times / tee_time_audience RLS and the rate-limit
-- trigger apply exactly as for a direct insert.
create or replace function public.create_tee_time(
  p_course_id uuid,
  p_tee_date date,
  p_tee_time time,
  p_open_spots int,
  p_visibility text,
  p_notify_friends boolean,
  p_message text default null,
  p_audience uuid[] default null
)
returns uuid
language plpgsql security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.tee_times
    (host_id, course_id, tee_date, tee_time, open_spots, visibility, notify_friends, message)
  values
    (auth.uid(), p_course_id, p_tee_date, p_tee_time, p_open_spots, p_visibility, p_notify_friends, p_message)
  returning id into v_id;

  if p_visibility = 'friends' and coalesce(cardinality(p_audience), 0) > 0 then
    insert into public.tee_time_audience (tee_time_id, user_id)
    select distinct v_id, u from unnest(p_audience) as u;
  end if;

  return v_id;
end;
$$;

-- Replace a post's audience (empty/null = all friends). Ignored for
-- "Everyone" posts, whose audience is always cleared.
create or replace function public.set_tee_time_audience(
  p_tee_time_id uuid,
  p_audience uuid[]
)
returns void
language plpgsql security invoker
set search_path = public
as $$
begin
  if not public.i_host_tee_time(p_tee_time_id) then
    raise exception 'not_your_tee_time';
  end if;

  delete from public.tee_time_audience where tee_time_id = p_tee_time_id;

  if coalesce(cardinality(p_audience), 0) > 0
     and exists (select 1 from public.tee_times t where t.id = p_tee_time_id and t.visibility = 'friends') then
    insert into public.tee_time_audience (tee_time_id, user_id)
    select distinct p_tee_time_id, u from unnest(p_audience) as u;
  end if;
end;
$$;

revoke execute on function public.create_tee_time(uuid, date, time, int, text, boolean, text, uuid[]) from public, anon;
revoke execute on function public.set_tee_time_audience(uuid, uuid[]) from public, anon;
grant execute on function public.create_tee_time(uuid, date, time, int, text, boolean, text, uuid[]) to authenticated, service_role;
grant execute on function public.set_tee_time_audience(uuid, uuid[]) to authenticated, service_role;
