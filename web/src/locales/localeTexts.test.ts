import { expect, it } from 'vitest';

import enJson from './en.json';

// Every language has every text of the web page, with the same {{placeholders}} as English and every
// plural form its language needs. A text missing in a language would show up in English there.
const en: Record<string, string> = enJson;
const locales = import.meta.glob<{ default: Record<string, string> }>('./*.json', { eager: true });
const PLURAL_FORM = /_(zero|one|two|few|many|other)$/;
const KEYS = Object.keys(en).filter((k) => !PLURAL_FORM.test(k));
const PLURALS = [...new Set(Object.keys(en).filter((k) => PLURAL_FORM.test(k)).map((k) => k.replace(PLURAL_FORM, '')))];
const holes = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

it('finds the texts it checks', () => {
  expect(KEYS).toContain('devices.failed.startedElsewhere');
  expect(KEYS).toContain('login.forgot');
  expect(PLURALS).toContain('password.done');
});

for (const [file, { default: texts }] of Object.entries(locales)) {
  const lng = file.slice(2, -'.json'.length);

  it(`${lng} has every text`, () => {
    for (const key of KEYS) {
      expect(texts[key], `${lng}: ${key}`).toBeTruthy();
      expect(holes(texts[key] ?? ''), `${lng}: ${key}`).toEqual(holes(en[key]));
    }
  });

  // A button's name for screen readers and voice control contains the words it shows (WCAG 2.5.3).
  it(`${lng} names the Play along button with its visible words`, () => {
    const name = (key: string) => texts[key]?.toLocaleLowerCase(lng);
    expect(name('devices.joinGroupOf')).toContain(name('devices.playAlong'));
    expect(name('devices.leaveGroupOf')).toContain(name('devices.playingAlong'));
  });

  it(`${lng} has every plural form`, () => {
    for (const base of PLURALS) {
      for (const form of ['zero', ...new Intl.PluralRules(lng).resolvedOptions().pluralCategories]) {
        const text = texts[`${base}_${form}`];
        expect(text, `${lng}: ${base}_${form}`).toBeTruthy();
        // {{value}}: the count as the language writes it, such as 1.234
        if (form !== 'zero' && form !== 'one') expect(text, `${lng}: ${base}_${form}`).toMatch(/\{\{(count|value)\}\}/);
      }
    }
  });
}
