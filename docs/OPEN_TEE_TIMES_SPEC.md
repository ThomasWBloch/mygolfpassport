# Open tee times — build spec

Status: **approved for build** (Thomas, 2026-12-13). Mockups: https://claude.ai/artifact/5eEzshuymrQs1hEPNUZvhy
DB migrations: `supabase/migrations/20261213_open_tee_times.sql`,
`supabase/migrations/20261213120000_tee_time_audience.sql` (selected friends)

This file is the source of truth for the feature. Every Claude Code prompt
for this feature points here — read the section it names before writing code.

---

## 1. What it is

A golfer who has **already booked** a tee time with the club (outside MGP)
posts it in MGP so others can join: "12:40 at Ishøj, Sun 6 Dec, 2 spots open,
come play with me". Others reply through the existing chat. MGP never books,
never holds spots and never confirms anything — it is a notice board.

### Locked decisions

| Topic | Decision |
|---|---|
| Booking | None. Everything is agreed outside the app. |
| Who can see the overview | Only logged-in users with a finished profile (web proxy + RLS). |
| Visibility per post | `friends` or `public` ("Everyone"). Public includes friends. A `friends` post can be narrowed to **selected friends** (checkboxes); only they see it. No selection = all friends. |
| Launch | **Friends only.** "Everyone" is built (DB + UI) but hidden behind `TEE_TIMES_PUBLIC_ENABLED = false` (web `lib/tee-times.ts`; mobile gets the same flag). No Everyone option, no Friends/Everyone filter, club page shows friends' posts only. |
| Push | Optional "Notify my friends" when posting. Only on create, never on edit. With selected friends, only they get the push. |
| Replies | "Message [first name]" opens the existing 1:1 chat. No join/accept flow. |
| Spots | Structured field, 1–3. |
| Closing | Host can close (and reopen) or delete a post. Past dates disappear automatically. |
| Age | `birth_year`, optional in the profile. Shown as a bracket (`40s`), never exact. |
| Gender | Optional: Male / Female / Other / Prefer not to say. |
| Age + gender visibility | Hidden by default. If the user turns "Show age & gender" on, it shows on their profile and on their tee-time cards. |
| Minors | Public posts require 18+: to **see** or **create** an "Everyone" post the user must have a birth year showing 18+. Friends-only posts work for everyone. |
| Blocking | Covers tee times **and** messages, both directions. |
| Reporting | Report a tee time, a user or a message. Founders get a push. |
| Guidelines | Short Community Guidelines page; accepted once (checkbox) before the first post. |
| Rate limit | Max 5 new posts per user per 24 h (DB trigger). |
| Premium | Not gated. Decision deferred. |
| Copy | All UI copy in English. Posts are free text in the user's own language. |

Action verb: **Post** ("Post a tee time", "Post tee time"). New verb track,
outside STAMP / LOG / ADD.

---

## 2. Data model (already in the migration — do not recreate)

### `public.tee_times`
`id, host_id → profiles, course_id → courses, tee_date date, tee_time time,
open_spots 1–3, visibility 'friends'|'public', notify_friends bool,
message ≤280, status 'open'|'closed', created_at, updated_at`

- Store **local wall-clock** date and time at the course. No time zones.
- RLS does the visibility rules (section 1). Clients never filter for safety,
  only for UX.
- Insert fails if: no profile, guidelines not accepted, public post by a
  non-adult, date outside today…today+60, or rate limit hit
  (`tee_time_rate_limit` error).

### `public.tee_time_audience` (selected friends)
`tee_time_id → tee_times, user_id → profiles` — the friends a `friends`
post is limited to. No rows = all friends. Ignored for `public` posts.
- Only the host reads/writes it, and only accepted friends can be added (RLS).
- Write through the RPCs, not the table:
  - `create_tee_time(p_course_id, p_tee_date, p_tee_time, p_open_spots,
    p_visibility, p_notify_friends, p_message, p_audience uuid[])` → new id.
    Inserts post + audience in one transaction, so the push (fired at
    commit) reaches only the selected friends.
  - `set_tee_time_audience(p_tee_time_id, p_audience uuid[])` → replaces
    the audience on edit (empty/null = all friends; always cleared for
    `public` posts).

### `public.profile_details` (one row per user, created on first save)
`user_id, birth_year, gender, show_age_gender (default false),
tee_time_push (default true), guidelines_accepted_at`

- Separate from `profiles` on purpose: `profiles` is readable by all
  logged-in users, so private fields can't live there.
- Users read/write only their own row. Others see age/gender only via
  `public_demographics()`.
- Write with `upsert` on `user_id`.

### `public.user_blocks`
`blocker_id, blocked_id` — own rows only. Effects (all enforced in DB):
- No tee-time posts visible either way.
- No new conversations, no new messages either way (existing history stays
  readable).
