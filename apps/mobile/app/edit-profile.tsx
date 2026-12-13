import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import * as WebBrowser from 'expo-web-browser';
import { colors } from '@mygolfpassport/shared';

import BackHeader from '@/components/BackHeader';
import Toggle from '@/components/Toggle';
import { useAuth } from '@/lib/auth-context';
import { searchClubs, type ClubResult } from '@/lib/courses';
import { COUNTRY_OPTIONS } from '@/lib/countries';
import { bodyFont } from '@/lib/fonts';
import {
  DEFAULT_PROFILE_DETAILS,
  deleteAccount,
  fetchProfile,
  fetchProfileDetails,
  saveProfileDetails,
  updateProfile,
  updateProfileField,
  type Profile,
  type ProfileDetails,
} from '@/lib/profile';
import { TEE_TIMES_PUBLIC_ENABLED } from '@/lib/tee-times';

const GENDER_OPTIONS: { value: NonNullable<ProfileDetails['gender']>; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
  { value: 'undisclosed', label: 'Prefer not to say' },
];

// Birth year: current year − 10 … current year − 100 (same range as web).
const CURRENT_YEAR = new Date().getFullYear();
const BIRTH_YEAR_OPTIONS: number[] = [];
for (let y = CURRENT_YEAR - 10; y >= CURRENT_YEAR - 100; y--) BIRTH_YEAR_OPTIONS.push(y);

type PrivacyField =
  | 'is_public'
  | 'show_ratings_public'
  | 'allow_messages_from_strangers'
  | 'show_in_search'
  | 'show_course_count'
  | 'hide_from_feeds'
  | 'push_enabled';

// `subField` rows only matter (and only render) when `is_public` is on —
// they're sub-settings of the public profile, not independent toggles.
// Keeping them permanently visible was making this list read as 7 flat,
// equally-weighted options when 2 of them are meaningless most of the time.
const PRIVACY_ROWS: { field: PrivacyField; label: string; sub: string; subField?: boolean }[] = [
  {
    field: 'is_public',
    label: 'Public profile',
    sub: 'Share your passport on a public page — no login needed to view it',
  },
  {
    field: 'show_ratings_public',
    label: 'Show my ratings and reviews publicly',
    sub: 'Shown on your public profile page',
    subField: true,
  },
  {
    field: 'show_course_count',
    label: 'Show my course count publicly',
    sub: "Shown on your public profile page",
    subField: true,
  },
  {
    field: 'allow_messages_from_strangers',
    label: "Allow messages from people I'm not friends with",
    sub: 'Off by default — only friends can message you unless you turn this on',
  },
  {
    field: 'show_in_search',
    label: 'Show me in search results',
    sub: 'Others can find you via search',
  },
  {
    field: 'hide_from_feeds',
    label: "Hide my activity from friends' feeds",
    sub: "New rounds, badges and connections won't appear in others' home feeds",
  },
  {
    field: 'push_enabled',
    label: 'Allow push notifications',
    sub: 'Friend requests, messages, and daily activity from your friends',
  },
];

const ABOUT_ROWS: { label: string; url: string }[] = [
  { label: 'Privacy policy', url: 'https://mygolfpassport.golf/legal/privacy' },
  // Beta testers send bug reports and screenshots here (forwards to Thomas via
  // Cloudflare Email Routing). hello@ has no inbox, so don't use it.
  {
    label: 'Send feedback or screenshots',
    url: 'mailto:feedback@mygolfpassport.golf?subject=My%20Golf%20Passport%20feedback',
  },
];

