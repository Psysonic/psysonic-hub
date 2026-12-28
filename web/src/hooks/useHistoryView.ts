import { useCallback, useEffect, useState } from 'react';

const read = (key: string): unknown => (history.state as Record<string, unknown> | null)?.[key];

/** A view opened on top of the page, which the browser's back button closes again. */
export function useHistoryView<T extends string>(key: string) {
  const [view, setView] = useState<T | null>(null);

  useEffect(() => {
    const follow = () => setView((read(key) as T | undefined) ?? null);
    addEventListener('popstate', follow);
    return () => removeEventListener('popstate', follow);
  }, [key]);

  const open = useCallback(
    (next: T) => {
      history.pushState({ [key]: next }, '');
      setView(next);
    },
    [key],
  );

  const close = useCallback(() => {
    if (read(key)) history.back();
    else setView(null);
  }, [key]);

  return { view, open, close };
}
