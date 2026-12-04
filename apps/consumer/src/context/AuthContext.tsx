import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthResponse, AuthUser } from '@gvr-mart/shared-types';
import { api, configureApiClient } from '../api/client';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  sendOtp: (phone: string, channel?: 'whatsapp' | 'sms') => Promise<SendOtpResult>;
  verifyOtp: (phone: string, code: string) => Promise<void>;
  loginWithTruecallerCode: (authorizationCode: string, codeVerifier: string) => Promise<void>;
  loginWithTruecallerToken: (phone: string, accessToken: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
}

export interface SendOtpResult {
  channel: 'whatsapp' | 'sms' | 'dev';
  expiresInMinutes: number;
  /** True when the code went by WhatsApp and SMS can be requested instead. */
  smsAvailable?: boolean;
  /** Only present when the backend runs with OTP_DEV_MODE (local development). */
  devOtp?: string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const STORAGE_KEY = 'gvrmart.auth.v1';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const tokensRef = useRef<{ accessToken: string | null; refreshToken: string | null }>({
    accessToken: null,
    refreshToken: null,
  });

  useEffect(() => {
    configureApiClient({
      getAccessToken: () => tokensRef.current.accessToken,
      refreshAccessToken: async () => {
        const rt = tokensRef.current.refreshToken;
        if (!rt) return null;
        try {
          const res = await api.post<{ accessToken: string }>('/auth/refresh', { refreshToken: rt });
          tokensRef.current.accessToken = res.accessToken;
          return res.accessToken;
        } catch {
          return null;
        }
      },
      onAuthFailure: () => {
        setUser(null);
        tokensRef.current = { accessToken: null, refreshToken: null };
        AsyncStorage.removeItem(STORAGE_KEY);
      },
    });

    (async () => {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AuthResponse;
        tokensRef.current = { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
        setUser(parsed.user);
      }
      setIsLoading(false);
    })();
  }, []);

  const startSession = async (res: AuthResponse) => {
    tokensRef.current = { accessToken: res.accessToken, refreshToken: res.refreshToken };
    setUser(res.user);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(res));
  };

  const sendOtp = (phone: string, channel?: 'whatsapp' | 'sms') =>
    api.post<SendOtpResult>('/auth/send-otp', { phone, context: 'CONSUMER', channel });

  const verifyOtp = async (phone: string, code: string) => {
    await startSession(await api.post<AuthResponse>('/auth/verify-otp', { phone, code }));
  };

  const loginWithTruecallerCode = async (authorizationCode: string, codeVerifier: string) => {
    await startSession(
      await api.post<AuthResponse>('/auth/truecaller/oauth', { authorizationCode, codeVerifier, context: 'CONSUMER' }),
    );
  };

  const loginWithTruecallerToken = async (phone: string, accessToken: string, name: string) => {
    await startSession(
      await api.post<AuthResponse>('/auth/truecaller/verify', { phone, accessToken, name, context: 'CONSUMER' }),
    );
  };

  const logout = async () => {
    tokensRef.current = { accessToken: null, refreshToken: null };
    setUser(null);
    await AsyncStorage.removeItem(STORAGE_KEY);
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, sendOtp, verifyOtp, loginWithTruecallerCode, loginWithTruecallerToken, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
