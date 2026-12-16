import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@mygolfpassport/shared';

import Avatar from '@/components/Avatar';
import ReportSheet from '@/components/ReportSheet';
import { bodyFont, displayFont } from '@/lib/fonts';
import {
  TEE_TIME_COMMENT_MAX,
  acceptGuidelines,
  deleteTeeTimeComment,
  fetchPosterContext,
  fetchTeeTimeComments,
  isCommentRateLimitError,
  postTeeTimeComment,
  shortAgo,
  type TeeTimeComment,
} from '@/lib/tee-times';

const GUIDELINES_URL = 'https://mygolfpassport.golf/legal/community-guidelines';

/**
 * Comments on a tee-time post — mobile counterpart of web's TeeTimeComments
 * (mockup "Tee time comments", phone board). On the card: "Comments · N"
 * and the latest comment. Tapping opens a sheet with the thread and a write
 * box. All rules are RLS (who reads/writes, author-or-host delete, blocked
 * and reported comments hidden). First comment asks for the Community
 * Guidelines, as the post form does.
 */
export default function TeeTimeComments({
  teeTimeId,
  hostId,
  userId,
}: {
  teeTimeId: string;
  hostId: string;
  userId: string;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [comments, setComments] = useState<TeeTimeComment[] | null>(null);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const [needsGuidelines, setNeedsGuidelines] = useState<boolean | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [reporting, setReporting] = useState<TeeTimeComment | null>(null);

  const isHost = hostId === userId;

  const load = useCallback(() => {
    fetchTeeTimeComments(teeTimeId)
      .then(setComments)
      .catch(() => setComments([]));
  }, [teeTimeId]);

  useEffect(load, [load]);

  // Guidelines are only checked once the sheet opens.
  useEffect(() => {
    if (!open || needsGuidelines !== null) return;
    fetchPosterContext(userId)
      .then((c) => setNeedsGuidelines(!c.guidelinesAccepted))
      .catch(() => setNeedsGuidelines(true));
  }, [open, needsGuidelines, userId]);

  const trimmed = body.trim();
  const canPost = trimmed.length > 0 && !posting && needsGuidelines !== null && (!needsGuidelines || agreed);

  async function post() {
    if (!canPost) return;
    setPosting(true);
    setError('');
    try {
      if (needsGuidelines) {
        await acceptGuidelines(userId);
        setNeedsGuidelines(false);
      }
      await postTeeTimeComment(teeTimeId, userId, trimmed);
      setBody('');
      load();
    } catch (err) {
      setError(isCommentRateLimitError(err)
        ? "You've written a lot of comments in the last hour. Try again a bit later."
        : 'Could not post your comment. Please try again.');
    } finally {
      setPosting(false);
    }
  }

  function confirmDelete(c: TeeTimeComment) {
    Alert.alert('Delete this comment?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setError('');
          try {
            await deleteTeeTimeComment(c.id);
            load();
          } catch {
            setError('Could not delete the comment. Please try again.');
          }
        },
      },
    ]);
  }

  const count = comments?.length ?? 0;
  const latest = count > 0 ? comments![count - 1] : null;

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border.paperFaint, paddingTop: 8, gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count === 0 ? 'Write a comment' : `Comments, ${count}`}
        onPress={() => setOpen(true)}
        style={{ minHeight: 40, justifyContent: 'center', gap: 4 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="chatbox-outline" size={15} color={colors.passport.cover} />
          <Text style={{ fontFamily: bodyFont.semibold, fontSize: 14, color: colors.passport.cover }}>
            {count === 0 ? 'Write a comment' : `Comments · ${count}`}
          </Text>
        </View>
        {latest && (
          <Text numberOfLines={2} style={{ fontFamily: bodyFont.regular, fontSize: 14, lineHeight: 20, color: colors.ink.secondary }}>
            <Text style={{ fontFamily: bodyFont.bold, color: colors.ink.primary }}>{firstOf(latest.author?.full_name)}</Text>{' '}
            {latest.body}
          </Text>
        )}
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityLabel="Close comments"
            style={{ flex: 1, backgroundColor: 'rgba(15, 37, 25, 0.45)' }}
            onPress={() => setOpen(false)}
          />
          <View
            style={{
              maxHeight: '82%',
              backgroundColor: colors.paper.white,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              paddingTop: 10,
              paddingBottom: insets.bottom + 12,
            }}
          >
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border.paperStrong }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6 }}>
              <Text accessibilityRole="header" style={{ fontFamily: displayFont.medium, fontSize: 22, color: colors.ink.primary }}>
                Comments
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={24} color={colors.ink.tertiary} />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 8, gap: 14 }}
              style={{ flexGrow: 0 }}
            >
              {comments === null && <ActivityIndicator color={colors.accent.gold} />}
              {comments?.length === 0 && (
                <Text style={{ fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.tertiary }}>
                  No comments yet. Ask a question or say you&apos;re in.
                </Text>
              )}
              {comments?.map((c) => {
                const name = c.author?.full_name?.trim() || 'Golfer';
                const mine = c.author_id === userId;
                return (
                  <View key={c.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={`${name}'s profile`}
                      onPress={() => { setOpen(false); router.push(`/profile/${c.author_id}`); }}
                    >
                      <Avatar name={name} avatarUrl={c.author?.avatar_url} size={30} />
                    </Pressable>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                        <Text style={{ fontFamily: bodyFont.bold, fontSize: 13, color: colors.ink.primary }}>{name}</Text>
                        {c.author_id === hostId && (
                          <View style={{ borderWidth: 1, borderColor: colors.passport.cover, paddingHorizontal: 5, paddingVertical: 1 }}>
                            <Text className="uppercase" style={{ fontFamily: bodyFont.bold, fontSize: 9, letterSpacing: 1.5, color: colors.passport.cover }}>
                              Host
                            </Text>
                          </View>
                        )}
                        <Text style={{ fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary }}>· {shortAgo(c.created_at)}</Text>
                      </View>
                      <Text style={{ fontFamily: bodyFont.regular, fontSize: 15, lineHeight: 21, color: colors.ink.primary, marginTop: 2 }}>
                        {c.body}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 14, marginTop: 2 }}>
                        {(mine || isHost) && (
                          <Pressable accessibilityRole="button" onPress={() => confirmDelete(c)} hitSlop={8} style={{ minHeight: 28, justifyContent: 'center' }}>
                            <Text style={linkText}>Delete</Text>
                          </Pressable>
                        )}
                        {!mine && (
                          <Pressable accessibilityRole="button" onPress={() => setReporting(c)} hitSlop={8} style={{ minHeight: 28, justifyContent: 'center' }}>
                            <Text style={linkText}>Report</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            <View style={{ paddingHorizontal: 20, paddingTop: 10, gap: 8, borderTopWidth: 1, borderTopColor: colors.border.paperFaint }}>
              {error.length > 0 && (
                <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.state.danger }}>{error}</Text>
              )}
              {needsGuidelines && (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: agreed }}
                  onPress={() => setAgreed((a) => !a)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 }}
                >
                  <View style={{
                    width: 20, height: 20, borderRadius: 4, borderWidth: 2,
                    borderColor: agreed ? colors.passport.cover : colors.border.paperStrong,
                    backgroundColor: agreed ? colors.passport.cover : 'transparent',
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                    {agreed && <Ionicons name="checkmark" size={14} color={colors.ink.inverse} />}
                  </View>
                  <Text style={{ flex: 1, fontFamily: bodyFont.regular, fontSize: 13, color: colors.ink.primary }}>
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
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                <TextInput
                  value={body}
                  onChangeText={setBody}
                  placeholder="Write a comment…"
                  placeholderTextColor={colors.ink.tertiary}
                  maxLength={TEE_TIME_COMMENT_MAX}
                  multiline
                  accessibilityLabel="Write a comment"
                  style={{
                    flex: 1,
                    minHeight: 44,
                    maxHeight: 120,
                    paddingHorizontal: 16,
                    paddingTop: 12,
                    paddingBottom: 12,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: colors.border.paper,
                    backgroundColor: colors.paper.creamWarm,
                    fontFamily: bodyFont.regular,
                    fontSize: 15,
                    color: colors.ink.primary,
                  }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Post comment"
                  onPress={post}
                  disabled={!canPost}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: colors.passport.cover,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: canPost ? 1 : 0.45,
                  }}
                >
                  {posting
                    ? <ActivityIndicator color={colors.ink.inverse} />
                    : <Ionicons name="arrow-up" size={20} color={colors.ink.inverse} />}
                </Pressable>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>

        {/* Inside the comments modal so it opens on top of it */}
        {reporting && (
          <ReportSheet
            reporterId={userId}
            targetType="tee_time_comment"
            targetId={reporting.id}
            reportedUserId={reporting.author_id}
            onClose={() => setReporting(null)}
            onDone={() => { setReporting(null); load(); }}
          />
        )}
      </Modal>
    </View>
  );
}

function firstOf(name: string | null | undefined) {
  return name?.trim().split(/\s+/)[0] || 'Golfer';
}

const linkText = {
  fontFamily: bodyFont.semibold,
  fontSize: 12,
  color: colors.ink.tertiary,
} as const;
