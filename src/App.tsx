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
