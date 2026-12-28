/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import AdminDashboard from './components/AdminDashboard.tsx';
import AppSplashOverlay from './components/AppSplashOverlay.tsx';
import BiometricLockGate from './components/BiometricLockGate.tsx';
import DynamicTournamentManage from './components/DynamicTournamentManage.tsx';
import DynamicTournamentView from './components/DynamicTournamentView.tsx';
import LandingPage from './components/LandingPage.tsx';
import UserPortal from './components/UserPortal.tsx';

function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const clean = normalizePath(pathname);
  const isAdmin = clean === '/adminss';

  useEffect(() => {
    const currentUrl = `${window.location.origin}${pathname === '/' ? '/' : pathname}`;
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical && !isAdmin) canonical.href = currentUrl;
    const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrl && !isAdmin) ogUrl.content = currentUrl;
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (robots) robots.content = isAdmin ? 'noindex, nofollow' : 'index, follow';

    document.title = isAdmin
      ? 'সুপার অ্যাডমিন | KhelaLive'
      : 'KhelaLive — লাইভ টুর্নামেন্ট ও নকআউট ব্র্যাকেট';
  }, [pathname, isAdmin]);

  const navigate = useCallback((to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
      setPathname(to);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const manageMatch = /^\/t\/([a-zA-Z0-9_-]+)\/manage$/.exec(clean);
  const viewMatch = /^\/t\/([a-zA-Z0-9_-]+)$/.exec(clean);

  let pageNode: React.ReactNode;
  if (isAdmin) {
    pageNode = <AdminDashboard onNavigatePublic={() => navigate('/')} />;
  } else if (clean === '/login') {
    pageNode = (
      <BiometricLockGate>
        <UserPortal mode="login" onNavigate={navigate} />
      </BiometricLockGate>
    );
  } else if (clean === '/dashboard') {
    pageNode = (
      <BiometricLockGate>
        <UserPortal mode="dashboard" onNavigate={navigate} />
      </BiometricLockGate>
    );
  } else if (manageMatch) {
    pageNode = (
      <BiometricLockGate>
        <DynamicTournamentManage slug={manageMatch[1]} onNavigate={navigate} />
      </BiometricLockGate>
    );
  } else if (viewMatch) {
    pageNode = <DynamicTournamentView slug={viewMatch[1]} onNavigate={navigate} />;
  } else {
    pageNode = <LandingPage onNavigate={navigate} />;
  }

  return (
    <>
      <AppSplashOverlay />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={clean}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          {pageNode}
        </motion.div>
      </AnimatePresence>
    </>
  );
}
