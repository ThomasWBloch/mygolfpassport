import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { colors } from '@mygolfpassport/shared';

import { bodyFont, displayFont } from '@/lib/fonts';
import { reportContent, type ReportReason, type ReportTarget } from '@/lib/tee-times';

/**
 * Report a tee time, a user or a message (docs/OPEN_TEE_TIMES_SPEC.md §3e,
 * ported from apps/web/src/components/ReportDialog.tsx). Writes
 * content_reports; an insert trigger pushes the founders. A reported tee
 * time disappears for the reporter (RLS), so callers reload in onDone.
 */

const REASONS: { value: ReportReason; label: string }[] = [
  { value: 'spam', label: 'Spam' },
  { value: 'offensive', label: 'Offensive' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'unsafe', label: 'Unsafe' },
  { value: 'other', label: 'Other' },
];

const TITLES: Record<ReportTarget, string> = {
  tee_time: 'Report post',
  user: 'Report user',
  message: 'Report message',
  tee_time_comment: 'Report comment',
};

const MAX_DETAILS = 500;

export default function ReportSheet({
  reporterId,
  targetType,
  targetId,
  reportedUserId,
  onClose,
  onDone,
}: {
  reporterId: string;
  targetType: ReportTarget;
  targetId: string;
  reportedUserId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function submit() {
    if (!reason || sending) return;
    setSending(true);
    setError('');
    try {
      await reportContent({
        reporterId,
        targetType,
        targetId,
        reportedUserId,
        reason,
        details: details.trim() || null,
      });
      setSent(true);
    } catch {
      setError('Could not send the report. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={sent ? onDone : onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(15, 37, 25, 0.45)' }} onPress={sent ? onDone : onClose} />
        <View style={sheetStyle}>
          {sent ? (
            <>
              <Text style={titleStyle}>Report sent</Text>
              <Text style={{ fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.secondary, textAlign: 'center', lineHeight: 21 }}>
                Thanks — we&apos;ll review this within 24 hours.
              </Text>
              <Pressable accessibilityRole="button" onPress={onDone} style={primaryButton}>
                <Text style={primaryButtonText}>Done</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={titleStyle}>{TITLES[targetType]}</Text>

              <Text className="uppercase" style={labelStyle}>Reason</Text>
              <View style={{ gap: 6 }} accessibilityRole="radiogroup">
                {REASONS.map((r) => {
                  const active = reason === r.value;
                  return (
                    <Pressable
                      key={r.value}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      onPress={() => setReason(r.value)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        minHeight: 44,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: active ? colors.passport.cover : colors.border.paper,
                        backgroundColor: active ? colors.paper.creamWarm : 'transparent',
                      }}
                    >
                      <View style={{
                        width: 18, height: 18, borderRadius: 9, borderWidth: 2,
                        borderColor: active ? colors.passport.cover : colors.border.paperStrong,
                        alignItems: 'center', justifyContent: 'center',
                      }}>
                        {active && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.passport.cover }} />}
                      </View>
                      <Text style={{ fontFamily: bodyFont.medium, fontSize: 15, color: colors.ink.primary }}>{r.label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text className="uppercase" style={[labelStyle, { marginTop: 6 }]}>Details (optional)</Text>
              <TextInput
                value={details}
                onChangeText={setDetails}
                maxLength={MAX_DETAILS}
                multiline
                style={{
                  minHeight: 72,
                  borderWidth: 1,
                  borderColor: colors.border.paper,
                  borderRadius: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  backgroundColor: colors.paper.creamWarm,
                  fontFamily: bodyFont.regular,
                  fontSize: 14,
                  color: colors.ink.primary,
                  textAlignVertical: 'top',
                }}
              />
              <Text style={{ alignSelf: 'flex-end', fontFamily: bodyFont.regular, fontSize: 12, color: colors.ink.tertiary }}>
                {details.length}/{MAX_DETAILS}
              </Text>

              {error.length > 0 && (
                <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.state.danger, textAlign: 'center' }}>{error}</Text>
              )}

              <Pressable
                accessibilityRole="button"
                onPress={submit}
                disabled={!reason || sending}
                style={[primaryButton, { opacity: !reason || sending ? 0.55 : 1 }]}
              >
                {sending ? <ActivityIndicator color={colors.ink.inverse} /> : <Text style={primaryButtonText}>Send report</Text>}
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onClose} style={secondaryButton}>
                <Text style={secondaryButtonText}>Cancel</Text>
              </Pressable>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export const sheetStyle = {
  backgroundColor: colors.paper.white,
  borderTopLeftRadius: 20,
  borderTopRightRadius: 20,
  padding: 22,
  paddingBottom: 34,
  gap: 12,
} as const;

export const titleStyle = {
  fontFamily: displayFont.medium,
  fontSize: 22,
  color: colors.ink.primary,
  textAlign: 'center',
} as const;

const labelStyle = {
  fontFamily: bodyFont.semibold,
  fontSize: 10,
  letterSpacing: 1.5,
  color: colors.ink.tertiary,
} as const;

export const primaryButton = {
  backgroundColor: colors.passport.cover,
  borderRadius: 12,
  minHeight: 48,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

export const primaryButtonText = {
  fontFamily: bodyFont.bold,
  fontSize: 13,
  letterSpacing: 1.5,
  textTransform: 'uppercase',
  color: colors.ink.inverse,
} as const;

export const secondaryButton = {
  borderRadius: 12,
  minHeight: 46,
  alignItems: 'center',
  justifyContent: 'center',
  borderWidth: 1,
  borderColor: colors.border.paper,
} as const;

export const secondaryButtonText = {
  fontFamily: bodyFont.semibold,
  fontSize: 14,
  color: colors.ink.secondary,
} as const;
