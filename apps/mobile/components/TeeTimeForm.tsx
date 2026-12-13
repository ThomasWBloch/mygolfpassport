import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@mygolfpassport/shared';

import Toggle from '@/components/Toggle';
import { isGenericCourseName } from '@/lib/course-display';
import { fetchCourseById, fetchNearbyCourses, searchCourses } from '@/lib/courses';
import { bodyFont, displayFont } from '@/lib/fonts';
import {
  RATE_LIMIT_COPY,
  TEE_TIMES_PUBLIC_ENABLED,
  TEE_TIME_MAX_DAYS_AHEAD,
  TEE_TIME_MAX_MESSAGE,
  acceptGuidelines,
  addDays,
  createTeeTime,
  fetchEditableTeeTime,
  fetchFriendsForAudience,
  fetchLastRoundLocation,
  fetchPosterContext,
  formatTeeDate,
  isRateLimitError,
  localToday,
  updateTeeTime,
  type EditableTeeTime,
  type TeeTimeCourse,
} from '@/lib/tee-times';

/**
 * Post or edit a tee time (docs/OPEN_TEE_TIMES_SPEC.md §4c, mockup "App ·
 * Post a tee time"). Same rules as web's TeeTimeForm (§3c): create goes
 * through create_tee_time() (post + selected friends in one transaction, so
 * the push reaches only them); edit updates the row, then
 * set_tee_time_audience(). RLS enforces profile, guidelines, 18+ for
 * "Everyone", the date window, ownership and friends-only audiences; a
 * trigger enforces the 5-per-24h rate limit.
 */

const GUIDELINES_URL = 'https://mygolfpassport.golf/legal/community-guidelines';

type Friend = { id: string; name: string };