- No tee-time push from a blocked user.

### `public.content_reports`
`reporter_id, target_type 'tee_time'|'user'|'message', target_id,
reported_user_id, reason 'spam'|'offensive'|'harassment'|'unsafe'|'other',
details ≤500` — insert own only; unique per reporter + target. A reported
tee time disappears for the reporter immediately (RLS).

### Functions (callable by `authenticated`)
- `open_tee_times(p_lat, p_lng, p_scope 'all'|'friends', p_sort 'near'|'soon', p_club, p_country, p_limit)`
  → the list for the overview and club pages. Own posts first. Includes
  `host_name, host_avatar_url, host_handicap, host_age_bracket, host_gender,
  is_own, is_friend, course_name, club, country, flag, distance_km`.
  `distance_km` is null when no location is given.
- `public_demographics(uuid[])` → age bracket + gender for users who show them.
- `i_am_adult()`, `i_accepted_guidelines()`, `i_have_profile()`, `blocked_with(uuid)` — caller-only helpers.

### Messaging change
A user may now start a conversation with someone who has an open tee time
the user can see, even if that person hasn't enabled
`allow_messages_from_strangers`. Blocks override everything.

### Push
Trigger sends `data = { type: 'tee_time', tee_time_id }`. Reports send
`{ type: 'content_report' }` to the founders.

---

## 3. Website (apps/web)

Login is already enforced by `src/proxy.ts` (unauthenticated → `/welcome`,
no full_name → onboarding). **Do not add any tee-time route to
`isPublicPage`.** `/legal/community-guidelines` is public automatically
(`/legal/` prefix).

### 3a. Profile edit (`components/ProfileEditClient.tsx`)
New section "About you" (optional):
- Birth year (select, current year − 100 … current year − 10, plus empty)
- Gender (Male / Female / Other / Prefer not to say, plus empty)
- Toggle "Show age & gender on my profile and tee times" (default off)
- Toggle "Push me when friends post a tee time" (default on) — next to the
  existing push setting
- Helper text: "Optional. You need a birth year showing 18+ to see and post
  tee times for everyone."
Read/write `profile_details` (upsert).

### 3b. Social → Tee times subtab (`app/social/page.tsx`)
- Add `teetimes` to the `Tab` type, `VALID` set and `SubTabs` (label
  "Tee times"), new server/client view `SocialTeeTimesView.tsx`.
- Layout as mockup "Web · Open tee times": header + "+ Post a tee time",
  filter row (Friends / Everyone, Nearest / Soonest), cards in a responsive
  grid, map panel beside the list on wide screens (simple Mapbox static or
  the existing map component; pins numbered to match cards; may be skipped
  in v1 if it adds risk — list first).
- Location: browser geolocation using the `navigator.permissions.query`
  pattern (granted → auto, prompt → button "Use my location", denied → fall
  back to the coordinates of the user's most recently played course; none →
  sort by soonest).
- Own posts first, with Edit / Close post (or Reopen) / Delete.
- Other cards: date stamp, club (+ course name if the club has several),
  time, distance, host avatar + name + HCP (+ age bracket/gender if shown),
  Friend tag, message, "N spot(s) open", "Message [first name]", and an
  overflow menu: Report post · Block [name].
- Not 18+ and no birth year: Everyone tab shows an inline notice "Add your
  birth year in your profile to see tee times from everyone" with a link to
  profile edit. Friends tab still works.
- Empty state: "No open tee times near you yet. Post yours — friends get a
  notification."
- Footer note: "Posts disappear automatically after the tee time."

### 3c. Post / edit (`/tee-times/new`, `/tee-times/[id]/edit`)
As mockup "Web · Post a tee time dialog" (a page or modal, whichever fits
existing patterns):
- Course picker (reuse the existing course search used by /log), date,
  time, open spots 1–3 (stepper), Who can see it (Friends / Everyone),
  "Notify my friends" switch (default on), message textarea (280, counter).
- With Friends selected: a list of the user's friends with checkboxes, all
  checked by default, plus "Select all" / "Clear". Unchecking narrows who
  sees the post and who gets the push. At least one must be checked to post.
  All checked = all friends (no audience saved, so friends added later also
  see it). Hidden when Everyone is selected. Label: "Choose friends".
- Create via `create_tee_time(...)`; on edit update the row, then
  `set_tee_time_audience(...)`.
- `?course=<id>` pre-fills the course (used from the club page).
- Everyone disabled with explanation if not 18+.
- First post: checkbox "I agree to the Community Guidelines" (link) →
  writes `profile_details.guidelines_accepted_at`. Not shown again after.
- Summary under the button: "Visible to … · friends get a push · removed
  after <date>". With a selection: "Visible to N selected friends · they get
  a push · removed after <date>".
