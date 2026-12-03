import { useEffect } from 'react';

import { Footer } from './components/layout/Footer.tsx';
import { Header } from './components/layout/Header.tsx';
import { RemotePage } from './components/layout/RemotePage.tsx';
import { LoginCard } from './components/login/LoginCard.tsx';
import { SettingsPage } from './components/settings/SettingsPage.tsx';
import { startSession } from './hub/startSession.ts';
import { useHubStore } from './store/useHubStore.ts';

export function App() {
  const loginVisible = useHubStore((s) => s.login.visible);
  const welcomed = useHubStore((s) => s.welcomed);
  const page = useHubStore((s) => s.page);

  useEffect(() => void startSession(), []);

  return (
    <main className={`page-${page}`}>
      <Header />
      {loginVisible && <LoginCard />}
      {!loginVisible && welcomed && page === 'remote' && <RemotePage />}
      {!loginVisible && welcomed && page === 'settings' && <SettingsPage />}
      <Footer />
    </main>
  );
}
