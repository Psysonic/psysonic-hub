// The rules for a web password set in the page, shared by the hub (which enforces them) and the page.
import assert from 'node:assert/strict';

import { PASSWORD_MAX, PASSWORD_MIN, ratePassword, userNameOk } from '../shared/passwordRules.ts';

assert.equal(PASSWORD_MIN, 12);

// ---- what is refused ----
assert.deepEqual(ratePassword(''), { strength: 0, problem: 'too_short' }, 'nothing typed yet');
assert.equal(ratePassword('sommer2026').problem, 'too_short', '10 characters are too few for a new password');
assert.equal(ratePassword('sommer2026').strength, 1, 'a refused password never looks better than weak');
assert.equal(ratePassword('Ab3$'.repeat(Math.ceil((PASSWORD_MAX + 1) / 4))).problem, 'too_long');
for (const common of ['Password1234!', 'admin-admin-admin', 'aaaaaaaaaaaaaaaa', 'abcabcabcabc', 'qwertz123456', 'Psysonic-1234567', '1111222233334444']) {
  const r = ratePassword(common);
  assert.equal(r.problem, 'too_common', `"${common}" is refused as too easy to guess`);
  assert.equal(r.strength, 1, `"${common}" shows as weak`);
}

// ---- what is accepted, and how strong it looks ----
const ok = (pw: string) => {
  const r = ratePassword(pw);
  assert.equal(r.problem, null, `"${pw}" is accepted`);
  return r.strength;
};
assert.equal(ok('kdjfuwnvbaqe'), 2, '12 random lowercase letters: fair');
assert.equal(ok('MyDogLoves2Run!!'), 3, 'a longer mixed one: good');
assert.equal(ok('correct-horse-battery'), 4, 'a passphrase: strong');
assert.equal(ok('Kj7q-Wm2x-Tz9p-Rb4c-Hn6v'), 4, 'the shape the page suggests: strong');
assert.equal(ok('Chubby-rabbit-hub-lamp'), 4, 'a short word like "hub" inside a passphrase is fine');
assert.ok(ok('Ünïcödé-Pässwörter-sind-ok') >= 3, 'letters outside ASCII count');

// ---- user names (for the first password, set in the page) ----
assert.equal(userNameOk('admin'), true);
assert.equal(userNameOk('Ana María'), true);
assert.equal(userNameOk(''), false);
assert.equal(userNameOk('   '), false);
assert.equal(userNameOk('a'.repeat(65)), false);
assert.equal(userNameOk('bad\nname'), false);
assert.equal(userNameOk(42), false);

console.log('password rules tests passed');