export default function EditProfileScreen() {
  const { session, signOut } = useAuth();
  const userId = session?.user.id;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadError, setLoadError] = useState('');

  const [fullName, setFullName] = useState('');
  const [handicap, setHandicap] = useState('');
  const [homeClub, setHomeClub] = useState('');
  const [homeCountry, setHomeCountry] = useState('');

  const [countryQuery, setCountryQuery] = useState('');
  const [countryOpen, setCountryOpen] = useState(false);

  const [clubOpen, setClubOpen] = useState(false);
  const [clubResults, setClubResults] = useState<ClubResult[]>([]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // About you (profile_details) — saved on each change, like web.
  const [details, setDetails] = useState<ProfileDetails>(DEFAULT_PROFILE_DETAILS);
  const [birthYearOpen, setBirthYearOpen] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  // Brief "Saved ✓" after each auto-save, so it's clear these fields don't
  // need the "Save changes" button above.
  // savedTick restarts the 2 s timer when several changes land in a row.
  const [detailsSaved, setDetailsSaved] = useState(false);
  const [savedTick, setSavedTick] = useState(0);
  useEffect(() => {
    if (!detailsSaved) return;
    const t = setTimeout(() => setDetailsSaved(false), 2000);
    return () => clearTimeout(t);
  }, [detailsSaved, savedTick]);

  useEffect(() => {
    if (!userId) return;
    fetchProfileDetails(userId)
      .then(setDetails)
      .catch(() => {
        // Non-fatal: the section still renders with defaults; saving upserts.
      });
  }, [userId]);

  async function changeDetail(patch: Partial<ProfileDetails>) {
    if (!userId) return;
    const previous = details;
    setDetails({ ...details, ...patch });
    setDetailsError('');
    setDetailsSaved(false);
    try {
      await saveProfileDetails(userId, patch);
      setDetailsSaved(true);
      setSavedTick((n) => n + 1);
    } catch (err) {
      setDetails(previous);
      setDetailsError(err instanceof Error ? err.message : 'Could not save.');
    }
  }

  useEffect(() => {
    if (!userId) return;
    fetchProfile(userId)
      .then((p) => {
        setProfile(p);
        setFullName(p?.full_name ?? '');
        setHandicap(p?.handicap != null ? String(p.handicap) : '');
        setHomeClub(p?.home_club ?? '');
        setHomeCountry(p?.home_country ?? '');
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Failed to load profile.'));
  }, [userId]);

  // Debounced club search
  useEffect(() => {
    if (!clubOpen) return;
    let cancelled = false;
    const t = setTimeout(() => {
      searchClubs(homeClub, homeCountry || null)
        .then((results) => { if (!cancelled) setClubResults(results); })
        .catch(() => { if (!cancelled) setClubResults([]); });
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [homeClub, homeCountry, clubOpen]);

  const filteredCountries = countryQuery.trim().length > 0
    ? COUNTRY_OPTIONS.filter((c) => c.label.toLowerCase().includes(countryQuery.trim().toLowerCase())).slice(0, 8)
    : [];

  async function handleSave() {
    if (!userId) return;
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      await updateProfile(userId, {
        full_name: fullName.trim() || null,
        handicap: handicap !== '' ? parseFloat(handicap) : null,
        home_club: homeClub.trim() || null,
        home_country: homeCountry || null,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(field: PrivacyField, value: boolean) {
    if (!userId || !profile) return;
    setProfile({ ...profile, [field]: value });
    try {
      await updateProfileField(userId, field, value);
    } catch {
      // Revert on failure
      setProfile((prev) => (prev ? { ...prev, [field]: !value } : prev));
    }
  }

  function confirmDeleteAccount() {
    Alert.alert(
      'Delete your account?',
      'Your passport, every logged round, badges, friends and messages will be permanently deleted. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              // On success the local session is cleared, and the auth gate in
              // app/_layout.tsx swaps to the sign-in screens by itself.
              await deleteAccount();
            } catch (err) {
              setDeleting(false);
              Alert.alert('Could not delete account', err instanceof Error ? err.message : 'Please try again.');
            }
          },
        },
      ]
    );
  }

  if (!userId) return null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper.cream }}>
      <BackHeader label="Edit profile" />

      {!profile && !loadError && (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.accent.gold} />
        </View>
      )}

      {loadError.length > 0 && (
        <Text style={{ color: colors.state.danger, fontFamily: bodyFont.regular, padding: 16 }}>{loadError}</Text>
      )}

      {profile && (
        <ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
          <SectionHeader>Editable profile</SectionHeader>
          <Card>
            <Field label="Full name">
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                placeholder="Your name"
                style={inputStyle}
                placeholderTextColor={colors.ink.tertiary}
              />
            </Field>

            <Field label="Home country">
              <TextInput
                value={countryOpen ? countryQuery : homeCountry}
                onChangeText={(v) => { setCountryQuery(v); setCountryOpen(true); }}
                onFocus={() => { setCountryQuery(''); setCountryOpen(true); }}
                placeholder="Search country…"
                style={inputStyle}
                placeholderTextColor={colors.ink.tertiary}
                autoCapitalize="none"
              />
              {countryOpen && filteredCountries.length > 0 && (
                <View style={dropdownStyle}>
                  {filteredCountries.map((c) => (
                    <Pressable
                      key={c.value}
                      onPress={() => { setHomeCountry(c.value); setCountryOpen(false); setCountryQuery(''); }}
                      style={dropdownRowStyle}
                    >
                      <Text style={{ fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.primary }}>
                        {c.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
              {countryOpen && (
                <Pressable onPress={() => setCountryOpen(false)} style={{ marginTop: 6 }}>
                  <Text style={{ fontFamily: bodyFont.semibold, fontSize: 12, color: colors.accent.goldDark }}>
                    Done
                  </Text>
                </Pressable>
              )}
            </Field>

            <Field label="Home club">
              <TextInput
                value={homeClub}
                onChangeText={(v) => { setHomeClub(v); setClubOpen(true); }}
                onFocus={() => setClubOpen(true)}
                placeholder="Search club…"
                style={inputStyle}
                placeholderTextColor={colors.ink.tertiary}
                autoCapitalize="none"
              />
              {clubOpen && clubResults.length > 0 && (
                <View style={dropdownStyle}>
                  {clubResults.map((c) => (
                    <Pressable
                      key={c.club}
                      onPress={() => { setHomeClub(c.club); setClubOpen(false); }}
                      style={dropdownRowStyle}
                    >
                      <Text style={{ fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.primary }}>
                        {c.flag ? `${c.flag} ` : ''}{c.club}
                        {c.country ? <Text style={{ color: colors.ink.tertiary }}>{'  ' + c.country}</Text> : null}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
              {clubOpen && (
                <Pressable onPress={() => setClubOpen(false)} style={{ marginTop: 6 }}>
                  <Text style={{ fontFamily: bodyFont.semibold, fontSize: 12, color: colors.accent.goldDark }}>
                    Done
                  </Text>
                </Pressable>
              )}
            </Field>

            <Field label="Handicap" last>
              <TextInput
                value={handicap}
                onChangeText={setHandicap}
                placeholder="e.g. 12.4"
                keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric'}
                style={inputStyle}
                placeholderTextColor={colors.ink.tertiary}
              />
            </Field>

            <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: colors.border.paperFaint }}>
              {saveError.length > 0 && (
                <Text style={{ color: colors.state.danger, fontFamily: bodyFont.regular, fontSize: 13, marginBottom: 8 }}>
                  {saveError}
                </Text>
              )}
              {saved && (
                <Text
                  className="uppercase"
                  style={{ color: colors.state.success, fontFamily: bodyFont.semibold, fontSize: 12, letterSpacing: 1.5, marginBottom: 8 }}
                >
                  ✓ Saved
                </Text>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={handleSave}
                disabled={saving}
                style={{
                  backgroundColor: colors.passport.cover,
                  borderRadius: 10,
                  paddingVertical: 13,
                  alignItems: 'center',
                  opacity: saving ? 0.7 : 1,
                }}
              >
                {saving ? (
                  <ActivityIndicator color={colors.ink.inverse} />
                ) : (
                  <Text className="uppercase" style={{ color: colors.ink.inverse, fontFamily: bodyFont.bold, fontSize: 13, letterSpacing: 1.5 }}>
                    Save changes
                  </Text>
                )}
              </Pressable>
            </View>
          </Card>

          <SectionHeader style={{ marginTop: 24 }}>About you</SectionHeader>
          <Card>
            <View style={{
              flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
              padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border.paperFaint,
            }}>
              <Text style={{ flex: 1, fontFamily: bodyFont.regular, fontSize: 13, lineHeight: 18, color: colors.ink.tertiary }}>
                {TEE_TIMES_PUBLIC_ENABLED
                  ? 'Optional. Changes save automatically. You need a birth year showing 18+ to see and post tee times for everyone.'
                  : 'Optional. Changes save automatically.'}
              </Text>
              {detailsSaved && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={{ fontFamily: bodyFont.semibold, fontSize: 13, lineHeight: 18, color: colors.state.success }}
                >
                  Saved ✓
                </Text>
              )}
            </View>

            <Field label="Birth year">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Birth year, ${details.birth_year ?? 'not set'}`}
                onPress={() => setBirthYearOpen((o) => !o)}
                style={[inputStyle, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
              >
                <Text style={{ fontFamily: bodyFont.regular, fontSize: 15, color: details.birth_year ? colors.ink.primary : colors.ink.tertiary }}>
                  {details.birth_year ?? 'Not set'}
                </Text>
                <Text style={{ color: colors.ink.tertiary, fontSize: 12 }}>{birthYearOpen ? '▲' : '▼'}</Text>
              </Pressable>
              {birthYearOpen && (
                <ScrollView style={dropdownStyle} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                  {[null, ...BIRTH_YEAR_OPTIONS].map((y) => {
                    const active = details.birth_year === y;
                    return (
                      <Pressable
                        key={y ?? 'none'}
                        onPress={() => { setBirthYearOpen(false); changeDetail({ birth_year: y }); }}
                        style={[dropdownRowStyle, active && { backgroundColor: colors.paper.creamWarm }]}
                      >
                        <Text style={{ fontFamily: active ? bodyFont.semibold : bodyFont.regular, fontSize: 14, color: colors.ink.primary }}>
                          {y ?? 'Not set'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </Field>

            <Field label="Gender">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[{ value: null, label: 'Not set' }, ...GENDER_OPTIONS].map((g) => {
                  const active = details.gender === g.value;
                  return (
                    <Pressable
                      key={g.value ?? 'none'}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      onPress={() => changeDetail({ gender: g.value })}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 16,
                        borderWidth: 1,
                        borderColor: active ? colors.passport.cover : colors.border.paper,
                        backgroundColor: active ? colors.passport.cover : colors.paper.creamWarm,
                      }}
                    >
                      <Text style={{ fontFamily: bodyFont.semibold, fontSize: 13, color: active ? colors.ink.inverse : colors.ink.primary }}>
                        {g.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Field>

            {[
              {
                key: 'show_age_gender' as const,
                label: 'Show age & gender on my profile and tee times',
                checked: details.show_age_gender,
              },
              {
                key: 'tee_time_push' as const,
                label: 'Push me when friends post a tee time',
                checked: details.tee_time_push,
              },
            ].map((row, i, arr) => (
              <View
                key={row.key}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: 14,
                  borderBottomWidth: i < arr.length - 1 ? 1 : 0,
                  borderBottomColor: colors.border.paperFaint,
                }}
              >
                <Text style={{ flex: 1, fontFamily: bodyFont.semibold, fontSize: 15, color: colors.ink.primary }}>
                  {row.label}
                </Text>
                <Toggle checked={row.checked} onChange={(v) => changeDetail({ [row.key]: v })} />
              </View>
            ))}

            {detailsError.length > 0 && (
              <Text style={{
                fontFamily: bodyFont.regular, fontSize: 13, color: colors.state.danger,
                padding: 14, borderTopWidth: 1, borderTopColor: colors.border.paperFaint,
              }}>
                {detailsError}
              </Text>
            )}
          </Card>

          <SectionHeader style={{ marginTop: 24 }}>Privacy &amp; social</SectionHeader>
          <Card>
            {PRIVACY_ROWS
              .filter((row) => !row.subField || profile.is_public)
              .map((row, i, visibleRows) => (
                <View
                  key={row.field}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: 14,
                    paddingLeft: row.subField ? 28 : 14,
                    borderBottomWidth: i < visibleRows.length - 1 ? 1 : 0,
                    borderBottomColor: colors.border.paperFaint,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: bodyFont.semibold, fontSize: row.subField ? 14 : 15, color: colors.ink.primary }}>
                      {row.label}
                    </Text>
                    <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary, marginTop: 2 }}>
                      {row.sub}
                    </Text>
                  </View>
                  <Toggle checked={!!profile[row.field]} onChange={(v) => handleToggle(row.field, v)} />
                </View>
              ))}
          </Card>

          <SectionHeader style={{ marginTop: 24 }}>About</SectionHeader>
          <Card>
            {ABOUT_ROWS.map((row, i) => (
              <Pressable
                key={row.label}
                accessibilityRole="link"
                onPress={() => {
                  if (row.url.startsWith('mailto:')) {
                    // No mail app configured → openURL rejects; nothing useful to show.
                    Linking.openURL(row.url).catch(() => {});
                  } else {
                    WebBrowser.openBrowserAsync(row.url);
                  }
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 14,
                  borderBottomWidth: i < ABOUT_ROWS.length - 1 ? 1 : 0,
                  borderBottomColor: colors.border.paperFaint,
                }}
              >
                <Text style={{ fontFamily: bodyFont.semibold, fontSize: 15, color: colors.ink.primary }}>
                  {row.label}
                </Text>
                <Text style={{ color: colors.ink.tertiary, fontSize: 16 }}>›</Text>
              </Pressable>
            ))}
          </Card>

          <Pressable
            accessibilityRole="button"
            onPress={() => signOut()}
            style={{
              borderWidth: 1,
              borderColor: colors.border.paperStrong,
              borderRadius: 10,
              paddingVertical: 13,
              alignItems: 'center',
              marginTop: 24,
            }}
          >
            <Text style={{ color: colors.state.danger, fontFamily: bodyFont.semibold, fontSize: 14 }}>
              Sign out
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={confirmDeleteAccount}
            disabled={deleting}
            hitSlop={8}
            style={{ alignItems: 'center', marginTop: 18, opacity: deleting ? 0.5 : 1 }}
          >
            {deleting ? (
              <ActivityIndicator color={colors.state.danger} />
            ) : (
              <Text style={{ color: colors.state.danger, fontFamily: bodyFont.regular, fontSize: 13, textDecorationLine: 'underline' }}>
                Delete account
              </Text>
            )}
          </Pressable>

          <Text
            style={{
              textAlign: 'center',
              color: colors.ink.tertiary,
              fontFamily: bodyFont.regular,
              fontSize: 11,
              marginTop: 16,
            }}
          >
            {`v${Constants.expoConfig?.version ?? '?'} · ${
              Updates.isEmbeddedLaunch
                ? 'embedded build (no OTA update loaded)'
                : `update ${Updates.createdAt ? Updates.createdAt.toISOString().replace('T', ' ').slice(0, 16) : Updates.updateId}`
            } · ${Updates.channel ?? 'no channel'}`}
          </Text>
        </ScrollView>
      )}
    </View>
  );
}

function SectionHeader({ children, style }: { children: React.ReactNode; style?: object }) {
  return (
    <Text
      className="uppercase"
      style={[
        { fontFamily: bodyFont.semibold, fontSize: 11, letterSpacing: 2, color: colors.ink.tertiary, marginBottom: 10 },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        backgroundColor: colors.paper.white,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border.paper,
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  );
}

function Field({ label, children, last }: { label: string; children: React.ReactNode; last?: boolean }) {
  return (
    <View style={{ padding: 16, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border.paperFaint }}>
      <Text
        className="uppercase"
        style={{ fontFamily: bodyFont.semibold, fontSize: 10, letterSpacing: 1.5, color: colors.ink.tertiary, marginBottom: 6 }}
      >
        {label}
      </Text>
      {children}
    </View>
  );
}

const inputStyle = {
  borderWidth: 1,
  borderColor: colors.border.paper,
  borderRadius: 8,
  paddingHorizontal: 12,
  paddingVertical: 9,
  fontFamily: bodyFont.regular,
  fontSize: 15,
  color: colors.ink.primary,
  backgroundColor: colors.paper.creamWarm,
};

const dropdownStyle = {
  marginTop: 6,
  borderWidth: 1,
  borderColor: colors.border.paper,
  borderRadius: 8,
  backgroundColor: colors.paper.white,
  maxHeight: 220,
  overflow: 'hidden' as const,
};

const dropdownRowStyle = {
  paddingHorizontal: 12,
  paddingVertical: 10,
  borderBottomWidth: 1,
  borderBottomColor: colors.border.paperFaint,
};
