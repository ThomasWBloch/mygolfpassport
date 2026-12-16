import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@mygolfpassport/shared';

import TeeTimeComments from '@/components/TeeTimeComments';
import { bodyFont, displayFont } from '@/lib/fonts';
import { findOrCreateConversation } from '@/lib/messages';
import {
  fetchClubTeeTimes,
  firstName,
  formatTeeDate,
  formatTeeTime,
  teeDateStamp,
  type TeeTimeRow,
} from '@/lib/tee-times';

/**
 * "Open tee times" section on the club page (docs/OPEN_TEE_TIMES_SPEC.md
 * §4d, mockup "App · Club page section"; same data/rules as web's
 * ClubTeeTimes, §3d). Rows come from open_tee_times(p_club, p_country,
 * soonest, 5) — RLS decides what the viewer sees. When there is nothing to
 * show, only a one-line note and the post button remain.
 */
export default function ClubTeeTimes({
  userId,
  club,
  country,
  postCourseId,
}: {
  userId: string;
  club: string;
  country: string;
  postCourseId: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<TeeTimeRow[] | null>(null);
  const [messagingId, setMessagingId] = useState<string | null>(null);
  const [messageError, setMessageError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchClubTeeTimes(club, country)
      .then(setRows)
      .catch(() => setRows([]));
  }, [club, country]);

  useEffect(load, [load]);

  // Coming back after posting here → show the new post.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) { firstFocus.current = false; return; }
      load();
    }, [load])
  );

  async function messageHost(t: TeeTimeRow) {
    if (messagingId) return;
    setMessagingId(t.id);
    setMessageError(null);
    try {
      const conversationId = await findOrCreateConversation(userId, t.host_id);
      router.push(`/messages/${conversationId}?from=messages`);
    } catch {
      setMessageError(t.id);
    } finally {
      setMessagingId(null);
    }
  }

  // Nothing until loaded — avoids flashing the empty state.
  if (rows === null) return null;

  // The RPC also returns the viewer's own closed posts; the club page only
  // lists open ones.
  const open = rows.filter((t) => t.status === 'open');

  const postButton = (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/tee-times/new?course=${postCourseId}`)}
      style={{
        flexGrow: 1,
        minHeight: 44,
        paddingHorizontal: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.passport.cover,
        borderRadius: 4,
      }}
    >
      <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.ink.inverse }}>+ Post a tee time here</Text>
    </Pressable>
  );

  if (open.length === 0) {
    return (
      <View
        style={{
          backgroundColor: colors.paper.white,
          borderWidth: 1,
          borderColor: colors.border.paper,
          borderRadius: 8,
          padding: 14,
          gap: 10,
        }}
      >
        <Text style={{ fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.secondary }}>No open tee times here yet</Text>
        <View style={{ flexDirection: 'row' }}>{postButton}</View>
      </View>
    );
  }

  return (
    <View
      style={{
        backgroundColor: colors.paper.white,
        borderWidth: 1.5,
        borderColor: colors.accent.gold,
        borderRadius: 8,
        overflow: 'hidden',
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 10 }}>
        <Text accessibilityRole="header" style={{ fontFamily: displayFont.semibold, fontSize: 22, color: colors.ink.primary }}>
          Open tee times
        </Text>
        <View
          style={{
            backgroundColor: colors.accent.gold,
            minWidth: 22,
            height: 22,
            borderRadius: 11,
            paddingHorizontal: 6,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: bodyFont.bold, fontSize: 12, color: colors.passport.coverInk }}>{open.length}</Text>
        </View>
      </View>

      {open.map((t) => {
        const stamp = teeDateStamp(t.tee_date);
        const name = t.host_name?.trim() || 'Golfer';
        return (
          <View key={t.id} style={{ paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border.paperFaint, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                accessible={false}
                style={{
                  width: 44,
                  height: 50,
                  borderWidth: 2,
                  borderColor: colors.passport.cover,
                  alignItems: 'center',
                  justifyContent: 'center',
                  transform: [{ rotate: '-4deg' }],
                }}
              >
                <Text className="uppercase" style={stampSmall}>{stamp.day}</Text>
                <Text style={{ fontFamily: displayFont.bold, fontSize: 21, lineHeight: 23, color: colors.passport.cover }}>{stamp.date}</Text>
                <Text className="uppercase" style={stampSmall}>{stamp.month}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ fontFamily: bodyFont.bold, fontSize: 14, color: colors.ink.primary }}>
                  {formatTeeDate(t.tee_date)} · {formatTeeTime(t.tee_time)}
                </Text>
                <Text numberOfLines={1} style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.secondary }}>
                  {t.is_own ? 'Your post' : name}
                  {!t.is_own && t.host_handicap != null ? ` · HCP ${t.host_handicap}` : ''}
                </Text>
                {t.message ? (
                  <Text numberOfLines={2} style={{ fontFamily: bodyFont.regular, fontStyle: 'italic', fontSize: 12, color: colors.ink.primary }}>
                    “{t.message}”
                  </Text>
                ) : null}
              </View>
              <View style={{ backgroundColor: colors.accent.goldFaint, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 4 }}>
                <Text style={{ fontFamily: bodyFont.semibold, fontSize: 12, color: colors.ink.primary }}>
                  {t.open_spots === 1 ? '1 spot' : `${t.open_spots} spots`}
                </Text>
              </View>
            </View>
            {!t.is_own && (
              <Pressable
                accessibilityRole="button"
                onPress={() => messageHost(t)}
                disabled={messagingId === t.id}
                style={{
                  alignSelf: 'flex-start',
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
                  {messagingId === t.id ? 'Opening…' : `Message ${firstName(t.host_name)}`}
                </Text>
              </Pressable>
            )}
            {messageError === t.id && (
              <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.state.danger }}>Could not open a conversation.</Text>
            )}
            <TeeTimeComments teeTimeId={t.id} hostId={t.host_id} userId={userId} />
          </View>
        );
      })}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14, borderTopWidth: 1, borderTopColor: colors.border.paperFaint }}>
        {postButton}
        <Pressable
          accessibilityRole="link"
          onPress={() => router.navigate({ pathname: '/(tabs)/social', params: { tab: 'teetimes', at: String(Date.now()) } })}
          style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.passport.cover }}>All open tee times →</Text>
        </Pressable>
      </View>
    </View>
  );
}

const stampSmall = {
  fontFamily: bodyFont.bold,
  fontSize: 8,
  letterSpacing: 1.5,
  color: colors.passport.cover,
} as const;
