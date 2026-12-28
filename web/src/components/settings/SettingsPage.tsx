import { useState } from 'react';

import { SyncCard } from '../sync/SyncCard.tsx';
import { ConnectCard } from './ConnectCard.tsx';
import { PasswordCard } from './PasswordCard.tsx';
import { QuickConnectCard } from './QuickConnectCard.tsx';
import { StatsDataCard } from './StatsDataCard.tsx';
import { StatsImportCard } from './StatsImportCard.tsx';

/** Both cards change the same data; each reads it again after the other changed it. */
function StatsCards() {
  const [imports, setImports] = useState(0);
  const [data, setData] = useState(0);

  return (
    <div id="statsCards">
      <StatsImportCard key={`import-${data}`} onChanged={() => setImports((n) => n + 1)} />
      <StatsDataCard key={`data-${imports}`} onChanged={() => setData((n) => n + 1)} />
    </div>
  );
}

export function SettingsPage() {
  return (
    <>
      <ConnectCard />
      <QuickConnectCard />
      <PasswordCard />
      <StatsCards />
      <SyncCard />
    </>
  );
}
