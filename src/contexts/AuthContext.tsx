'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { auth, db, initAnalytics } from '@/lib/firebase';
import { Collections } from '@/lib/collections';
import type { RoleKey } from '@/lib/auth/permissions';

export type RestaurantName = string;

export interface RestaurantProfile {
  name: RestaurantName;
  fullName: string;
  code: string;
  address: string;
  managerName: string;
  managerInitials: string;
  email: string;
  color: string;
  scale: number;
  foodCostPct: number;
}

export const NEW_RESTAURANTS: RestaurantProfile[] = [];
export const NEW_RESTAURANT_NAMES: RestaurantName[] = [];
export const ALL_RESTAURANT_NAMES: RestaurantName[] = [];

export function getRestaurantProfile(): RestaurantProfile | undefined {
  return undefined;
}

export interface SessionUser {
  id: string;
  role: string;
  roleKey: RoleKey;
  name: string;
  email: string;
  initials: string;
  color: string;
  /** null = access to all locations; otherwise locked to a single restaurant */
  restaurant: RestaurantName | null;
  restaurantId: string | null;
  isCentralKitchen?: boolean;
  isSuperAdmin?: boolean;
}

const SUPER_ADMIN_EMAILS = new Set([
  'mfopssuperadmin@gmail.coom',
  'mfopssuperadmin@gmail.com',
]);

function computeInitials(nameOrEmail: string): string {
  const parts = nameOrEmail.trim().split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || 'MF').toUpperCase();
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

function inferRoleKey(role: string, isSuperAdmin?: boolean, isCentralKitchen?: boolean, restaurant?: string | null): RoleKey {
  if (isSuperAdmin) return 'superadmin';
  const r = role.toLowerCase();
  if (r.includes('super')) return 'superadmin';
  if (r.includes('chef')) return 'chef';
  if (r.includes('finance') || r.includes('auditor')) return 'finance';
  if (r.includes('kitchen') || isCentralKitchen) return 'kitchen_admin';
  if (!restaurant) return 'superadmin';
  return 'restaurant_manager';
}

async function resolveFirebaseSessionUser(fbUser: FirebaseUser): Promise<SessionUser> {
  const email = (fbUser.email ?? '').trim().toLowerCase();
  const isSuper = SUPER_ADMIN_EMAILS.has(email);

  try {
    const byUid = await withTimeout(getDoc(doc(db, Collections.USERS, fbUser.uid)), 1200);
    if (byUid.exists()) {
      const data = byUid.data() as Partial<SessionUser>;
      const name = data.name || fbUser.displayName || email || 'User';
      const role = data.role || (isSuper ? 'SaaS Super Admin' : 'User');
      const restaurant = (data.restaurant ?? null) as string | null;
      return {
        id: fbUser.uid,
        role,
        roleKey: data.roleKey || inferRoleKey(role, data.isSuperAdmin ?? isSuper, data.isCentralKitchen, restaurant),
        name,
        email: data.email || email,
        initials: data.initials || computeInitials(name),
        color: data.color || '#ED1C24',
        restaurant,
        restaurantId: data.restaurantId ?? null,
        isCentralKitchen: data.isCentralKitchen,
        isSuperAdmin: data.isSuperAdmin ?? isSuper,
      };
    }

    if (email) {
      const byEmail = await withTimeout(
        getDocs(query(collection(db, Collections.USERS), where('email', '==', email), limit(1))),
        1200
      );
      if (!byEmail.empty) {
        const data = byEmail.docs[0].data() as Partial<SessionUser>;
        const name = data.name || fbUser.displayName || email;
        const role = data.role || (isSuper ? 'SaaS Super Admin' : 'User');
        const restaurant = (data.restaurant ?? null) as string | null;
        return {
          id: fbUser.uid,
          role,
          roleKey: data.roleKey || inferRoleKey(role, data.isSuperAdmin ?? isSuper, data.isCentralKitchen, restaurant),
          name,
          email: data.email || email,
          initials: data.initials || computeInitials(name),
          color: data.color || '#ED1C24',
          restaurant,
          restaurantId: data.restaurantId ?? null,
          isCentralKitchen: data.isCentralKitchen,
          isSuperAdmin: data.isSuperAdmin ?? isSuper,
        };
      }
    }
  } catch {
    // Firestore unavailable or rules not yet provisioned; fall through
  }

  if (isSuper) {
    return {
      id: fbUser.uid,
      role: 'SaaS Super Admin',
      roleKey: 'superadmin',
      name: fbUser.displayName || 'MadrasOps Super Admin',
      email,
      initials: 'SA',
      color: '#ED1C24',
      restaurant: null,
      restaurantId: null,
      isSuperAdmin: true,
    };
  }

  const displayName = fbUser.displayName || email.split('@')[0] || 'Authenticated User';
  return {
    id: fbUser.uid,
    role: 'Restaurant Manager',
    roleKey: 'restaurant_manager',
    name: displayName,
    email,
    initials: computeInitials(displayName),
    color: '#2563EB',
    restaurant: null,
    restaurantId: null,
  };
}

export interface LocationChoice {
  id: string;
  name: string;
  email: string;
}

export class LocationSelectionRequiredError extends Error {
  choices: LocationChoice[];
  constructor(choices: LocationChoice[]) {
    super('Multiple restaurant outlets match these credentials.');
    this.name = 'LocationSelectionRequiredError';
    this.choices = choices;
  }
}

