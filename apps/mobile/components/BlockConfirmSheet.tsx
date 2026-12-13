import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { colors } from '@mygolfpassport/shared';

import {
  primaryButton,
  primaryButtonText,
  secondaryButton,
  secondaryButtonText,
  sheetStyle,
  titleStyle,
} from '@/components/ReportSheet';
import { bodyFont } from '@/lib/fonts';
import { blockUser } from '@/lib/tee-times';

/**
 * Block a user (docs/OPEN_TEE_TIMES_SPEC.md §3e, ported from web's
 * BlockConfirmDialog). Writes user_blocks; the DB enforces the effects
 * (no tee times either way, no new conversations or messages either way).
 */
export default function BlockConfirmSheet({
  blockerId,
  blockedId,
  name,
  onClose,
  onDone,
}: {
  blockerId: string;
  blockedId: string;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [blocking, setBlocking] = useState(false);
  const [error, setError] = useState('');

  async function block() {
    if (blocking) return;
    setBlocking(true);
    setError('');
    try {
      await blockUser(blockerId, blockedId);
      onDone();
    } catch {
      setError('Could not block this person. Please try again.');
      setBlocking(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(15, 37, 25, 0.45)' }} onPress={onClose} />
        <View style={sheetStyle}>
          <Text style={titleStyle}>Block {name}?</Text>
          <Text style={{ fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink.secondary, textAlign: 'center', lineHeight: 21 }}>
            You won&apos;t see each other&apos;s tee times and can&apos;t message each other.
          </Text>
          {error.length > 0 && (
            <Text style={{ fontFamily: bodyFont.regular, fontSize: 13, color: colors.state.danger, textAlign: 'center' }}>{error}</Text>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={block}
            disabled={blocking}
            style={[primaryButton, { backgroundColor: colors.state.danger, opacity: blocking ? 0.7 : 1 }]}
          >
            {blocking ? <ActivityIndicator color={colors.ink.inverse} /> : <Text style={primaryButtonText}>Block</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={secondaryButton}>
            <Text style={secondaryButtonText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
