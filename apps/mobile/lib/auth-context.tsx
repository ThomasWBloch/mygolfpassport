import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';

import { fetchBirthYear, fetchProfile } from './profile';
import { supabase } from './supabase';

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  // null while the profiles row hasn't been checked yet for the current
  // session (or there's no session). false means signed in but full_name is
  // still unset — RootNavigator (app/_layout.tsx) routes there to /onboarding
  // instead of (tabs). Mirrors web's proxy.ts full_name gate, since mobile
  // has no equivalent middleware to run this check per-request.
  profileComplete: boolean | null;
  markOnboarded: () => void;
  // Age gate (16+). null while unchecked; true = signed in with no birth
  // year yet → onboarding asks for it, or the /age screen for existing
  // users. underAge = they entered an age under 16: /too-young deletes the
  // account and stays up after sign-out until they tap OK.
  needsBirthYear: boolean | null;
  markBirthYearSet: () => void;
  underAge: boolean;
  markUnderAge: () => void;
  clearUnderAge: () => void;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: string | null }>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileComplete, setProfileComplete] = useState<boolean | null>(null);
  const [needsBirthYear, setNeedsBirthYear] = useState<boolean | null>(null);
  const [underAge, setUnderAge] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });

    return () => subscription.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) { setProfileComplete(null); setNeedsBirthYear(null); return; }
    let cancelled = false;
    setProfileComplete(null);
    setNeedsBirthYear(null);
    Promise.all([fetchProfile(userId), fetchBirthYear(userId)])
      .then(([p, birthYear]) => {
        if (cancelled) return;
        setProfileComplete(!!p?.full_name);
        setNeedsBirthYear(birthYear == null);
      })
      // Fail open — a transient load error shouldn't trap the user on an
      // onboarding/age screen they can't get past. The DB still enforces
      // 16+ on any birth year that is saved.
      .catch(() => {
        if (cancelled) return;
        setProfileComplete(true);
        setNeedsBirthYear(false);
      });
    return () => { cancelled = true; };
  }, [session?.user.id]);

  function markOnboarded() {
    setProfileComplete(true);
  }

  function markBirthYearSet() {
    setNeedsBirthYear(false);
  }

  function markUnderAge() {
    setUnderAge(true);
  }

  function clearUnderAge() {
    setUnderAge(false);
  }

  const signIn: AuthContextValue['signIn'] = async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  };

  // The confirmation and reset emails don't use a redirect option: the
  // Supabase email templates (Auth -> Email Templates) link straight to
  // https://mygolfpassport.golf/auth/confirm?token_hash=..., which opens
  // app/auth/confirm.tsx when the app is installed (universal / app link)
  // and the web fallback otherwise.
  const signUp: AuthContextValue['signUp'] = async (email, password, fullName) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    return { error: error?.message ?? null };
  };

  // Outcome is deliberately not surfaced by the caller (matches web's
  // forgot-password page) to avoid leaking which emails are registered.
  const resetPassword: AuthContextValue['resetPassword'] = async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    return { error: error?.message ?? null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        session, loading, profileComplete, markOnboarded,
        needsBirthYear, markBirthYearSet, underAge, markUnderAge, clearUnderAge,
        signIn, signUp, resetPassword, signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
