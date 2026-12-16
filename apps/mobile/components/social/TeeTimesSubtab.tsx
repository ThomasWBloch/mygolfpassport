import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@mygolfpassport/shared';

import Avatar from '@/components/Avatar';
import BlockConfirmSheet from '@/components/BlockConfirmSheet';
import ReportSheet from '@/components/ReportSheet';
import TeeTimeComments from '@/components/TeeTimeComments';
import { useAuth } from '@/lib/auth-context';
import { isGenericCourseName } from '@/lib/course-display';
import { bodyFont, displayFont } from '@/lib/fonts';
import { findOrCreateConversation } from '@/lib/messages';
import {
  TEE_TIMES_PUBLIC_ENABLED,
  deleteTeeTime,
  demographicsLabel,
  fetchLastRoundLocation,
  fetchOpenTeeTimes,
  firstName,
  formatTeeDate,
  formatTeeTime,
  setTeeTimeStatus,
  spotsLabel,
  teeDateStamp,
  type Scope,
  type Sort,
  type TeeTimeRow,
} from '@/lib/tee-times';

type Coords = { lat: number; lng: number; source: 'device' | 'fallback'; label?: string };
type LocState = 'checking' | 'ready';

/**
 * Social → Tee times (docs/OPEN_TEE_TIMES_SPEC.md §4b, mockup "App · Open
 * tee times"). Mirrors web's TeeTimesClient: own posts first (Edit / Close
 * post / Reopen / Delete), then others' cards with Message + overflow
 * (Report post · Block [name]). Visibility is enforced by open_tee_times().
 */
