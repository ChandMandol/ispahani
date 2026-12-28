import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';

const BIOMETRIC_PREF_KEY = 'khelalive_biometric_lock';
const DEFAULT_API_BASE = 'https://khelalive24.vercel.app';

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function getApiBaseUrl(): string {
  const envBase = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_API_BASE_URL?.trim();
  const base = envBase || DEFAULT_API_BASE;
  return base.replace(/\/+$/, '');
}

export function getPublicTournamentUrl(slug: string): string {
  if (typeof window === 'undefined' || isNativeApp() || window.location.hostname === 'localhost') {
    return `${getApiBaseUrl()}/t/${slug}`;
  }
  return `${window.location.origin}/t/${slug}`;
}

/**
 * When running inside Capacitor Android/iOS, routes relative `/api/...` fetch calls
 * to the live backend URL so web and mobile share the exact same PostgreSQL database.
 */
export function installNativeFetchBridge(): void {
  if (!isNativeApp() || typeof window === 'undefined') return;
  if (
    window.location.hostname !== 'localhost' &&
    window.location.protocol !== 'capacitor:'
  ) {
    return;
  }
  const origFetch = window.fetch.bind(window);
  const apiBase = getApiBaseUrl();

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input === 'string' && input.startsWith('/api')) {
      return origFetch(`${apiBase}${input}`, init);
    }
    if (input instanceof Request && input.url.startsWith(`${window.location.origin}/api`)) {
      const path = input.url.slice(window.location.origin.length);
      return origFetch(new Request(`${apiBase}${path}`, input), init);
    }
    return origFetch(input, init);
  };
}

export async function initNativeChrome(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#060a1a' });
  } catch {
    // ignore on unsupported platforms
  }
}

export function isBiometricLockEnabled(): boolean {
  try {
    return localStorage.getItem(BIOMETRIC_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setBiometricLockEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(BIOMETRIC_PREF_KEY, '1');
    else localStorage.removeItem(BIOMETRIC_PREF_KEY);
  } catch {
    // ignore
  }
}

export async function checkBiometricAvailable(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const info = await BiometricAuth.checkBiometry();
    return Boolean(info.isAvailable || info.strongBiometryIsAvailable || info.deviceIsSecure);
  } catch {
    return false;
  }
}

export async function promptBiometricUnlock(reason = 'KhelaLive অ্যাকাউন্ট আনলক করুন'): Promise<boolean> {
  if (!isNativeApp()) return true;
  try {
    await BiometricAuth.authenticate({
      reason,
      cancelTitle: 'বাতিল',
      allowDeviceCredential: true,
      iosFallbackTitle: 'পাসকোড ব্যবহার করুন',
      androidTitle: 'KhelaLive সিকিউরিটি',
      androidSubtitle: reason,
    });
    return true;
  } catch {
    return false;
  }
}

export async function openNativeGoogleOAuth(): Promise<void> {
  if (!isNativeApp()) return;
  const url = `${getApiBaseUrl()}/api/auth/google/oauth?app=1`;
  await Browser.open({ url, presentationStyle: 'popover' });
}

export function listenNativeAuthCallback(
  onResult: (payload: { token?: string; error?: string }) => void
): () => void {
  if (!isNativeApp()) return () => {};
  let removed = false;
  const handlePromise = CapApp.addListener('appUrlOpen', ({ url }) => {
    if (removed || !url.startsWith('com.khelalive.app://auth')) return;
    Browser.close().catch(() => {});
    try {
      const parsed = new URL(url);
      const token = parsed.searchParams.get('token') ?? undefined;
      const error = parsed.searchParams.get('error') ?? undefined;
      onResult({ token, error });
    } catch {
      onResult({ error: 'invalid_callback' });
    }
  });
  return () => {
    removed = true;
    void handlePromise.then((h) => h.remove());
  };
}
