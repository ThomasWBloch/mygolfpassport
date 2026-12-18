import { Pressable, Text, View } from 'react-native';
import { colors } from '@mygolfpassport/shared';

import AuthButton from '@/components/auth/AuthButton';
import { bodyFont } from '@/lib/fonts';

type Props = {
  year: number;
  onConfirm: () => void;
  onChangeYear: () => void;
};

/**
 * Asked before anything happens when a typed year of birth means under 16,
 * so a typo (2020 for 1920) can't sign someone out or delete their account.
 */
export default function ConfirmBirthYear({ year, onConfirm, onChangeYear }: Props) {
  return (
    <View
      style={{
        backgroundColor: colors.paper.creamWarm,
        borderWidth: 1,
        borderColor: colors.border.paperStrong,
        borderRadius: 10,
        padding: 16,
        marginBottom: 16,
      }}
    >
      <Text style={{ color: colors.ink.primary, fontFamily: bodyFont.semibold, fontSize: 15, marginBottom: 6 }}>
        You entered {year}. Is that correct?
      </Text>
      <Text style={{ color: colors.ink.secondary, fontFamily: bodyFont.regular, fontSize: 13.5, lineHeight: 19, marginBottom: 14 }}>
        Please check your year of birth before you continue.
      </Text>
      <AuthButton label="Yes, that's right" onPress={onConfirm} />
      <Pressable accessibilityRole="button" onPress={onChangeYear} style={{ marginTop: 14, alignSelf: 'center' }}>
        <Text style={{ color: colors.accent.goldDark, fontFamily: bodyFont.semibold, fontSize: 14 }}>Change year</Text>
      </Pressable>
    </View>
  );
}
