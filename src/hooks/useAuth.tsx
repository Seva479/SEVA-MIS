import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  apiFetch,
  getCustomSessionToken,
  setActAsUserId,
  setCustomSessionToken,
} from '../lib/api';
import { googleSignIn, logoutGoogle, subscribeAuthState } from '../lib/firebase';

export type AppRole =
  | 'SUPER_ADMIN'
  | 'NGO_ADMIN'
  | 'NGO_STAFF'
  | 'PROJECT_MANAGER'
  | 'FIELD_COORDINATOR'
  | 'FIELD_USER'
  | 'ME_OFFICER'
  | 'DATA_ENTRY_OPERATOR'
  | 'REPORT_VIEWER'
  | 'DATA_ENUMERATOR'
  | 'REPORT_REVIEWER'
  | 'DONOR_VIEWER';

export interface UserProfile {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  name: string;
  email: string;
  phone: string | null;
  role: AppRole;
  designation?: string | null;
  assignedDistrict?: string | null;
  assignedTaluka?: string | null;
  assignedVillages?: string[];
  status: string;
  mfaEnabled: boolean;
  mustChangePassword?: boolean;
  permissions: string[];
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
  authMethod?: 'google' | 'password_email' | 'password_mobile';
  canSwitchRoles: boolean;
  switcherAccounts: SwitcherAccount[];
}

interface AuthContextValue {
  firebaseUser: User | null;
  authUser: UserProfile | null;
  user: UserProfile | null; // effectiveUser
  authMethod: 'google' | 'password_email' | 'password_mobile' | null;
  canSwitchRoles: boolean;
  switcherAccounts: SwitcherAccount[];
  loading: boolean;
  signingIn: boolean;
  error: string | null;
  clearError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithPassword: (
    method: 'email' | 'mobile',
    identifier: string,
    password: string
  ) => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<void>;
  requestPasswordReset: (identifier: string) => Promise<string>;
  confirmPasswordReset: (
    identifier: string,
    resetToken: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<void>;
  signOut: () => Promise<void>;
  switchAccount: (userId: string | null) => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authMethod, setAuthMethod] = useState<'google' | 'password_email' | 'password_mobile' | null>(null);
  const [canSwitchRoles, setCanSwitchRoles] = useState(false);
  const [switcherAccounts, setSwitcherAccounts] = useState<SwitcherAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = async () => {
    try {
      setError(null);
      const data = await apiFetch<AuthMeResponse>('/api/auth/me');
      setAuthUser({
        ...data.authUser,
        permissions: data.authUser.permissions || [],
      });
      setUser({
        ...data.effectiveUser,
        permissions: data.effectiveUser.permissions || [],
      });
      setAuthMethod(data.authMethod || (getCustomSessionToken() ? 'password_email' : 'google'));
      setCanSwitchRoles(data.canSwitchRoles);
      setSwitcherAccounts(data.switcherAccounts || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load your profile';
      setError(msg);
      setCustomSessionToken(null);
      setUser(null);
      setAuthUser(null);
      setAuthMethod(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const unsub = subscribeAuthState((fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        if (!getCustomSessionToken()) {
          void loadProfile();
        }
      } else if (!getCustomSessionToken()) {
        setActAsUserId(null);
        setAuthUser(null);
        setUser(null);
        setAuthMethod(null);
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
      setCustomSessionToken(null);
      await googleSignIn();
      await loadProfile();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithPassword = async (
    method: 'email' | 'mobile',
    identifier: string,
    password: string
  ) => {
    setSigningIn(true);
    setError(null);
    try {
      const res = await apiFetch<{
        token: string;
        expiresAt: string;
        mustChangePassword: boolean;
        role: AppRole;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ method, identifier: identifier.trim(), password }),
      });
      setCustomSessionToken(res.token);
      setActAsUserId(null);
      await loadProfile();
    } catch (err: unknown) {
      setCustomSessionToken(null);
      const msg = err instanceof Error ? err.message : 'Invalid login credentials.';
      setError(msg);
      throw err;
    } finally {
      setSigningIn(false);
    }
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ) => {
    await apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
    await loadProfile();
  };

  const requestPasswordReset = async (identifier: string): Promise<string> => {
    const res = await apiFetch<{ requested: boolean; message: string }>('/api/auth/reset-request', {
      method: 'POST',
      body: JSON.stringify({ identifier: identifier.trim() }),
    });
    return res.message;
  };

  const confirmPasswordReset = async (
    identifier: string,
    resetToken: string,
    newPassword: string,
    confirmPassword: string
  ) => {
    await apiFetch('/api/auth/reset-confirm', {
      method: 'POST',
      body: JSON.stringify({
        identifier: identifier.trim(),
        resetToken: resetToken.trim(),
        newPassword,
        confirmPassword,
      }),
    });
  };

  const signOut = async () => {
    try {
      if (getCustomSessionToken()) {
        await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
      }
    } finally {
      setCustomSessionToken(null);
      setActAsUserId(null);
      await logoutGoogle().catch(() => undefined);
      setAuthUser(null);
      setUser(null);
      setAuthMethod(null);
      setCanSwitchRoles(false);
      setSwitcherAccounts([]);
    }
  };

  const switchAccount = async (userId: string | null) => {
    setActAsUserId(userId);
    setLoading(true);
    await loadProfile();
  };

  const hasPermission = (perm: string): boolean => {
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return (user.permissions || []).includes(perm);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authUser,
        user,
        authMethod,
        canSwitchRoles,
        switcherAccounts,
        loading,
        signingIn,
        error,
        clearError: () => setError(null),
        signInWithGoogle,
        signInWithPassword,
        changePassword,
        requestPasswordReset,
        confirmPasswordReset,
        signOut,
        switchAccount,
        refreshProfile: loadProfile,
        hasPermission,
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
