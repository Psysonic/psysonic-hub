import { expect, it } from 'vitest';

import enJson from './en.json';

// Every language has the web password texts (Settings → Web sign-in, "Forgot your password?"), with the
// same {{placeholders}} as English and every plural form its language needs.
const en: Record<string, string> = enJson;
const locales = import.meta.glob<{ default: Record<string, string> }>('./*.json', { eager: true });
const PLURAL = 'password.done';
const KEYS = Object.keys(en).filter(
  (k) => (k.startsWith('password.') || k.startsWith('login.forgot')) && !k.startsWith(`${PLURAL}_`),
);
const holes = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

for (const [file, { default: texts }] of Object.entries(locales)) {
  const lng = file.slice(2, -'.json'.length);

  it(`${lng} has every web password text`, () => {
    for (const key of KEYS) {
      expect(texts[key], `${lng}: ${key}`).toBeTruthy();
      expect(holes(texts[key] ?? ''), `${lng}: ${key}`).toEqual(holes(en[key]));
    }
  });

  it(`${lng} has every plural form of the "password changed" message`, () => {
    for (const form of ['zero', ...new Intl.PluralRules(lng).resolvedOptions().pluralCategories]) {
      const text = texts[`${PLURAL}_${form}`];
      expect(text, `${lng}: ${PLURAL}_${form}`).toBeTruthy();
      if (form !== 'zero' && form !== 'one') expect(text, `${lng}: ${PLURAL}_${form}`).toContain('{{count}}');
    }
  });
}
