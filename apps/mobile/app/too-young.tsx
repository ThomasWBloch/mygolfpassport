import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { colors } from '@mygolfpassport/shared';

import AuthButton from '@/components/auth/AuthButton';
import { useAuth } from '@/lib/auth-context';
import { bodyFont, displayFont } from '@/lib/fonts';
import { deleteAccount } from '@/lib/profile';
import { supabase } from '@/lib/supabase';

/**
 * Shown when someone enters a year of birth under 16 (onboarding or the age
 * screen). My Golf Passport is 16+ (privacy policy), so the account is
 * deleted right away — no under-16 birth year is ever saved (the DB rejects
 * it too). Stays up after the sign-out until they tap OK
 * (see the underAge guard in app/_layout.tsx).
 */
export default function TooYoungScreen() {
  const { session, clearUnderAge } = useAuth();
  const [state, setState] = useState<'deleting' | 'deleted' | 'failed'>(session ? 'deleting' : 'deleted');
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !session) return;
    started.current = true;
    deleteAccount()
      .then(() => setState('deleted'))
      .catch(async () => {
        // Still don't leave them signed in to an account they can't use.
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setState('failed');
      });
  }, [session]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper.cream, padding: 24, paddingTop: 80 }}>
      <Text style={{ color: colors.passport.cover, fontFamily: displayFont.semibold, fontSize: 28, marginBottom: 12 }}>
        Sorry — you need to be 16 or older
      </Text>
      <Text style={{ color: colors.ink.secondary, fontFamily: bodyFont.regular, fontSize: 15, lineHeight: 22, marginBottom: 28 }}>
        My Golf Passport is for golfers aged 16 and over.
        {state === 'deleted' && ' Your account and everything in it have been deleted.'}
        {state === 'failed' &&
          " You've been signed out, but we couldn't delete your account automatically. Email feedback@mygolfpassport.golf and we'll remove it."}
      </Text>

      {state === 'deleting' ? (
        <ActivityIndicator color={colors.passport.cover} />
      ) : (
        <AuthButton label="OK" onPress={clearUnderAge} />
      )}
    </View>
  );
}
