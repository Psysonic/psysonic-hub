import { useEffect, useState } from 'react';

/** What `load` brings, asked for once per `load`; the last answer stays while another one is on its way. */
export function useLoaded<T>(load: () => Promise<T | null>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void load().then((r) => {
      if (cancelled) return;
      setFailed(!r);
      if (r) setData(r);
    });

    return () => {
      cancelled = true;
    };
  }, [load]);

  return { data, failed };
}