interface AuthContextValue {
  user: SessionUser | null;
  ready: boolean;
  lockedRestaurant: RestaurantName | null;
  lockedRestaurantId: string | null;
  selectedRestaurantId: string;
  setSelectedRestaurantId: (id: string) => void;
  loginWithEmail: (
    email: string,
    password: string,
    rememberMe?: boolean,
    restaurantId?: string
  ) => Promise<SessionUser>;
  sendPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  ready: false,
  lockedRestaurant: null,
  lockedRestaurantId: null,
  selectedRestaurantId: 'all',
  setSelectedRestaurantId: () => {},
  loginWithEmail: async () => {
    throw new Error('AuthProvider not mounted');
  },
  sendPasswordReset: async () => {
    throw new Error('AuthProvider not mounted');
  },
  logout: async () => {},
});

const SELECTED_RESTAURANT_KEY = 'madrasops-selected-restaurant';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);
  const [selectedRestaurantId, setSelectedRestaurantIdState] = useState<string>('all');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SELECTED_RESTAURANT_KEY);
      if (saved) setSelectedRestaurantIdState(saved);
    } catch {
      // ignore
    }
  }, []);

  const setSelectedRestaurantId = useCallback((id: string) => {
    setSelectedRestaurantIdState(id);
    try {
      localStorage.setItem(SELECTED_RESTAURANT_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void initAnalytics();
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (fbUser) {
        const resolved = await resolveFirebaseSessionUser(fbUser);
        if (!active) return;
        setUser(resolved);
        setReady(true);
        void fbUser
          .getIdToken()
          .then((idToken) =>
            fetch('/api/auth/firebase-session', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken, rememberMe: true }),
            })
          )
          .catch(() => {});
        return;
      }

      // Check server-verified restaurant/CK session cookie
      try {
        const res = await fetch('/api/auth/session', { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as { user: SessionUser | null };
          if (active && data.user) {
            setUser(data.user);
            if (data.user.restaurantId) {
              setSelectedRestaurantIdState(data.user.restaurantId);
            }
            setReady(true);
            return;
          }
        }
      } catch {
        // ignore
      }

      if (active) {
        setUser(null);
        setReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const loginWithEmail = useCallback(
    async (
      email: string,
      password: string,
      rememberMe = true,
      restaurantId?: string
    ): Promise<SessionUser> => {
      const trimmed = email.trim();

      // Try server-side restaurant/CK credential verification first if not a superadmin email,
      // or try Firebase Auth first for standard Firebase Auth accounts
      if (trimmed.includes('@')) {
        try {
          await setPersistence(
            auth,
            rememberMe ? browserLocalPersistence : browserSessionPersistence
          );
          const cred = await signInWithEmailAndPassword(auth, trimmed, password);
          const idToken = await cred.user.getIdToken();
          await fetch('/api/auth/firebase-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken, rememberMe }),
          }).catch(() => {});
          const resolved = await resolveFirebaseSessionUser(cred.user);
          setUser(resolved);
          if (resolved.restaurantId) {
            setSelectedRestaurantIdState(resolved.restaurantId);
          }
          setReady(true);
          return resolved;
        } catch (fbErr) {
          const code =
            typeof fbErr === 'object' && fbErr !== null && 'code' in fbErr
              ? String((fbErr as { code: unknown }).code)
              : '';
          // Fall through to Central Kitchen / Restaurant server login on credential mismatch
          if (
            code !== 'auth/invalid-credential' &&
            code !== 'auth/user-not-found' &&
            code !== 'auth/wrong-password' &&
            code !== 'auth/configuration-not-found'
          ) {
            throw fbErr;
          }
        }
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, password, rememberMe, restaurantId }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        user?: SessionUser;
        requiresLocationPick?: boolean;
        choices?: LocationChoice[];
        error?: string;
      };
      if (body.requiresLocationPick && Array.isArray(body.choices) && body.choices.length > 0) {
        throw new LocationSelectionRequiredError(body.choices);
      }
      if (!res.ok || !body.user) {
        throw new Error(body.error || 'Invalid email or password.');
      }

      setUser(body.user);
      if (body.user.restaurantId) {
        setSelectedRestaurantIdState(body.user.restaurantId);
      }
      setReady(true);
      return body.user;
    },
    []
  );

  const sendPasswordReset = useCallback(async (email: string): Promise<void> => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    await Promise.allSettled([
      signOut(auth),
      fetch('/api/auth/logout', { method: 'POST' }),
    ]);
    setUser(null);
  }, []);

  const lockedRestaurant = user?.restaurant ?? null;
  const lockedRestaurantId = user?.restaurantId ?? null;
  const effectiveSelectedRestaurantId = lockedRestaurantId ?? selectedRestaurantId;

  return (
    <AuthContext.Provider
      value={{
        user,
        ready,
        lockedRestaurant,
        lockedRestaurantId,
        selectedRestaurantId: effectiveSelectedRestaurantId,
        setSelectedRestaurantId,
        loginWithEmail,
        sendPasswordReset,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export function useScopedRestaurant(): RestaurantName | null {
  const { lockedRestaurant } = useAuth();
  return lockedRestaurant;
}

export function matchesScope(scope: RestaurantName | null, value: string | undefined | null): boolean {
  if (!scope) return true;
  return (value ?? '').toLowerCase().includes(scope.toLowerCase());
}