- Errors: rate limit → "You've posted 5 tee times in the last 24 hours. Try
  again later."
- After post → back to the overview.

### 3d. Club page (`app/clubs/[country]/[club]/page.tsx`)
Section "Open tee times" with count badge, placed **above** the existing
member/golfer sections (mockup "Web · Club page", right column on desktop).
Data: `open_tee_times(p_club, p_country, p_sort => 'soon', p_limit => 5)`.
Rows: date stamp, time, host, spots, message excerpt, "Message [name]".
Buttons: "+ Post a tee time here" (`/tee-times/new?course=<first course id>`)
and "All open tee times →" (`/social?tab=teetimes`). Hidden entirely when
empty **except** the post button (show a one-line "No open tee times here
yet" + button).

### 3e. Block & report elsewhere
- Public profile `/profile/[user_id]`: overflow → Report user · Block user /
  Unblock user.
- Message thread `/messages/[conversation_id]`: overflow → Report ·
  Block. When blocked: composer replaced by "You can't message this person."
- Report dialog: reasons (Spam, Offensive, Harassment, Unsafe, Other) +
  optional details (500). Confirmation: "Thanks — we'll review this within
  24 hours."
- Block confirmation: "Block [name]? You won't see each other's tee times
  and can't message each other." Unblock lives on their profile.

### 3f. Legal
- New page `/legal/community-guidelines`: short, plain English. No
  harassment, hate, sexual content, spam or ads; tee-time posts must be
  real; meet in public at the club; report anything unsafe; we remove
  content and ban accounts that break the rules; contact email.
- Update `/legal/privacy`: new data (birth year, gender — optional, why,
  who sees it), tee-time posts (content, visibility, auto-expiry),
  blocks/reports, location used only on device to sort by distance (not
  stored).

---

## 4. Mobile app (apps/mobile)

### 4a. Edit profile (`app/edit-profile.tsx`)
Same fields and copy as 3a.

### 4b. Social → Tee times subtab (`app/(tabs)/social.tsx`)
- Add `teetimes` to `SubTab`, `TABS` (label "Tee times"), `VALID_TABS`;
  new `components/social/TeeTimesSubtab.tsx`. Data access in a new
  `lib/tee-times.ts` (RPC + insert/update/delete + reports + blocks).
- Layout as mockup "App · Open tee times" (cards, filters, own post first
  with Edit / Close post / Reopen).
- Location with `expo-location` (already installed): ask only when the
  subtab opens; denied → fallback as on web.
- "Message [name]" → find-or-create conversation (same logic as
  `SendMessageButton`) → open thread.
- Overflow (…) on cards → Report post · Block [name].

### 4c. Post / edit screen (`app/tee-times/new.tsx`, `app/tee-times/[id].tsx`)
As mockup "App · Post a tee time"; same rules as 3c. Native date/time
pickers (reuse `PlayedDatePicker` patterns).

### 4d. Club page (`app/clubs/[country]/[club].tsx`)
Section as mockup "App · Club page section", same data/rules as 3d.

### 4e. Push tap routing
There is no notification-tap handler yet. Add one (root `_layout.tsx`,
`Notifications.addNotificationResponseReceivedListener` +
`getLastNotificationResponseAsync` for cold start):
`data.type === 'tee_time'` → `/(tabs)/social?tab=teetimes`. Leave other
types as today (open app).

### 4f. Block & report elsewhere
Public profile and message thread, same as 3e.

---

## 5. Manual checklist (Thomas — not code)

- [ ] App Store Connect → App Privacy: add "Other User Content" (tee-time
      posts, messages), "Other Data" or demographics as Apple lists them
      (birth year, gender — optional), linked to identity, not used for
      tracking.
- [ ] App Store age rating questionnaire: answer yes to user-generated
      content and messaging between users.
- [ ] App Review notes: explain report (… menu), block, guidelines
      acceptance, 18+ rule for public posts, and that reports reach the
      founders by push and are handled within 24 h.
- [ ] Google Play → Data safety: same data types.
- [ ] Keep an eye on `content_reports` (status `new`) — act within 24 h.

---

## 6. Build order (one Claude Code prompt = one commit)

1. DB migration applied (done from chat) + commit this spec and the
   migration file.
2. Web: profile fields (3a) + community guidelines page + privacy update (3f).
3. Web: Tee times subtab, list only (3b without map) + post/edit (3c).
4. Web: club page section (3d).
5. Web: block & report on profile and messages (3e).
6. Mobile: edit profile (4a).
7. Mobile: Tee times subtab + post/edit (4b, 4c).
8. Mobile: club page section (4d) + push tap routing (4e).
9. Mobile: block & report on profile and messages (4f).
10. Optional: web map panel (3b).

Each step: implement → `npm run build`/typecheck for the touched app →
stage + show diff → stop for Thomas's review before commit.
