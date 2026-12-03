import { useEffect, useState } from 'react';

/** The slogan (not translated: it is the brand's) and the running hub's version. */
export function Footer() {
  const [version, setVersion] = useState('');

  useEffect(() => {
    let cancelled = false;

    fetch('/health')
      .then((r) => r.json() as Promise<{ version?: unknown }>)
      .then((h) => {
        if (!cancelled && typeof h.version === 'string') setVersion(h.version);
      })
      .catch(() => {});

    return () => void (cancelled = true);
  }, []);

  return <footer>Unleash your Music{version && <> · v{version}</>}</footer>;
}
