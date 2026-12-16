-- Open tee times: comments on a post.
--
-- Everyone who can see a post (tee_times RLS decides: the host, their
-- friends or the chosen audience) can read and write its comments. Nobody
-- else. Comments go with the post (on delete cascade).
--
--   · You delete your own comment; the host deletes any on their post.
--   · No editing.
--   · Comments from someone you've blocked (or who blocked you), or that
--     you reported, are hidden from you.
--   · Push to the host and everyone who commented before, minus the author,
--     blocked pairs and anyone with tee_time_push off.
--   · Max 30 comments per user per hour.

-- ── 1. Table ───────────────────────────────────────────────────────────
create table public.tee_time_comments (
  id uuid primary key default gen_random_uuid(),
  tee_time_id uuid not null references public.tee_times(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index tee_time_comments_post_idx on public.tee_time_comments (tee_time_id, created_at);
create index tee_time_comments_author_idx on public.tee_time_comments (author_id);

-- Data API grants. No update grant: comments can't be edited.
grant select, insert, delete on public.tee_time_comments to authenticated;
grant select, insert, update, delete on public.tee_time_comments to service_role;
alter table public.tee_time_comments enable row level security;

-- Reports can now point at a comment.
alter table public.content_reports drop constraint content_reports_target_type_check;
alter table public.content_reports add constraint content_reports_target_type_check
  check (target_type in ('tee_time', 'user', 'message', 'tee_time_comment'));

-- ── 2. RLS ─────────────────────────────────────────────────────────────
-- The sub-select on tee_times runs with the caller's own RLS, so "can see
-- the post" means exactly what the tee_times read policy says.
create policy "Comments: read on visible posts" on public.tee_time_comments
  for select to authenticated
  using (
    exists (select 1 from public.tee_times t where t.id = tee_time_comments.tee_time_id)
    and (author_id = auth.uid() or not public.blocked_with(author_id))
    and not exists (
      select 1 from public.content_reports r
      where r.reporter_id = auth.uid()
        and r.target_type = 'tee_time_comment'
        and r.target_id = tee_time_comments.id
    )
  );

create policy "Comments: write on visible posts" on public.tee_time_comments
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.i_accepted_guidelines()
    and exists (select 1 from public.tee_times t where t.id = tee_time_comments.tee_time_id)
  );

create policy "Comments: author or host deletes" on public.tee_time_comments
  for delete to authenticated
  using (author_id = auth.uid() or public.i_host_tee_time(tee_time_id));

-- ── 3. Rate limit ──────────────────────────────────────────────────────
create or replace function private.tee_time_comments_rate_limit()
returns trigger
language plpgsql security definer
set search_path = public
as $function$
begin
  if (
    select count(*) from public.tee_time_comments c
    where c.author_id = new.author_id
      and c.created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception 'tee_time_comment_rate_limit'
      using hint = 'Max 30 comments per hour';
  end if;
  return new;
end;
$function$;
revoke execute on function private.tee_time_comments_rate_limit() from public, anon, authenticated;

create trigger tee_time_comments_rate_limit
  before insert on public.tee_time_comments
  for each row execute function private.tee_time_comments_rate_limit();

-- ── 4. Push ────────────────────────────────────────────────────────────
-- Host: "<name> commented on your tee time". Earlier commenters:
-- "<name> commented on <host>'s tee time". Tapping opens the post (same
-- 'tee_time' payload type the post push uses, plus comment = true).
create or replace function private.notify_tee_time_comment()
returns trigger
language plpgsql security definer
set search_path = public
as $function$
declare
  v_post public.tee_times%rowtype;
  v_author text;
  v_host text;
  v_place text;
  v_body text;
  v_others uuid[];
  v_data jsonb;
begin
  select * into v_post from public.tee_times where id = new.tee_time_id;
  if not found then
    return new;
  end if;

  select coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'Someone') into v_author
  from public.profiles where id = new.author_id;
  select coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'a friend') into v_host
  from public.profiles where id = v_post.host_id;
  select coalesce(club, name) into v_place
  from public.courses where id = v_post.course_id;

  v_body := v_place || ' · ' || to_char(v_post.tee_date, 'Dy FMDD Mon') || ', '
    || to_char(v_post.tee_time, 'HH24:MI') || ' — '
    || case when char_length(new.body) > 80 then left(new.body, 80) || '…' else new.body end;
  v_data := jsonb_build_object('type', 'tee_time', 'tee_time_id', v_post.id, 'comment', true);

  -- Host
  if v_post.host_id <> new.author_id
     and not exists (
       select 1 from public.user_blocks b
       where (b.blocker_id = v_post.host_id and b.blocked_id = new.author_id)
          or (b.blocker_id = new.author_id and b.blocked_id = v_post.host_id)
     )
     and not exists (
       select 1 from public.profile_details d
       where d.user_id = v_post.host_id and d.tee_time_push = false
     )
  then
    perform private.notify_push(
      array[v_post.host_id],
      v_author || ' commented on your tee time',
      v_body,
      v_data
    );
  end if;

  -- Earlier commenters
  select array_agg(distinct c.author_id) into v_others
  from public.tee_time_comments c
  where c.tee_time_id = new.tee_time_id
    and c.id <> new.id
    and c.author_id <> new.author_id
    and c.author_id <> v_post.host_id
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = c.author_id and b.blocked_id = new.author_id)
         or (b.blocker_id = new.author_id and b.blocked_id = c.author_id)
    )
    and not exists (
      select 1 from public.profile_details d
      where d.user_id = c.author_id and d.tee_time_push = false
    );

  if v_others is not null and array_length(v_others, 1) > 0 then
    perform private.notify_push(
      v_others,
      v_author || ' commented on ' || v_host || '''s tee time',
      v_body,
      v_data
    );
  end if;

  return new;
end;
$function$;
revoke execute on function private.notify_tee_time_comment() from public, anon, authenticated;

create trigger tee_time_comments_notify
  after insert on public.tee_time_comments
  for each row execute function private.notify_tee_time_comment();
