import { useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@mygolfpassport/shared';

import BlockConfirmSheet from '@/components/BlockConfirmSheet';
import ReportSheet, { secondaryButton, secondaryButtonText, sheetStyle } from '@/components/ReportSheet';
import { bodyFont } from '@/lib/fonts';
import { unblockUser } from '@/lib/tee-times';

/**
 * ⋯ overflow with Report / Block / Unblock for another user
 * (docs/OPEN_TEE_TIMES_SPEC.md §4f, port of web's UserSafetyMenu). Used on
 * the public profile and in a message thread. On a phone the options open
 * as a bottom sheet instead of a dropdown. The DB enforces what a block
 * does; this only writes content_reports / user_blocks and tells the
 * screen via onBlockedChange.
 */
export default function UserSafetyMenu({
  viewerId,
  targetId,
  name,
  blockedByMe,
  reportLabel,
  blockLabel,
  allowUnblock = false,
  tone = 'light',
  onBlockedChange,
}: {
  viewerId: string;
  targetId: string;
  /** Display name used in "Block {name}?". */
  name: string;
  /** The viewer has blocked this user (own user_blocks row). */
  blockedByMe: boolean;
  reportLabel: string;
  blockLabel: string;
  /** Show "Unblock user" when already blocked (profile only). */
  allowUnblock?: boolean;
  /** 'dark' for use on the cover-green bar. */
  tone?: 'light' | 'dark';
  onBlockedChange?: (blocked: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [unblocking, setUnblocking] = useState(false);
  const [error, setError] = useState('');

  async function unblock() {
    setOpen(false);
    setUnblocking(true);
    setError('');
    try {
      await unblockUser(viewerId, targetId);
      onBlockedChange?.(false);
    } catch {
      setError('Could not unblock. Please try again.');
    } finally {
      setUnblocking(false);
    }
  }

  // iOS can't present a second Modal while the first is still sliding away,
  // so the report/block sheet opens once the options sheet has closed.
  function then(action: () => void) {
    setOpen(false);
    setTimeout(action, Platform.OS === 'ios' ? 400 : 0);
  }

  const dark = tone === 'dark';

  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="More options"
        disabled={unblocking}
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
      >
        {unblocking ? (
          <ActivityIndicator size="small" color={dark ? colors.paper.cream : colors.ink.tertiary} />
        ) : (
          <Ionicons name="ellipsis-horizontal" size={22} color={dark ? colors.paper.cream : colors.ink.tertiary} />
        )}
      </Pressable>
      {error.length > 0 && (
        <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.state.danger, marginTop: 4 }}>{error}</Text>
      )}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable style={{ flex: 1, backgroundColor: 'rgba(15, 37, 25, 0.45)' }} onPress={() => setOpen(false)} />
          <View style={sheetStyle}>
            <View style={{ borderWidth: 1, borderColor: colors.border.paper, borderRadius: 12, overflow: 'hidden' }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => then(() => setReporting(true))}
                style={menuItem}
              >
                <Text style={{ fontFamily: bodyFont.medium, fontSize: 15, color: colors.ink.primary }}>{reportLabel}</Text>
              </Pressable>
              {blockedByMe ? (
                allowUnblock && (
                  <Pressable accessibilityRole="button" onPress={unblock} style={[menuItem, divider]}>
                    <Text style={{ fontFamily: bodyFont.medium, fontSize: 15, color: colors.ink.primary }}>Unblock user</Text>
                  </Pressable>
                )
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => then(() => setBlocking(true))}
                  style={[menuItem, divider]}
                >
                  <Text style={{ fontFamily: bodyFont.medium, fontSize: 15, color: colors.state.danger }}>{blockLabel}</Text>
                </Pressable>
              )}
            </View>
            <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={secondaryButton}>
              <Text style={secondaryButtonText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {reporting && (
        <ReportSheet
          reporterId={viewerId}
          targetType="user"
          targetId={targetId}
          reportedUserId={targetId}
          onClose={() => setReporting(false)}
          onDone={() => setReporting(false)}
        />
      )}
      {blocking && (
        <BlockConfirmSheet
          blockerId={viewerId}
          blockedId={targetId}
          name={name}
          onClose={() => setBlocking(false)}
          onDone={() => {
            setBlocking(false);
            onBlockedChange?.(true);
          }}
        />
      )}
    </View>
  );
}

const menuItem = {
  minHeight: 50,
  paddingHorizontal: 16,
  justifyContent: 'center',
} as const;

const divider = {
  borderTopWidth: 1,
  borderTopColor: colors.border.paperFaint,
} as const;
