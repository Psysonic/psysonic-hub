import { useCallback, useEffect, useState } from 'react';

import { passwordInfo } from '../api/webPassword.ts';
import type { PasswordInfo } from '../types.ts';

/** The web login for the Settings page; `reload` after a change. */
export function usePasswordInfo(): { info: PasswordInfo | null; failed: boolean; reload: () => Promise<void> } {
  const [info, setInfo] = useState<PasswordInfo | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    const r = await passwordInfo();
    if ('error' in r) return setFailed(true);
    setFailed(false);
    setInfo(r);
  }, []);

  useEffect(() => {
    let cancelled = false;

    void passwordInfo().then((r) => {
      if (cancelled) return;
      if ('error' in r) setFailed(true);
      else setInfo(r);
    });

    return () => void (cancelled = true);
  }, []);

  return { info, failed, reload };
}
