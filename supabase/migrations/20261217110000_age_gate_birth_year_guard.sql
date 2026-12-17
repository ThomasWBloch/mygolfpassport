-- Age gate, step 1 (DB, non-breaking): minimum age 16 + birth year lock.
--
-- * profile_details.birth_year can never be set to an age under 16
--   (raises 'under_16'; the apps then show the "you must be 16+" screen and
--   delete the account).
-- * Once set, birth_year can't be changed or cleared by the user
--   (raises 'birth_year_locked'), so a 16-17 year old can't edit their way
--   out of the minor restrictions. Corrections go through us (service_role /
--   SQL editor, which this trigger lets through).
-- * public.is_minor(uuid): true when the user is under 18 OR has no birth
--   year yet (unknown = treated as minor). Internal helper for the step-4
--   messaging/public-profile restrictions; NOT executable by app users,
--   since it would reveal another user's age bracket.
--
-- Age is year-only (current year - birth year), same rule as i_am_adult().

create or replace function public.profile_details_guard_birth_year()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Our own maintenance (service_role, postgres) may correct anything.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and old.birth_year is not null
     and new.birth_year is distinct from old.birth_year then
    raise exception 'birth_year_locked'
      using errcode = 'P0001',
            hint = 'Birth year can only be changed by contacting support.';
  end if;

  if new.birth_year is not null
     and extract(year from current_date)::int - new.birth_year < 16 then
    raise exception 'under_16'
      using errcode = 'P0001',
            hint = 'My Golf Passport is for people aged 16 and over.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_details_guard_birth_year on public.profile_details;
create trigger profile_details_guard_birth_year
  before insert or update on public.profile_details
  for each row execute function public.profile_details_guard_birth_year();

revoke execute on function public.profile_details_guard_birth_year() from public, anon, authenticated;

create or replace function public.is_minor(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.profile_details d
    where d.user_id = p_user
      and d.birth_year is not null
      and extract(year from current_date)::int - d.birth_year >= 18
  );
$$;

revoke execute on function public.is_minor(uuid) from public, anon, authenticated;
grant execute on function public.is_minor(uuid) to service_role;
