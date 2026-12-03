import { SyncCard } from '../sync/SyncCard.tsx';
import { ConnectCard } from './ConnectCard.tsx';
import { QuickConnectCard } from './QuickConnectCard.tsx';

export function SettingsPage() {
  return (
    <>
      <ConnectCard />
      <QuickConnectCard />
      <SyncCard />
    </>
  );
}
