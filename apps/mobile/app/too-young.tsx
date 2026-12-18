import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { colors } from '@mygolfpassport/shared';

import AuthButton from '@/components/auth/AuthButton';
import { useAuth } from '@/lib/auth-context';
import { bodyFont, displayFont } from '@/lib/fonts';
import { deleteAccount } from '@/lib/profile';
import { supabase } from '@/lib/supabase';

/**
 * Shown when someone confirms a year of birth under 16. My Golf Passport is
 * 16+ (privacy policy); no under-16 birth year is ever saved (the DB rejects
 * it too).
 * - 'delete' (brand-new sign-up in onboarding, nothing to lose): the account
 *   is deleted right away.
 * - 'signOut' (existing user on the age screen): only signed out, so a typo
 *   never costs anyone their rounds. They're asked again on next sign-in.
 * Stays up after the sign-out until they tap OK (underAge guard in
 * app/_layout.tsx).
 */
export default function TooYoungScreen() {
  const { session, underAge, clearUnderAge } = useAuth();
  const action = underAge ?? 'signOut';
  const [state, setState] = useState<'working' | 'done' | 'failed'>(session ? 'working' : 'done');
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !session) return;
    started.current = true;
    const work = action === 'delete' ? deleteAccount() : supabase.auth.signOut({ scope: 'local' }).then(() => {});
    work
      .then(() => setState('done'))
      .catch(async () => {
        // Still don't leave them signed in to an account they can't use.
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setState('failed');
      });
  }, [session, action]);

  let detail = '';
  if (action === 'delete') {
    detail = state === 'failed'
      ? " You've been signed out, but we couldn't delete your account automatically. Email feedback@mygolfpassport.golf and we'll remove it."
      : ' Your account has been deleted.';
  } else {
    detail = " You've been signed out and nothing has been deleted. If you entered the wrong year by mistake, sign in again to correct it.";
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper.cream, padding: 24, paddingTop: 80 }}>
      <Text style={{ color: colors.passport.cover, fontFamily: displayFont.semibold, fontSize: 28, marginBottom: 12 }}>
        Sorry — you need to be 16 or older
      </Text>
      <Text style={{ color: colors.ink.secondary, fontFamily: bodyFont.regular, fontSize: 15, lineHeight: 22, marginBottom: 28 }}>
        My Golf Passport is for golfers aged 16 and over.
        {state !== 'working' && detail}
      </Text>

      {state === 'working' ? (
        <ActivityIndicator color={colors.passport.cover} />
      ) : (
        <AuthButton label="OK" onPress={clearUnderAge} />
      )}
    </View>
  );
}
