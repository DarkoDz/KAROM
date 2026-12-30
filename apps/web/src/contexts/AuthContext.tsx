import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setCsrfToken } from '../lib/api.ts';

export type AdminRole = 'OWNER' | 'ADMIN' | 'MODERATOR' | 'VIEWER';
export type UiAccentColor = 'blue' | 'purple' | 'red' | 'emerald' | 'amber' | 'cyan' | 'custom';
export type ThemePreset =
  | 'futuristic-dark'
  | 'obsidian'
  | 'midnight'
  | 'blue'
  | 'purple'
  | 'red'
  | 'emerald'
  | 'cyan'
  | 'custom';

export interface AdminUiPreferences {
  accentColor: UiAccentColor;
  themePreset: ThemePreset;
  primaryColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  cardColor?: string;
  borderColor?: string;
  textColor?: string;
  iconColor?: string;
  gradientColor?: string;
  glowIntensity?: number;
  cardRadius?: number;
  borderRadius?: number;
  borderThickness?: number;
  cardAppearance?: 'glass' | 'solid' | 'elevated';
  shadowIntensity?: number;
  transparency?: number;
}

export interface AdminProfile {
  id: string;
  discordUserId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: AdminRole;
  isActive: boolean;
  uiPreferences?: AdminUiPreferences;
  lastLoginAt: string | null;
}

interface AuthContextValue {
  admin: AdminProfile | null;
  activeServerId: string | null;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  canEditConfig: boolean;
  canReviewCases: boolean;
  isOwner: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await apiRequest<{
        admin: AdminProfile;
        csrfToken: string;
        activeServerId: string;
      }>('/auth/me');
      setAdmin(data.admin);
      setActiveServerId(data.activeServerId);
      setCsrfToken(data.csrfToken);
    } catch {
      setAdmin(null);
      setActiveServerId(null);
      setCsrfToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } finally {
      setAdmin(null);
      setCsrfToken(null);
    }
  }, []);

  const canEditConfig = admin?.role === 'OWNER' || admin?.role === 'ADMIN';
  const canReviewCases =
    admin?.role === 'OWNER' || admin?.role === 'ADMIN' || admin?.role === 'MODERATOR';
  const isOwner = admin?.role === 'OWNER';

  return (
    <AuthContext.Provider
      value={{
        admin,
        activeServerId,
        loading,
        refreshAuth,
        logout,
        canEditConfig,
        canReviewCases,
        isOwner,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
