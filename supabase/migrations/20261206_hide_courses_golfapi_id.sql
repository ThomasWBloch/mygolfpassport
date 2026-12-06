-- Hide courses.golfapi_id from the Data API (anon + authenticated).
-- It's an internal import/dedup key that reveals the data's origin; no app
-- or web code reads it. Done with column-level grants: revoke table-wide
-- SELECT, then grant SELECT on every other column.
--
-- NOTE: a column added to courses later is NOT readable by clients until it
-- is added to the grant list below (in a new migration).
-- service_role keeps full access (scripts, edge functions).

revoke select on public.courses from anon, authenticated;

grant select (
  id, name, club, country, flag, is_major, created_at, latitude, longitude,
  holes, founded_year, par, website, phone, address, is_combo,
  name_normalized, club_normalized, is_displayed, email, state
) on public.courses to anon, authenticated;
