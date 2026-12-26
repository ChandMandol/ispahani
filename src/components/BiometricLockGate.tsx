import { useCallback, useEffect, useState } from 'react';
import { Fingerprint, Lock, LogOut } from 'lucide-react';
import {
  isBiometricLockEnabled,
  isNativeApp,
  promptBiometricUnlock,
} from '../utils/nativeApp.ts';
import { getStoredUserToken, setStoredUserToken } from './UserPortal.tsx';

export default function BiometricLockGate({ children }: { children: React.ReactNode }) {
  const [locked, setLocked] = useState<boolean>(
    () => isNativeApp() && isBiometricLockEnabled() && Boolean(getStoredUserToken())
  );
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const unlock = useCallback(async () => {
    setChecking(true);
    setErrorMsg(null);
    const ok = await promptBiometricUnlock('আপনার KhelaLive অ্যাকাউন্ট আনলক করুন');
    setChecking(false);
    if (ok) {
      setLocked(false);
    } else {
      setErrorMsg('ফিঙ্গারপ্রিন্ট যাচাই সম্পন্ন হয়নি। আবার চেষ্টা করুন।');
    }
  }, []);

  useEffect(() => {
    if (locked) {
      void unlock();
    }
  }, [locked, unlock]);

  if (!locked) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#0b1128]/95 p-6 sm:p-8 shadow-2xl text-center space-y-6">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/logo.png"
            alt="KhelaLive"
            className="h-12 w-auto object-contain rounded-xl"
          />
          <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 grid place-items-center text-cyan-300 shadow-lg">
            <Fingerprint className="w-9 h-9" />
          </div>
          <div className="space-y-1">
            <h1 className="font-bangla-display text-xl font-bold text-white flex items-center justify-center gap-1.5">
              <Lock className="w-4 h-4 text-[#ffcf4a]" />
              অ্যাপ লক করা আছে
            </h1>
            <p className="text-xs text-[#8d97c4]">
              ড্যাশবোর্ডে প্রবেশ করতে ফোনের ফিঙ্গারপ্রিন্ট বা পাসকোড দিয়ে আনলক করুন।
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void unlock()}
            className="w-full min-h-[46px] rounded-xl font-semibold text-sm bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Fingerprint className="w-4 h-4" />
            {checking ? 'যাচাই হচ্ছে...' : 'ফিঙ্গারপ্রিন্ট দিয়ে আনলক করুন'}
          </button>

          <button
            type="button"
            onClick={() => {
              setStoredUserToken(null);
              setLocked(false);
              window.location.href = '/login';
            }}
            className="w-full min-h-[40px] rounded-xl text-xs font-medium border border-white/15 bg-white/[0.05] text-slate-300 hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            পাসওয়ার্ড দিয়ে পুনরায় লগইন
          </button>
        </div>
      </div>
    </div>
  );
}