export default function TeeTimesSubtab() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const router = useRouter();

  // Friends-only while public posts are switched off (TEE_TIMES_PUBLIC_ENABLED).
  const [scope, setScope] = useState<Scope>(TEE_TIMES_PUBLIC_ENABLED ? 'all' : 'friends');
  const [sort, setSort] = useState<Sort>('near');
  const [locState, setLocState] = useState<LocState>('checking');
  const [coords, setCoords] = useState<Coords | null>(null);

  const [items, setItems] = useState<TeeTimeRow[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [messagingId, setMessagingId] = useState<string | null>(null);
  const [messageError, setMessageError] = useState<{ id: string; text: string } | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [reporting, setReporting] = useState<TeeTimeRow | null>(null);
  const [blocking, setBlocking] = useState<TeeTimeRow | null>(null);

  // ── Location: asked only when this subtab opens ─────────────────────────
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      let next: Coords | null = null;
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          next = { lat: pos.coords.latitude, lng: pos.coords.longitude, source: 'device' };
        }
      } catch {
        // Location unavailable — fall through to the last-round fallback.
      }
      if (!next) {
        try {
          const fb = await fetchLastRoundLocation(userId);
          if (fb) next = { lat: fb.lat, lng: fb.lng, source: 'fallback', label: fb.label };
        } catch {
          // No fallback either — the list sorts by soonest.
        }
      }
      if (cancelled) return;
      setCoords(next);
      setLocState('ready');
    })();
    return () => { cancelled = true; };
  }, [userId]);

  // No coordinates at all → distance sorting is impossible, sort by soonest.
  const effectiveSort: Sort = coords ? sort : 'soon';

  // ── Data ────────────────────────────────────────────────────────────────
  const requestId = useRef(0);
  useEffect(() => {
    if (!userId || locState === 'checking') return;
    const id = ++requestId.current;
    setLoadError('');
    fetchOpenTeeTimes({ lat: coords?.lat ?? null, lng: coords?.lng ?? null, scope, sort: effectiveSort })
      .then((rows) => { if (id === requestId.current) setItems(rows); })
      .catch(() => {
        if (id !== requestId.current) return;
        setLoadError('Could not load tee times. Please try again.');
        setItems([]);
      })
      .finally(() => { if (id === requestId.current) setRefreshing(false); });
  }, [userId, locState, coords, scope, effectiveSort, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // Coming back from the post/edit screen or a message thread → refresh.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) { firstFocus.current = false; return; }
      reload();
    }, [reload])
  );

  // ── Own-post actions ────────────────────────────────────────────────────
  async function changeStatus(t: TeeTimeRow, status: 'open' | 'closed') {
    setBusyId(t.id);
    setActionError('');
    try {
      await setTeeTimeStatus(t.id, status);
      reload();
    } catch {
      setActionError('Could not update your post. Please try again.');
    } finally {
      setBusyId(null);
    }
  }

  function confirmDelete(t: TeeTimeRow) {
    Alert.alert('Delete this post?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusyId(t.id);
          setActionError('');
          try {
            await deleteTeeTime(t.id);
            reload();
          } catch {
            setActionError('Could not delete your post. Please try again.');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  }

  // ── Message host ────────────────────────────────────────────────────────
  async function messageHost(t: TeeTimeRow) {
    if (!userId || messagingId) return;
    setMessagingId(t.id);
    setMessageError(null);
    try {
      const conversationId = await findOrCreateConversation(userId, t.host_id);
      router.push(`/messages/${conversationId}?from=messages`);
    } catch {
      setMessageError({ id: t.id, text: 'Could not open a conversation.' });
    } finally {
      setMessagingId(null);
    }
  }

  if (!userId) return null;

  const own = (items ?? []).filter((t) => t.is_own);
  const others = (items ?? []).filter((t) => !t.is_own);
  const loading = items === null;

  const locationLine =
    coords?.source === 'device'
      ? 'Sorted from your location'
      : coords?.source === 'fallback' && coords.label
        ? `Near ${coords.label} · your last round`
        : null;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 14 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); reload(); }}
            tintColor={colors.accent.gold}
          />
        }
      >
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text className="uppercase" style={eyebrow}>Social · Tee times</Text>
            <Text style={{ fontFamily: displayFont.medium, fontSize: 28, color: colors.ink.primary, lineHeight: 32 }}>
              Open tee times
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/tee-times/new')}
            style={{
              backgroundColor: colors.passport.cover,
              borderRadius: 6,
              borderBottomWidth: 3,
              borderBottomColor: colors.accent.gold,
              paddingHorizontal: 14,
              minHeight: 42,
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontFamily: bodyFont.bold, fontSize: 14, color: colors.ink.inverse }}>+ Post</Text>
          </Pressable>
        </View>

        {/* Filters */}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            paddingVertical: 10,
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderColor: colors.border.paper,
          }}
        >
          {TEE_TIMES_PUBLIC_ENABLED && (
            <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: colors.border.paperStrong, borderRadius: 4, overflow: 'hidden' }}>
              {([['friends', 'Friends'], ['all', 'Everyone']] as const).map(([v, label]) => (
                <Pressable
                  key={v}
                  accessibilityRole="button"
                  accessibilityState={{ selected: scope === v }}
                  onPress={() => setScope(v)}
                  style={{ paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', backgroundColor: scope === v ? colors.passport.cover : 'transparent' }}
                >
                  <Text style={{ fontFamily: bodyFont.semibold, fontSize: 13, color: scope === v ? colors.ink.inverse : colors.passport.cover }}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {([['near', 'Nearest'], ['soon', 'Soonest']] as const).map(([v, label]) => {
              const active = effectiveSort === v;
              const disabled = v === 'near' && !coords;
              return (
                <Pressable
                  key={v}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled }}
                  disabled={disabled}
                  onPress={() => setSort(v)}
                  style={{
                    paddingHorizontal: 12,
                    minHeight: 34,
                    justifyContent: 'center',
                    borderRadius: 4,
                    borderWidth: 1,
                    borderColor: active ? colors.accent.gold : 'transparent',
                    backgroundColor: active ? colors.paper.creamCool : 'transparent',
                    opacity: disabled ? 0.45 : 1,
                  }}
                >
                  <Text style={{ fontFamily: bodyFont.semibold, fontSize: 13, color: active ? colors.ink.primary : colors.ink.tertiary }}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {locationLine && (
            <Text style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary }}>{locationLine}</Text>
          )}
        </View>

        {actionError.length > 0 && <Text style={errorText}>{actionError}</Text>}
        {loadError.length > 0 && <Text style={errorText}>{loadError}</Text>}

        {loading && <ActivityIndicator color={colors.accent.gold} style={{ marginTop: 24 }} />}

        {/* Own posts */}
        {own.map((t) => {
          const closed = t.status === 'closed';
          const busy = busyId === t.id;
          return (
            <View
              key={t.id}
              style={{
                backgroundColor: colors.paper.white,
                borderWidth: 1.5,
                borderColor: colors.accent.gold,
                borderRadius: 8,
                padding: 14,
                gap: 6,
                opacity: closed ? 0.8 : 1,
              }}
            >
              <Text className="uppercase" style={eyebrow}>
                Your post · {t.visibility === 'public' ? 'Everyone' : 'Friends'}
                {t.notify_friends ? ' · friends notified' : ''}
                {closed ? ' · closed' : ''}
              </Text>
              <Text style={{ fontFamily: displayFont.medium, fontSize: 19, color: colors.ink.primary }}>
                {t.club ?? t.course_name} · {formatTeeDate(t.tee_date)} · {formatTeeTime(t.tee_time)}
              </Text>
              {t.message ? (
                <Text style={{ fontFamily: bodyFont.regular, fontStyle: 'italic', fontSize: 14, color: colors.ink.secondary }}>
                  “{t.message}”
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <SpotsChip n={t.open_spots} />
                <View style={{ flex: 1 }} />
                <ActionButton label="Edit" onPress={() => router.push(`/tee-times/${t.id}`)} />
                <ActionButton
                  label={closed ? 'Reopen' : 'Close post'}
                  filled
                  disabled={busy}
                  onPress={() => changeStatus(t, closed ? 'open' : 'closed')}
                />
                <ActionButton label="Delete" danger disabled={busy} onPress={() => confirmDelete(t)} />
              </View>
              <TeeTimeComments teeTimeId={t.id} hostId={t.host_id} userId={userId} />
            </View>
          );
        })}

        {!loading && !loadError && others.length > 0 && (
          <Text className="uppercase" style={eyebrow}>
            {others.length} open tee {others.length === 1 ? 'time' : 'times'} · {effectiveSort === 'near' ? 'nearest first' : 'soonest first'}
          </Text>
        )}

        {!loading && !loadError && others.length === 0 && (
          <View
            style={{
              backgroundColor: colors.paper.white,
              borderWidth: 1,
              borderColor: colors.border.paper,
              borderRadius: 8,
              paddingVertical: 24,
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.secondary, textAlign: 'center', lineHeight: 21 }}>
              No open tee times near you yet. Post yours — friends get a notification.
            </Text>
          </View>
        )}

        {/* Others' posts */}
        {others.map((t) => {
          const stamp = teeDateStamp(t.tee_date);
          const name = t.host_name?.trim() || 'Golfer';
          const first = firstName(t.host_name);
          const showCourse = !!t.club && t.club !== t.course_name && !isGenericCourseName(t.course_name);
          const demo = demographicsLabel(t.host_age_bracket, t.host_gender);
          return (
            <View
              key={t.id}
              style={{
                backgroundColor: colors.paper.white,
                borderWidth: 1,
                borderColor: colors.border.paper,
                borderRadius: 8,
                padding: 14,
                gap: 10,
                shadowColor: colors.passport.cover,
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.08,
                shadowRadius: 6,
                elevation: 1,
              }}
            >
              <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
                {/* Passport-style date stamp */}
                <View
                  accessible={false}
                  style={{
                    width: 54,
                    height: 64,
                    marginTop: 2,
                    borderWidth: 2,
                    borderColor: colors.passport.cover,
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: [{ rotate: '-4deg' }],
                  }}
                >
                  <Text className="uppercase" style={stampSmall}>{stamp.day}</Text>
                  <Text style={{ fontFamily: displayFont.semibold, fontSize: 26, lineHeight: 28, color: colors.passport.cover }}>{stamp.date}</Text>
                  <Text className="uppercase" style={stampSmall}>{stamp.month}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ fontFamily: displayFont.medium, fontSize: 19, lineHeight: 22, color: colors.ink.primary }}>
                    {t.flag ? `${t.flag} ` : ''}{t.club ?? t.course_name}
                  </Text>
                  {showCourse && (
                    <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary }}>{t.course_name}</Text>
                  )}
                  <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.ink.primary }}>
                    {formatTeeDate(t.tee_date)} · {formatTeeTime(t.tee_time)}
                  </Text>
                  {t.distance_km != null && (
                    <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary }}>
                      {t.distance_km < 1 ? '< 1 km away' : `${Math.round(t.distance_km)} km away`}
                    </Text>
                  )}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="More options"
                  onPress={() => setMenuFor(menuFor === t.id ? null : t.id)}
                  hitSlop={10}
                  style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', marginTop: -4, marginRight: -6 }}
                >
                  <Ionicons name="ellipsis-horizontal" size={20} color={colors.ink.tertiary} />
                </Pressable>
              </View>

              {menuFor === t.id && (
                <View style={{ borderWidth: 1, borderColor: colors.border.paper, borderRadius: 8, overflow: 'hidden' }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => { setMenuFor(null); setReporting(t); }}
                    style={menuItem}
                  >
                    <Text style={{ fontFamily: bodyFont.medium, fontSize: 14, color: colors.ink.primary }}>Report post</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => { setMenuFor(null); setBlocking(t); }}
                    style={[menuItem, { borderTopWidth: 1, borderTopColor: colors.border.paperFaint }]}
                  >
                    <Text style={{ fontFamily: bodyFont.medium, fontSize: 14, color: colors.state.danger }}>Block {first}</Text>
                  </Pressable>
                </View>
              )}

              {/* Host */}
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push(`/profile/${t.host_id}`)}
                style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
              >
                <Avatar name={name} avatarUrl={t.host_avatar_url} size={28} />
                <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.ink.primary }}>{name}</Text>
                {t.host_handicap != null && (
                  <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary }}>HCP {t.host_handicap}</Text>
                )}
                {demo && (
                  <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary }}>· {demo}</Text>
                )}
                {t.is_friend && (
                  <View style={{ borderWidth: 1, borderColor: colors.passport.cover, paddingHorizontal: 5, paddingVertical: 1 }}>
                    <Text className="uppercase" style={{ fontFamily: bodyFont.bold, fontSize: 9, letterSpacing: 1.5, color: colors.passport.cover }}>
                      Friend
                    </Text>
                  </View>
                )}
              </Pressable>

              {t.message ? (
                <Text style={{ fontFamily: bodyFont.regular, fontStyle: 'italic', fontSize: 14, lineHeight: 21, color: colors.ink.secondary }}>
                  “{t.message}”
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <SpotsChip n={t.open_spots} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => messageHost(t)}
                  disabled={messagingId === t.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    minHeight: 40,
                    paddingHorizontal: 14,
                    borderWidth: 1.5,
                    borderColor: colors.passport.cover,
                    borderRadius: 4,
                    opacity: messagingId === t.id ? 0.6 : 1,
                  }}
                >
                  <Ionicons name="chatbubble-outline" size={15} color={colors.passport.cover} />
                  <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.passport.cover }}>
                    {messagingId === t.id ? 'Opening…' : `Message ${first}`}
                  </Text>
                </Pressable>
              </View>
              {messageError?.id === t.id && <Text style={errorText}>{messageError.text}</Text>}
              <TeeTimeComments teeTimeId={t.id} hostId={t.host_id} userId={userId} />
            </View>
          );
        })}

        <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.tertiary, marginTop: 4 }}>
          Posts disappear automatically after the tee time.
        </Text>
      </ScrollView>

      {reporting && (
        <ReportSheet
          reporterId={userId}
          targetType="tee_time"
          targetId={reporting.id}
          reportedUserId={reporting.host_id}
          onClose={() => setReporting(null)}
          onDone={() => { setReporting(null); reload(); }}
        />
      )}

      {blocking && (
        <BlockConfirmSheet
          blockerId={userId}
          blockedId={blocking.host_id}
          name={firstName(blocking.host_name)}
          onClose={() => setBlocking(null)}
          onDone={() => { setBlocking(null); reload(); }}
        />
      )}
    </View>
  );
}

