-- Step A of the profiles column lock-down (pre App Store).
-- Owner-only view of the caller's own profile row, including the private
-- columns (referral_code, marketing_opt_in, push_enabled, settings, ...).
-- Step B (later migration) revokes cross-user SELECT on those columns in
-- public.profiles; client code reads them from here instead.
--
-- Security definer view on purpose (default security_invoker = false): after
-- step B, authenticated can no longer select the private columns on the base
-- table, so the view must read as its owner. It is filtered to auth.uid(),
-- so it never exposes anyone else's row.

create or replace view public.my_profile as
select
  p.id,
  p.full_name,
  p.avatar_url,
  p.handicap,
  p.home_club,
  p.home_country,
  p.referral_code,
  p.is_public,
  p.show_ratings_public,
  p.allow_messages_from_strangers,
  p.allow_round_requests_friends,
  p.allow_round_requests_strangers,
  p.show_in_search,
  p.show_course_count,
  p.hide_from_feeds,
  p.push_enabled,
  p.marketing_opt_in,
  p.marketing_opt_in_at,
  p.is_hidden,
  p.level,
  p.total_xp,
  p.created_at
from public.profiles p
where p.id = auth.uid();

-- Single-table view = auto-updatable in Postgres. Supabase's auto-grant would
-- otherwise add INSERT/UPDATE/DELETE on top of a narrow grant, so revoke all
-- first and grant SELECT only (see 2026-08-10 public_profiles incident).
revoke all on public.my_profile from public, anon, authenticated;
grant select on public.my_profile to authenticated;
grant select on public.my_profile to service_role;