export default function TeeTimeForm({
  userId,
  editId,
  prefillCourseId,
}: {
  userId: string;
  /** Set on the edit screen. */
  editId?: string;
  /** `?course=<id>` on the new-post screen (club page / course detail). */
  prefillCourseId?: string;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isEdit = !!editId;

  const today = useMemo(() => localToday(), []);
  const maxDate = useMemo(() => addDays(today, TEE_TIME_MAX_DAYS_AHEAD), [today]);

  // ── Loading what the form needs ─────────────────────────────────────────
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [isAdult, setIsAdult] = useState(false);
  const [guidelinesAccepted, setGuidelinesAccepted] = useState(true);
  const [initial, setInitial] = useState<EditableTeeTime | null>(null);

  // ── Form state ──────────────────────────────────────────────────────────
  const [course, setCourse] = useState<TeeTimeCourse | null>(null);
  const [picking, setPicking] = useState(false);
  const [teeDate, setTeeDate] = useState('');
  const [teeTime, setTeeTime] = useState('');
  const [spots, setSpots] = useState(2);
  const [visibility, setVisibility] = useState<'friends' | 'public'>('friends');
  const [notify, setNotify] = useState(true);
  const [message, setMessage] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [friendList, poster, editable, prefill] = await Promise.all([
          fetchFriendsForAudience(userId),
          fetchPosterContext(userId),
          editId ? fetchEditableTeeTime(editId, userId) : Promise.resolve(null),
          !editId && prefillCourseId ? fetchCourseById(prefillCourseId).catch(() => null) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        if (editId && !editable) {
          setLoadError('This post no longer exists.');
          return;
        }
        setFriends(friendList);
        setIsAdult(poster.isAdult);
        setGuidelinesAccepted(poster.guidelinesAccepted);
        setInitial(editable);

        if (editable) {
          setCourse(editable.course);
          setTeeDate(editable.teeDate);
          setTeeTime(editable.teeTime);
          setSpots(editable.openSpots);
          setVisibility(editable.visibility);
          setMessage(editable.message);
        } else {
          const c = prefill ? { id: prefill.id, name: prefill.name, club: prefill.club, country: prefill.country, flag: prefill.flag } : null;
          setCourse(c);
          setPicking(c == null);
          setVisibility(TEE_TIMES_PUBLIC_ENABLED && poster.isAdult ? 'public' : 'friends');
        }
        // Chosen friends: everyone, or the saved selection when editing.
        const saved = (editable?.audience ?? []).filter((id) => friendList.some((f) => f.id === id));
        setSelected(new Set(saved.length > 0 ? saved : friendList.map((f) => f.id)));
        setReady(true);
      } catch {
        if (!cancelled) setLoadError('Could not load the form. Please try again.');
      }
    })();
    return () => { cancelled = true; };
  }, [userId, editId, prefillCourseId]);

  const needsGuidelines = !isEdit && !guidelinesAccepted;
  const dateValid = !!teeDate && teeDate >= today && teeDate <= maxDate;
  const showFriendPicker = visibility === 'friends' && friends.length > 0;
  // All checked = all friends (no audience saved, so later friends see it too).
  const narrowed = showFriendPicker && selected.size < friends.length;
  const canSubmit =
    !!course && dateValid && !!teeTime && (!needsGuidelines || agreed) && !saving &&
    (visibility === 'friends' || isAdult) &&
    (!showFriendPicker || selected.size > 0);

  function toggleFriend(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (!canSubmit || !course) return;
    setSaving(true);
    setError('');

    if (needsGuidelines) {
      try {
        await acceptGuidelines(userId);
      } catch {
        setSaving(false);
        setError('Could not save your agreement to the Community Guidelines. Please try again.');
        return;
      }
    }

    const input = {
      courseId: course.id,
      teeDate,
      teeTime,
      openSpots: spots,
      visibility,
      message: message.trim() || null,
      audience: narrowed ? [...selected] : null,
    };

    try {
      if (isEdit && initial) await updateTeeTime(initial.id, input);
      else await createTeeTime({ ...input, notifyFriends: notify });
    } catch (err) {
      setSaving(false);
      setError(
        isRateLimitError(err)
          ? RATE_LIMIT_COPY
          : isEdit
            ? 'Could not save your changes. Please try again.'
            : 'Could not post your tee time. Please try again.'
      );
      return;
    }

    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/social?tab=teetimes');
  }

  // ── Summary line under the button ───────────────────────────────────────
  const summary = [
    visibility === 'public'
      ? 'Visible to everyone on MGP'
      : narrowed
        ? `Visible to ${selected.size} selected ${selected.size === 1 ? 'friend' : 'friends'}`
        : 'Visible to your friends only',
    !isEdit && notify ? (narrowed ? 'they get a push' : 'friends get a push') : null,
    dateValid ? `removed after ${formatTeeDate(teeDate)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const courseTitle = course ? course.club ?? course.name : '';
  const courseSub = course
    ? [course.club && course.club !== course.name && !isGenericCourseName(course.name) ? course.name : null, course.country]
        .filter(Boolean)
        .join(' · ')
    : '';

  // ── Render ──────────────────────────────────────────────────────────────
  const header = (
    <View
      style={{
        backgroundColor: colors.passport.cover,
        paddingTop: insets.top + 10,
        paddingHorizontal: 20,
        paddingBottom: 16,
        borderBottomWidth: 3,
        borderBottomColor: colors.accent.gold,
      }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => router.back()}
        hitSlop={12}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 6, paddingRight: 12 }}
      >
        <Ionicons name="chevron-back" size={18} color={colors.paper.cream} />
        <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.paper.cream }}>Back</Text>
      </Pressable>
      <Text className="uppercase" style={[eyebrow, { color: colors.accent.gold, marginTop: 8 }]}>
        {isEdit ? 'Edit post' : 'New post'}
      </Text>
      <Text style={{ fontFamily: displayFont.medium, fontSize: 28, color: colors.ink.inverse, lineHeight: 32, marginTop: 2 }}>
        {isEdit ? 'Edit tee time' : 'Post a tee time'}
      </Text>
      {!isEdit && (
        <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.paper.cream, opacity: 0.85, marginTop: 4, lineHeight: 19 }}>
          You&apos;ve booked it with the club – now find someone to play with.
        </Text>
      )}
    </View>
  );

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.paper.cream }}>
        {header}
        {loadError ? (
          <Text style={[errorText, { textAlign: 'center', marginTop: 32, paddingHorizontal: 20 }]}>{loadError}</Text>
        ) : (
          <ActivityIndicator color={colors.accent.gold} style={{ marginTop: 40 }} />
        )}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper.cream }}>
      {header}

      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 32 }}
      >
        {/* Course */}
        <View style={{ gap: 6 }}>
          <Text className="uppercase" style={eyebrow}>Course</Text>
          {picking ? (
            <CoursePicker
              userId={userId}
              onPick={(c) => { setCourse(c); setPicking(false); }}
              keepLabel={course ? `Keep ${courseTitle}` : null}
              onKeep={() => setPicking(false)}
            />
          ) : (
            course && (
              <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={[field, { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: displayFont.medium, fontSize: 18, color: colors.ink.primary }}>
                    {course.flag ? `${course.flag} ` : ''}{courseTitle}
                  </Text>
                  {courseSub.length > 0 && (
                    <Text style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary, marginTop: 2 }}>{courseSub}</Text>
                  )}
                </View>
                <Text style={{ fontFamily: bodyFont.semibold, fontSize: 13, color: colors.passport.cover, textDecorationLine: 'underline' }}>
                  Change
                </Text>
              </Pressable>
            )
          )}
        </View>

        {/* Date · time */}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text className="uppercase" style={eyebrow}>Date</Text>
            <Pressable accessibilityRole="button" onPress={() => setDateOpen(true)} style={[field, { justifyContent: 'center' }]}>
              <Text style={{ fontFamily: bodyFont.semibold, fontSize: 15, color: teeDate ? colors.ink.primary : colors.ink.tertiary }}>
                {teeDate ? formatTeeDate(teeDate) : 'Select date'}
              </Text>
            </Pressable>
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text className="uppercase" style={eyebrow}>Tee time</Text>
            <Pressable accessibilityRole="button" onPress={() => setTimeOpen(true)} style={[field, { justifyContent: 'center' }]}>
              <Text style={{ fontFamily: bodyFont.semibold, fontSize: 15, color: teeTime ? colors.ink.primary : colors.ink.tertiary }}>
                {teeTime || 'Select time'}
              </Text>
            </Pressable>
          </View>
        </View>
        {teeDate.length > 0 && !dateValid && (
          <Text style={[errorText, { marginTop: -10 }]}>Pick a date between today and {formatTeeDate(maxDate)}.</Text>
        )}

        {/* Open spots */}
        <View style={{ gap: 6 }}>
          <Text className="uppercase" style={eyebrow}>Open spots</Text>
          <View style={[field, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 0 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fewer spots"
              disabled={spots <= 1}
              onPress={() => setSpots((s) => Math.max(1, s - 1))}
              style={[stepper, { opacity: spots <= 1 ? 0.35 : 1 }]}
            >
              <Text style={stepperText}>−</Text>
            </Pressable>
            <View style={{ alignItems: 'center' }}>
              <Text style={{ fontFamily: displayFont.semibold, fontSize: 24, color: colors.ink.primary, lineHeight: 26 }}>{spots}</Text>
              <Text style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary }}>How many can join you</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More spots"
              disabled={spots >= 3}
              onPress={() => setSpots((s) => Math.min(3, s + 1))}
              style={[stepper, { opacity: spots >= 3 ? 0.35 : 1 }]}
            >
              <Text style={stepperText}>+</Text>
            </Pressable>
          </View>
        </View>

        {/* Who can see it — hidden while public posts are off (friends only) */}
        {TEE_TIMES_PUBLIC_ENABLED && (
          <View style={{ gap: 6 }}>
            <Text className="uppercase" style={eyebrow}>Who can see it</Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {([
                ['friends', 'Friends', 'Only your golf buddies'],
                ['public', 'Everyone', 'All golfers on MGP, friends included'],
              ] as const).map(([v, label, sub]) => {
                const active = visibility === v;
                const disabled = v === 'public' && !isAdult;
                return (
                  <Pressable
                    key={v}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled }}
                    disabled={disabled}
                    onPress={() => setVisibility(v)}
                    style={{
                      flex: 1,
                      minHeight: 66,
                      padding: 12,
                      gap: 4,
                      borderRadius: 6,
                      borderWidth: 1.5,
                      borderColor: active ? colors.passport.cover : colors.border.paperStrong,
                      backgroundColor: active ? colors.passport.cover : colors.paper.white,
                      opacity: disabled ? 0.5 : 1,
                    }}
                  >
                    <Text style={{ fontFamily: bodyFont.bold, fontSize: 14, color: active ? colors.ink.inverse : colors.ink.primary }}>{label}</Text>
                    <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: active ? colors.ink.inverse : colors.ink.secondary }}>{sub}</Text>
                  </Pressable>
                );
              })}
            </View>
            {!isAdult && (
              <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary, lineHeight: 19 }}>
                You need a birth year showing 18+ to post for everyone.{' '}
                <Text onPress={() => router.push('/edit-profile')} style={{ fontFamily: bodyFont.semibold, color: colors.passport.cover }}>
                  Add it in your profile
                </Text>
              </Text>
            )}
          </View>
        )}

        {/* Choose friends — narrows who sees the post and who gets the push */}
        {showFriendPicker && (
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text className="uppercase" style={eyebrow}>Choose friends</Text>
              <View style={{ flexDirection: 'row', gap: 14 }}>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setSelected(new Set(friends.map((f) => f.id)))}>
                  <Text style={textButton}>Select all</Text>
                </Pressable>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setSelected(new Set())}>
                  <Text style={textButton}>Clear</Text>
                </Pressable>
              </View>
            </View>
            <View style={[field, { paddingHorizontal: 0, paddingVertical: 4 }]}>
              <ScrollView style={{ maxHeight: 240 }} nestedScrollEnabled>
                {friends.map((f) => {
                  const checked = selected.has(f.id);
                  return (
                    <Pressable
                      key={f.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => toggleFriend(f.id)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 }}
                    >
                      <Checkbox checked={checked} />
                      <Text style={{ fontFamily: bodyFont.medium, fontSize: 15, color: colors.ink.primary }}>{f.name}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
            <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: selected.size === 0 ? colors.state.danger : colors.ink.tertiary }}>
              {selected.size === 0 ? 'Choose at least one friend.' : `${selected.size} of ${friends.length} selected`}
            </Text>
          </View>
        )}

        {/* Notify — create only; edits never re-notify */}
        {!isEdit && (
          <View style={[field, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.ink.primary }}>Notify my friends</Text>
              <Text style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary, marginTop: 2 }}>
                Sends them a push notification
              </Text>
            </View>
            <Toggle checked={notify} onChange={setNotify} />
          </View>
        )}

        {/* Message */}
        <View style={{ gap: 6 }}>
          <Text className="uppercase" style={eyebrow}>Message</Text>
          <TextInput
            value={message}
            onChangeText={setMessage}
            maxLength={TEE_TIME_MAX_MESSAGE}
            multiline
            style={[
              field,
              {
                minHeight: 90,
                paddingVertical: 12,
                fontFamily: bodyFont.regular,
                fontSize: 14,
                lineHeight: 20,
                color: colors.ink.primary,
                textAlignVertical: 'top',
              },
            ]}
          />
          <Text style={{ alignSelf: 'flex-end', fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary }}>
            {message.length}/{TEE_TIME_MAX_MESSAGE}
          </Text>
        </View>

        {/* Community guidelines — first post only */}
        {needsGuidelines && (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            onPress={() => setAgreed((a) => !a)}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}
          >
            <Checkbox checked={agreed} />
            <Text style={{ flex: 1, fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.primary, lineHeight: 20 }}>
              I agree to the{' '}
              <Text
                onPress={() => WebBrowser.openBrowserAsync(GUIDELINES_URL)}
                style={{ fontFamily: bodyFont.semibold, color: colors.passport.cover, textDecorationLine: 'underline' }}
              >
                Community Guidelines
              </Text>
            </Text>
          </Pressable>
        )}
      </KeyboardAwareScrollView>

      {/* Bottom bar */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: insets.bottom + 12,
          backgroundColor: colors.paper.white,
          borderTopWidth: 1,
          borderTopColor: colors.border.paper,
          gap: 8,
        }}
      >
        {error.length > 0 && <Text style={errorText}>{error}</Text>}
        <Pressable
          accessibilityRole="button"
          onPress={submit}
          disabled={!canSubmit}
          style={{
            minHeight: 50,
            borderRadius: 6,
            backgroundColor: colors.passport.cover,
            borderBottomWidth: 3,
            borderBottomColor: colors.accent.gold,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: canSubmit ? 1 : 0.55,
          }}
        >
          <Text style={{ fontFamily: bodyFont.bold, fontSize: 15, color: colors.ink.inverse }}>
            {saving ? (isEdit ? 'Saving…' : 'Posting…') : isEdit ? 'Save changes' : 'Post tee time'}
          </Text>
        </Pressable>
        <Text style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary, textAlign: 'center' }}>{summary}</Text>
      </View>

      <DateSheet
        visible={dateOpen}
        value={teeDate}
        today={today}
        onPick={(d) => { setTeeDate(d); setDateOpen(false); }}
        onClose={() => setDateOpen(false)}
      />
      <TimeSheet
        visible={timeOpen}
        value={teeTime}
        onPick={(t) => { setTeeTime(t); setTimeOpen(false); }}
        onClose={() => setTimeOpen(false)}
      />
    </View>
  );
}

// ── Course picker ─────────────────────────────────────────────────────────

type PickerRow = TeeTimeCourse & { distanceKm?: number };

function CoursePicker({
  userId,
  onPick,
  keepLabel,
  onKeep,
}: {
  userId: string;
  onPick: (c: TeeTimeCourse) => void;
  keepLabel: string | null;
  onKeep: () => void;
}) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [results, setResults] = useState<PickerRow[] | null>(null);
  const [nearby, setNearby] = useState<PickerRow[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (debounced.length < 2) { setResults(null); return; }
    let cancelled = false;
    setSearching(true);
    searchCourses(debounced)
      .then((rows) => { if (!cancelled) setResults(rows.slice(0, 40)); })
      .catch(() => { if (!cancelled) setResults([]); })
      .finally(() => { if (!cancelled) setSearching(false); });
    return () => { cancelled = true; };
  }, [debounced]);

  // Courses near you — played ones included (you can post at a home course).
  // Uses the permission the user already gave; never prompts from here.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let coords: { lat: number; lng: number } | null = null;
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status === 'granted') {
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        } else {
          coords = await fetchLastRoundLocation(userId);
        }
        if (!coords) { if (!cancelled) setNearby([]); return; }
        const rows = await fetchNearbyCourses(userId, coords.lat, coords.lng, 5, true);
        if (!cancelled) setNearby(rows);
      } catch {
        if (!cancelled) setNearby([]);
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  const list = results ?? nearby ?? [];
  const showingNearby = results == null;

  return (
    <View style={{ gap: 8 }}>
      <View style={[field, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
        <Ionicons name="search" size={16} color={colors.ink.tertiary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search course or club"
          placeholderTextColor={colors.ink.tertiary}
          autoCorrect={false}
          style={{ flex: 1, fontFamily: bodyFont.regular, fontSize: 15, color: colors.ink.primary, paddingVertical: 10 }}
        />
        {searching && <ActivityIndicator size="small" color={colors.accent.gold} />}
      </View>

      {showingNearby && nearby && nearby.length > 0 && (
        <Text className="uppercase" style={eyebrow}>Courses near you</Text>
      )}
      {showingNearby && nearby === null && (
        <Text className="uppercase" style={eyebrow}>Looking around you…</Text>
      )}
      {!showingNearby && !searching && list.length === 0 && (
        <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary }}>No courses found.</Text>
      )}

      {list.length > 0 && (
        <View style={{ backgroundColor: colors.paper.white, borderWidth: 1, borderColor: colors.border.paper, borderRadius: 8, overflow: 'hidden' }}>
          {list.map((c, i) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              onPress={() => onPick({ id: c.id, name: c.name, club: c.club, country: c.country, flag: c.flag })}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                padding: 12,
                borderBottomWidth: i < list.length - 1 ? 1 : 0,
                borderBottomColor: colors.border.paperFaint,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontFamily: displayFont.medium, fontSize: 15, color: colors.ink.primary }}>
                  {c.flag ? `${c.flag} ` : ''}{c.club ?? c.name}
                </Text>
                {c.club && c.club !== c.name && (
                  <Text numberOfLines={1} style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary, marginTop: 2 }}>
                    {c.name}
                  </Text>
                )}
              </View>
              {c.distanceKm != null && (
                <Text style={{ fontFamily: bodyFont.bold, fontSize: 11, color: colors.ink.secondary }}>{c.distanceKm} km</Text>
              )}
              <Text style={{ fontFamily: bodyFont.semibold, fontSize: 13, color: colors.passport.cover }}>Select</Text>
            </Pressable>
          ))}
        </View>
      )}

      {keepLabel && (
        <Pressable accessibilityRole="button" onPress={onKeep} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
          <Text style={textButton}>{keepLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

// ── Date + time sheets (PlayedDatePicker's bottom-sheet + chip-grid pattern) ──

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(15, 37, 25, 0.4)' }} onPress={onClose} />
        <View
          style={{
            backgroundColor: colors.paper.cream,
            maxHeight: '80%',
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            padding: 18,
            paddingBottom: 28,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text style={{ fontFamily: displayFont.medium, fontSize: 20, color: colors.ink.primary }}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
              <Text style={{ fontSize: 22, color: colors.ink.tertiary, lineHeight: 22 }}>×</Text>
            </Pressable>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}

function Chip({ label, active, onPress, width }: { label: string; active: boolean; onPress: () => void; width: `${number}%` }) {
  return (
    <View style={{ width, padding: 3 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={onPress}
        style={{
          minHeight: 44,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 6,
          borderWidth: 1,
          borderColor: active ? colors.passport.cover : colors.border.paper,
          backgroundColor: active ? colors.passport.cover : colors.paper.white,
        }}
      >
        <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: active ? colors.ink.inverse : colors.ink.primary }}>{label}</Text>
      </Pressable>
    </View>
  );
}

function DateSheet({
  visible,
  value,
  today,
  onPick,
  onClose,
}: {
  visible: boolean;
  value: string;
  today: string;
  onPick: (d: string) => void;
  onClose: () => void;
}) {
  const days = useMemo(
    () => Array.from({ length: TEE_TIME_MAX_DAYS_AHEAD + 1 }, (_, i) => addDays(today, i)),
    [today]
  );
  return (
    <Sheet visible={visible} title="Date" onClose={onClose}>
      <ScrollView>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {days.map((d, i) => (
            <Chip
              key={d}
              width="33.33%"
              label={i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : formatTeeDate(d)}
              active={d === value}
              onPress={() => onPick(d)}
            />
          ))}
        </View>
      </ScrollView>
    </Sheet>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const pad = (n: number) => String(n).padStart(2, '0');

function TimeSheet({
  visible,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  value: string;
  onPick: (t: string) => void;
  onClose: () => void;
}) {
  const [hour, setHour] = useState<number | null>(null);

  // Each opening starts at the hour step, with the current value marked.
  useEffect(() => {
    if (visible) setHour(null);
  }, [visible]);

  const currentHour = value ? Number(value.slice(0, 2)) : null;
  const currentMinute = value ? Number(value.slice(3, 5)) : null;

  return (
    <Sheet visible={visible} title={hour == null ? 'Tee time · hour' : `Tee time · ${pad(hour)}:__`} onClose={onClose}>
      {hour != null && (
        <Pressable onPress={() => setHour(null)} hitSlop={10} style={{ alignSelf: 'flex-start', marginBottom: 8 }}>
          <Text className="uppercase" style={{ color: colors.ink.tertiary, fontFamily: bodyFont.semibold, fontSize: 11, letterSpacing: 1.5 }}>
            ← Back
          </Text>
        </Pressable>
      )}
      <ScrollView>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {hour == null
            ? HOURS.map((h) => (
                <Chip key={h} width="25%" label={pad(h)} active={h === currentHour} onPress={() => setHour(h)} />
              ))
            : MINUTES.map((m) => (
                <Chip
                  key={m}
                  width="16.66%"
                  label={pad(m)}
                  active={hour === currentHour && m === currentMinute}
                  onPress={() => onPick(`${pad(hour)}:${pad(m)}`)}
                />
              ))}
        </View>
      </ScrollView>
    </Sheet>
  );
}

function Checkbox({ checked }: { checked: boolean }) {
  return (
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: checked ? colors.passport.cover : colors.border.paperStrong,
        backgroundColor: checked ? colors.passport.cover : colors.paper.white,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {checked && <Ionicons name="checkmark" size={14} color={colors.ink.inverse} />}
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────

const eyebrow = {
  fontFamily: bodyFont.bold,
  fontSize: 10,
  letterSpacing: 1.5,
  color: colors.ink.tertiary,
} as const;

const field = {
  minHeight: 46,
  paddingHorizontal: 12,
  backgroundColor: colors.paper.white,
  borderWidth: 1,
  borderColor: colors.border.paperStrong,
  borderRadius: 6,
} as const;

const stepper = {
  width: 48,
  height: 48,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

const stepperText = {
  fontSize: 22,
  color: colors.passport.cover,
  fontFamily: bodyFont.semibold,
} as const;

const textButton = {
  fontFamily: bodyFont.semibold,
  fontSize: 13,
  color: colors.passport.cover,
  textDecorationLine: 'underline',
} as const;

const errorText = {
  fontFamily: bodyFont.regular,
  fontSize: 13,
  color: colors.state.danger,
} as const;