function SpotsChip({ n }: { n: number }) {
  return (
    <View style={{ backgroundColor: colors.paper.creamCool, borderRadius: 4, paddingHorizontal: 9, paddingVertical: 5 }}>
      <Text style={{ fontFamily: bodyFont.semibold, fontSize: 13, color: colors.ink.primary }}>{spotsLabel(n)}</Text>
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  filled,
  danger,
  disabled,
}: {
  label: string;
  onPress: () => void;
  filled?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={{
        minHeight: 38,
        paddingHorizontal: 12,
        justifyContent: 'center',
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: danger ? colors.border.paperStrong : colors.passport.cover,
        backgroundColor: filled ? colors.passport.cover : 'transparent',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        style={{
          fontFamily: bodyFont.semibold,
          fontSize: 13,
          color: filled ? colors.ink.inverse : danger ? colors.state.danger : colors.passport.cover,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const eyebrow = {
  fontFamily: bodyFont.bold,
  fontSize: 10,
  letterSpacing: 1.5,
  color: colors.ink.tertiary,
} as const;

const stampSmall = {
  fontFamily: bodyFont.bold,
  fontSize: 9,
  letterSpacing: 1.5,
  color: colors.passport.cover,
} as const;

const errorText = {
  fontFamily: bodyFont.regular,
  fontSize: 13,
  color: colors.state.danger,
} as const;

const menuItem = {
  minHeight: 44,
  paddingHorizontal: 14,
  justifyContent: 'center',
} as const;
