import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  supabase,
  SUPABASE_MISSING_CONFIG_MESSAGE,
} from '../lib/supabase';

export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

interface AuthContextValue {
  user: AppUser | null;
  authReady: boolean;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapSupabaseUser(sbUser: SupabaseUser | null): AppUser | null {
  if (!sbUser) return null;
  const meta = (sbUser.user_metadata || {}) as Record<string, unknown>;
  const fullName =
    typeof meta['full_name'] === 'string' && meta['full_name'].trim()
      ? meta['full_name'].trim()
      : typeof meta['name'] === 'string' && meta['name'].trim()
        ? meta['name'].trim()
        : null;
  const avatarUrl =
    typeof meta['avatar_url'] === 'string' && meta['avatar_url'].trim()
      ? meta['avatar_url'].trim()
      : typeof meta['picture'] === 'string' && meta['picture'].trim()
        ? meta['picture'].trim()
        : null;
  const emailVerified = Boolean(
    sbUser.email_confirmed_at || meta['email_verified'] === true,
  );
  return {
    uid: sbUser.id,
    email: sbUser.email ?? null,
    displayName: fullName,
    photoURL: avatarUrl,
    emailVerified,
  };
}

function formatAuthError(err: unknown): string | null {
  const message = err instanceof Error ? err.message : String(err);
  if (/access_denied|cancelled|closed/i.test(message)) {
    return null;
  }
  if (/provider is not enabled|unsupported provider/i.test(message)) {
    return 'ការចូលដោយ Google មិនទាន់ត្រូវបានបើកក្នុង Supabase Auth ទេ។ សូមចូល Supabase Dashboard > Authentication > Providers > Google ហើយបើក Enable។';
  }
  if (/redirect_uri_mismatch|redirect/i.test(message)) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `URL «${origin}» មិនទាន់ត្រូវបានអនុញ្ញាតក្នុង Supabase Auth ទេ។ សូមបន្ថែមក្នុង Supabase Dashboard > Authentication > URL Configuration > Redirect URLs។`;
  }
  if (/network|fetch/i.test(message)) {
    return 'មានបញ្ហាការតភ្ជាប់អ៊ីនធឺណិត។ សូមពិនិត្យបណ្ដាញរបស់អ្នកហើយសាកល្បងម្ដងទៀត។';
  }
  return `មិនអាចចូលគណនី Google បានទេ (${message})។ សូមព្យាយាមម្ដងទៀត។`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(
    isSupabaseConfigured ? null : SUPABASE_MISSING_CONFIG_MESSAGE,
  );

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      setAuthError(SUPABASE_MISSING_CONFIG_MESSAGE);
      return;
    }

    let active = true;

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          const formatted = formatAuthError(error);
          if (formatted) setAuthError(formatted);
        }
        setUser(mapSupabaseUser(data.session?.user ?? null));
        setAuthReady(true);
      })
      .catch((err) => {
        if (!active) return;
        const formatted = formatAuthError(err);
        if (formatted) setAuthError(formatted);
        setAuthReady(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(mapSupabaseUser(session?.user ?? null));
      setAuthReady(true);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) {
      setAuthError(SUPABASE_MISSING_CONFIG_MESSAGE);
      return;
    }
    setSigningIn(true);
    setAuthError(null);
    try {
      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (error) {
        const formatted = formatAuthError(error);
        if (formatted) setAuthError(formatted);
      }
    } catch (err) {
      const formatted = formatAuthError(err);
      if (formatted) setAuthError(formatted);
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    if (!supabase) return;
    await supabase.auth.signOut();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authError,
        signingIn,
        signInWithGoogle,
        signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
