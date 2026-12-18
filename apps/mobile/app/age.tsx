import { useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { colors } from '@mygolfpassport/shared';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import AuthButton from '@/components/auth/AuthButton';
import BirthYearInput from '@/components/auth/BirthYearInput';
import ConfirmBirthYear from '@/components/auth/ConfirmBirthYear';
import { useAuth } from '@/lib/auth-context';
import { bodyFont, displayFont } from '@/lib/fonts';
import { isUnderMinAge, parseBirthYear, saveBirthYear, UnderAgeError } from '@/lib/profile';

/**
 * Age gate for signed-in users who finished onboarding before birth year
 * became required (2026-12-17). Shown by RootNavigator (app/_layout.tsx)
 * while needsBirthYear is true; new users answer it in onboarding instead.
 * A confirmed age under 16 only signs them out ('signOut'): these accounts
 * have data, so a typo must not delete anything. Nothing is saved, so they
 * are asked again on their next sign-in.
 */
export default function AgeScreen() {
  const { session, markBirthYearSet, markUnderAge, signOut } = useAuth();
  const userId = session?.user.id;

  const [yearText, setYearText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmYear, setConfirmYear] = useState<number | null>(null);

  const year = parseBirthYear(yearText);
  const canSubmit = !saving && year != null;

  async function handleSubmit() {
    if (!userId || year == null) return;
    if (isUnderMinAge(year)) {
      setConfirmYear(year);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await saveBirthYear(userId, year);
      markBirthYearSet();
    } catch (err) {
      if (err instanceof UnderAgeError) {
        markUnderAge('signOut');
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not save your year of birth.');
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.paper.cream }} behavior="padding">
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 60 }} keyboardShouldPersistTaps="handled">
        <Text
          style={{
            color: colors.ink.tertiary,
            fontFamily: bodyFont.semibold,
            fontSize: 12,
            letterSpacing: 2,
            textTransform: 'uppercase',
            marginBottom: 6,
          }}
        >
          One more thing
        </Text>
        <Text style={{ color: colors.passport.cover, fontFamily: displayFont.semibold, fontSize: 28, marginBottom: 8 }}>
          What year were you born?
        </Text>
        <Text style={{ color: colors.ink.secondary, fontFamily: bodyFont.regular, fontSize: 14, lineHeight: 20, marginBottom: 24 }}>
          We ask everyone, to help keep younger members safe. It stays private unless you choose to show your age
          on tee times. Please check it — it can&apos;t be changed later.
        </Text>

        <BirthYearInput value={yearText} onChangeText={(t) => { setYearText(t); setConfirmYear(null); }} />

        {error.length > 0 && (
          <Text style={{ color: colors.state.danger, fontFamily: bodyFont.regular, fontSize: 13, marginBottom: 12 }}>{error}</Text>
        )}

        {confirmYear != null ? (
          <ConfirmBirthYear
            year={confirmYear}
            onConfirm={() => markUnderAge('signOut')}
            onChangeYear={() => { setConfirmYear(null); setYearText(''); }}
          />
        ) : (
          <AuthButton label="Continue" onPress={handleSubmit} disabled={!canSubmit} loading={saving} />
        )}

        <Pressable accessibilityRole="button" onPress={() => { signOut(); }} style={{ marginTop: 20, alignSelf: 'center' }}>
          <Text style={{ color: colors.ink.tertiary, fontFamily: bodyFont.semibold, fontSize: 13 }}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
