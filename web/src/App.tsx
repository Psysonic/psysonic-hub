import { type ComponentType, useEffect } from 'react';

import { Footer } from './components/layout/Footer.tsx';
import { Header } from './components/layout/Header.tsx';
import { RemotePage } from './components/layout/RemotePage.tsx';
import { LoginCard } from './components/login/LoginCard.tsx';
import { SettingsPage } from './components/settings/SettingsPage.tsx';
import { StatsPage } from './components/stats/StatsPage.tsx';
import { startSession } from './hub/startSession.ts';
import { useHubStore } from './store/useHubStore.ts';
import type { Page } from './types.ts';

const PAGES: Record<Page, ComponentType> = { remote: RemotePage, stats: StatsPage, settings: SettingsPage };

export function App() {
  const loginVisible = useHubStore((s) => s.login.visible);
  const welcomed = useHubStore((s) => s.welcomed);
  const page = useHubStore((s) => s.page);
  const PageView = PAGES[page];

  useEffect(() => void startSession(), []);

  return (
    <main className={`page-${page}`}>
      <Header />
      {loginVisible && <LoginCard />}
      {!loginVisible && welcomed && <PageView />}
      <Footer />
    </main>
  );
}
