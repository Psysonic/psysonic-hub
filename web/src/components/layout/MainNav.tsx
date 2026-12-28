import { ChartColumn, Play, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useHubStore } from '../../store/useHubStore.ts';
import type { Page } from '../../types.ts';

const AREAS: { page: Page; label: string; Icon: typeof Play }[] = [
  { page: 'remote', label: 'nav.remote', Icon: Play },
  { page: 'stats', label: 'nav.stats', Icon: ChartColumn },
  { page: 'settings', label: 'settings.title', Icon: Settings2 },
];

/** The page's three areas. */
export function MainNav() {
  const { t } = useTranslation();
  const current = useHubStore((s) => s.page);

  return (
    <nav className="main-nav" aria-label={t('nav.areas')}>
      {AREAS.map(({ page, label, Icon }) => (
        <button
          key={page}
          type="button"
          aria-current={page === current ? 'page' : undefined}
          onClick={() => useHubStore.setState({ page })}
        >
          <Icon aria-hidden="true" />
          {t(label)}
        </button>
      ))}
    </nav>
  );
}
