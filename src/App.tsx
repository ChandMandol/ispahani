/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import AdminDashboard from './components/AdminDashboard.tsx';
import DynamicTournamentManage from './components/DynamicTournamentManage.tsx';
import DynamicTournamentView from './components/DynamicTournamentView.tsx';
import LandingPage from './components/LandingPage.tsx';
import PublicTournament from './components/PublicTournament.tsx';
import UserPortal from './components/UserPortal.tsx';
import type { PublicTournamentState } from './types/tournament.ts';

function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [initialState, setInitialState] = useState<PublicTournamentState | null>(null);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    fetch('/api/tournament', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PublicTournamentState | null) => {
        if (data) setInitialState(data);
      })
      .catch(() => {
        // handled inside PublicTournament
      });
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
      ? 'অ্যাডমিন ড্যাশবোর্ড | KhelaLive'
      : clean === '/ispahani'
        ? 'ইস্পাহানি-প্রথম আলো আন্তবিশ্ববিদ্যালয় ফুটবল টুর্নামেন্ট-২০২৬'
        : 'KhelaLive — লাইভ টুর্নামেন্ট ও নকআউট ব্র্যাকেট';
  }, [pathname, isAdmin, clean]);

  const navigate = useCallback((to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
      setPathname(to);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  if (isAdmin) {
    return <AdminDashboard onNavigatePublic={() => navigate('/')} />;
  }

  if (clean === '/login') {
    return <UserPortal mode="login" onNavigate={navigate} />;
  }

  if (clean === '/dashboard') {
    return <UserPortal mode="dashboard" onNavigate={navigate} />;
  }

  const manageMatch = /^\/t\/([a-zA-Z0-9_-]+)\/manage$/.exec(clean);
  if (manageMatch) {
    return <DynamicTournamentManage slug={manageMatch[1]} onNavigate={navigate} />;
  }

  const viewMatch = /^\/t\/([a-zA-Z0-9_-]+)$/.exec(clean);
  if (viewMatch) {
    return <DynamicTournamentView slug={viewMatch[1]} onNavigate={navigate} />;
  }

  if (clean === '/ispahani') {
    return <PublicTournament initialState={initialState} onNavigate={navigate} />;
  }

  return <LandingPage onNavigate={navigate} />;
}
