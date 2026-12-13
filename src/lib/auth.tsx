import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile, Role } from '@/lib/types';
import { setCurrencySymbol } from '@/lib/format';
import type { Session } from '@supabase/supabase-js';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  hasRole: (roles: Role[]) => boolean;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  session: null,
  profile: null,
  loading: true,
  signIn: async () => ({ error: 'not ready' }),
  signOut: async () => {},
  hasRole: () => false,
  refreshProfile: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (userId: string) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (data && (data as Profile).is_active) {
      setProfile(data as Profile);
    } else {
      // Deactivated or missing profile: sign the user out (FR-SEC-06)
      setProfile(null);
      if (data && !(data as Profile).is_active) {
        await supabase.auth.signOut();
      }
    }
  }, []);

  const loadSettings = useCallback(async () => {
    const { data } = await supabase.from('business_settings').select('currency_symbol').eq('id', 1).maybeSingle();
    if (data) setCurrencySymbol((data as { currency_symbol: string }).currency_symbol);
  }, []);

  useEffect(() => {
    loadSettings();

    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) await loadProfile(data.session.user.id);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (nextSession) {
        (async () => {
          await loadProfile(nextSession.user.id);
          await loadSettings();
        })();
      } else {
        setProfile(null);
      }
    });

    return () => sub.subscription.unsubscribe();
  }, [loadProfile, loadSettings]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? error.message : null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
  };

  const hasRole = useCallback(
    (roles: Role[]) => (profile ? roles.includes(profile.role) : false),
    [profile]
  );

  const refreshProfile = useCallback(async () => {
    if (session) await loadProfile(session.user.id);
  }, [session, loadProfile]);

  return (
    <AuthContext.Provider value={{ session, profile, loading, signIn, signOut, hasRole, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
