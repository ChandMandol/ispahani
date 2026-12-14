/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import AdminDashboard from './components/AdminDashboard.tsx';
import PublicTournament from './components/PublicTournament.tsx';
import type { PublicTournamentState } from './types/tournament.ts';

function isAdminPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/admin' || clean === '/backend';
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
        // handled inside PublicTournament / AdminDashboard
      });
  }, []);

  useEffect(() => {
    const admin = isAdminPath(pathname);
    const currentUrl = `${window.location.origin}${pathname === '/' ? '/' : pathname}`;

    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical && !admin) {
      canonical.href = currentUrl;
    }

    const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrl && !admin) {
      ogUrl.content = currentUrl;
    }

    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (robots) {
      robots.content = admin ? 'noindex, nofollow' : 'index, follow';
    }

    document.title = admin
      ? 'অ্যাডমিন ড্যাশবোর্ড | আন্তবিশ্ববিদ্যালয় ফুটবল টুর্নামেন্ট-২০২৬'
      : 'ইস্পাহানি-প্রথম আলো আন্তবিশ্ববিদ্যালয় ফুটবল টুর্নামেন্ট-২০২৬';
  }, [pathname]);

  const navigate = (to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
      setPathname(to);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  if (isAdminPath(pathname)) {
    return <AdminDashboard onNavigatePublic={() => navigate('/')} />;
  }

  return <PublicTournament initialState={initialState} />;
}
