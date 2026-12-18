import '../global.css';

import { useEffect } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { ThemeProvider, type Theme } from '@react-navigation/native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { colors } from '@mygolfpassport/shared';

import { AuthProvider, useAuth } from '@/lib/auth-context';
import { bodyFont, fontsToLoad } from '@/lib/fonts';
import { registerForPushNotifications, subscribeToTeeTimePushTaps } from '@/lib/push';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

SplashScreen.preventAutoHideAsync();

// My Golf Passport uses one fixed "passport" palette — it doesn't adapt to
// the OS light/dark setting — so this is a single navigation theme, not a
// dark/light pair.
const passportTheme: Theme = {
  dark: false,
  colors: {
    primary: colors.accent.gold,
    background: colors.paper.cream,
    card: colors.passport.cover,
    text: colors.ink.primary,
    border: colors.border.paper,
    notification: colors.state.danger,
  },
  fonts: {
    regular: { fontFamily: bodyFont.regular, fontWeight: '400' },
    medium: { fontFamily: bodyFont.medium, fontWeight: '500' },
    bold: { fontFamily: bodyFont.bold, fontWeight: '700' },
    heavy: { fontFamily: bodyFont.bold, fontWeight: '800' },
  },
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontsToLoad);

  // The splash is hidden by RootNavigator once the session and profile checks
  // resolve — hiding it here, on fonts alone, exposed a blank cream screen
  // while those network calls ran.
  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <KeyboardProvider>
      <AuthProvider>
        <ThemeProvider value={passportTheme}>
          <RootNavigator />
        </ThemeProvider>
      </AuthProvider>
    </KeyboardProvider>
  );
}

function RootNavigator() {
  const { session, loading, profileComplete, needsBirthYear, underAge } = useAuth();

  useEffect(() => {
    if (session?.user.id) registerForPushNotifications(session.user.id);
  }, [session?.user.id]);

  const authPending = loading || (session && (profileComplete === null || needsBirthYear === null));

  // Tapping a "friend posted a tee time" push opens Social → Tee times
  // (spec §4e). Only once the signed-in stack is mounted; a tap that
  // cold-started the app is picked up here too. `at` makes the Social
  // screen switch tabs even when it is already open with tab=teetimes.
  const router = useRouter();
  const signedInReady =
    !authPending && !!session && !underAge && profileComplete === true && needsBirthYear === false;
  useEffect(() => {
    if (!signedInReady) return;
    return subscribeToTeeTimePushTaps(() => {
      router.navigate({ pathname: '/(tabs)/social', params: { tab: 'teetimes', at: String(Date.now()) } });
    });
  }, [signedInReady, router]);

  useEffect(() => {
    if (!authPending) {
      SplashScreen.hideAsync();
      return;
    }
    // Never leave the user stuck on the splash if a network call hangs.
    const timer = setTimeout(() => SplashScreen.hideAsync(), 6000);
    return () => clearTimeout(timer);
  }, [authPending]);

  // Avoid flashing the wrong screen group before the initial session check
  // (and, once signed in, the profile-completeness check) resolves.
  if (authPending) {
    return <View style={{ flex: 1, backgroundColor: colors.paper.cream }} />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!session && !underAge}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Under 16: shown with or without a session — the screen deletes the
          account or signs out, and must stay up until they tap OK. */}
      <Stack.Protected guard={!!underAge}>
        <Stack.Screen name="too-young" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !underAge && profileComplete === false}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !underAge && profileComplete === true && needsBirthYear === true}>
        <Stack.Screen name="age" />
      </Stack.Protected>
      <Stack.Protected guard={signedInReady}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="log" options={{ presentation: 'modal' }} />
        <Stack.Screen name="messages/[conversationId]" />
        <Stack.Screen name="edit-profile" />
        <Stack.Screen name="courses/[id]" />
        <Stack.Screen name="clubs/[country]/[club]" />
        <Stack.Screen name="profile/[userId]" />
        <Stack.Screen name="map" />
        <Stack.Screen name="tee-times/new" />
        <Stack.Screen name="tee-times/[id]" />
      </Stack.Protected>
      {/* Deep-link targets for the emailed confirm / recovery links — must be
          reachable regardless of session state, so they sit outside every
          Stack.Protected group. They must stay LAST: when a guard flips (sign
          out, finishing onboarding) the router falls back to the first
          available screen, and listing these first sent users to
          auth/confirm with no token ("That link didn't work"). */}
      <Stack.Screen name="auth/confirm" />
      <Stack.Screen name="reset-password" />
    </Stack>
  );
}
