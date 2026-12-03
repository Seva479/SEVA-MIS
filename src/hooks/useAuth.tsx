import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { apiFetch, setActAsUserId } from '../lib/api';
import { googleSignIn, logoutGoogle, subscribeAuthState } from '../lib/firebase';

export type AppRole = 'SUPER_ADMIN' | 'NGO_ADMIN' | 'FIELD_USER';

export interface UserProfile {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  name: string;
  email: string;
  phone: string | null;
  role: AppRole;
  status: string;
  mfaEnabled: boolean;
}

export interface SwitcherAccount {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  organizationName: string | null;
}

interface AuthMeResponse {
  authUser: UserProfile;
  effectiveUser: UserProfile;
  canSwitchRoles: boolean;
  switcherAccounts: SwitcherAccount[];
}

interface AuthContextValue {
  firebaseUser: User | null;
  authUser: UserProfile | null;
  user: UserProfile | null; // effectiveUser
  canSwitchRoles: boolean;
  switcherAccounts: SwitcherAccount[];
  loading: boolean;
  signingIn: boolean;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  switchAccount: (userId: string | null) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [canSwitchRoles, setCanSwitchRoles] = useState(false);
  const [switcherAccounts, setSwitcherAccounts] = useState<SwitcherAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = async () => {
    try {
      setError(null);
      const data = await apiFetch<AuthMeResponse>('/api/auth/me');
      setAuthUser(data.authUser);
      setUser(data.effectiveUser);
      setCanSwitchRoles(data.canSwitchRoles);
      setSwitcherAccounts(data.switcherAccounts || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load your profile';
      setError(msg);
      setUser(null);
      setAuthUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const unsub = subscribeAuthState((fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        void loadProfile();
      } else {
        setActAsUserId(null);
        setAuthUser(null);
        setUser(null);
        setCanSwitchRoles(false);
        setSwitcherAccounts([]);
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await googleSignIn();
      await loadProfile();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    setActAsUserId(null);
    await logoutGoogle();
    setAuthUser(null);
    setUser(null);
  };

  const switchAccount = async (userId: string | null) => {
    setActAsUserId(userId);
    setLoading(true);
    await loadProfile();
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authUser,
        user,
        canSwitchRoles,
        switcherAccounts,
        loading,
        signingIn,
        error,
        signInWithGoogle,
        signOut,
        switchAccount,
        refreshProfile: loadProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
