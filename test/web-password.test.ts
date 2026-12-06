// The web login's password: from HUB_USER/HUB_PASSWORD, or changed in the page and kept (hashed) in the
// data dir. Which one applies, and how a new HUB_PASSWORD gets someone back in who forgot the page's one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { loadWebPassword } from '../server/webPassword.ts';

const USER = 'asra';
const ENV_PW = 'correct-horse-battery';
const PAGE_PW = 'Kj7q-Wm2x-Tz9p-Rb4c-Hn6v';
const newDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-webpw-'));
const fileIn = (dir: string) => path.join(dir, 'web-password.json');

// ---- nothing set: the page signs in with the device token ----
{
  const { password, notes } = await loadWebPassword({ envUser: '', envPassword: '', dataDir: newDir() });
  assert.equal(password.source(), 'none');
  assert.equal(password.user(), '');
  assert.equal(await password.verify('', ''), false, 'no password: nothing signs in');
  assert.deepEqual(notes, []);
}

// ---- from the environment ----
{
  const { password } = await loadWebPassword({ envUser: USER, envPassword: ENV_PW, dataDir: newDir() });
  assert.equal(password.source(), 'env');
  assert.equal(password.user(), USER);
  assert.equal(password.changedAt(), null);
  assert.equal(await password.verify(USER, ENV_PW), true);
  assert.equal(await password.verify(USER, 'wrong-password-1'), false);
  assert.equal(await password.verify('someone', ENV_PW), false, 'the user name must match too');
  assert.equal(await password.verify(undefined, undefined), false);
  assert.equal(password.weak(), false, 'a passphrase is not flagged');
}
{
  const { password } = await loadWebPassword({ envUser: USER, envPassword: 'hub-admin-pass', dataDir: newDir() });
  assert.equal(password.weak(), true, 'a guessable HUB_PASSWORD is flagged');
}
{
  const { password } = await loadWebPassword({ envUser: USER, envPassword: 'sommer2026', dataDir: newDir() });
  assert.equal(await password.verify(USER, 'sommer2026'), true, 'an existing 10-character HUB_PASSWORD keeps working');
  assert.equal(password.weak(), true, '...but is flagged as guessable');
}

// ---- changed in the page: kept as a hash, wins over the unchanged environment ----
const dir = newDir();
{
  const { password } = await loadWebPassword({ envUser: USER, envPassword: ENV_PW, dataDir: dir });
  assert.equal(password.canStore, true);
  await password.set(USER, PAGE_PW);
  assert.equal(password.source(), 'stored');
  assert.equal(password.weak(), false, 'only a password from the environment is flagged');
  assert.ok(password.changedAt(), 'it says when it was changed');
  assert.equal(await password.verify(USER, PAGE_PW), true, 'the new password works at once');
  assert.equal(await password.verify(USER, ENV_PW), false, 'the old one no longer does');

  const raw = fs.readFileSync(fileIn(dir), 'utf8');
  assert.ok(!raw.includes(PAGE_PW) && !raw.includes(ENV_PW), 'no password is stored in plain text');
  if (process.platform !== 'win32') assert.equal(fs.statSync(fileIn(dir)).mode & 0o777, 0o600, 'only the hub can read it');
}
{
  const { password, notes } = await loadWebPassword({ envUser: USER, envPassword: ENV_PW, dataDir: dir });
  assert.equal(password.source(), 'stored', 'after a restart with the same .env the page password still applies');
  assert.equal(await password.verify(USER, PAGE_PW), true);
  assert.equal(await password.verify(USER, ENV_PW), false);
  assert.deepEqual(notes, []);
}
{
  const { password } = await loadWebPassword({ envUser: '', envPassword: '', dataDir: dir });
  assert.equal(password.source(), 'stored', 'removing HUB_USER/HUB_PASSWORD from the .env keeps the page password');
  assert.equal(await password.verify(USER, PAGE_PW), true);
}

// ---- forgot it: a new HUB_PASSWORD wins, and the page's password is dropped ----
{
  const RESCUE = 'rescue-staple-lantern-42';
  const { password, notes } = await loadWebPassword({ envUser: USER, envPassword: RESCUE, dataDir: dir });
  assert.equal(password.source(), 'env');
  assert.equal(await password.verify(USER, RESCUE), true);
  assert.equal(await password.verify(USER, PAGE_PW), false);
  assert.equal(fs.existsSync(fileIn(dir)), false, 'the page password is removed');
  assert.match(notes.join('\n'), /password set in the web page no longer applies/);
}
{
  // a new user name alone (same password) also counts as a change in the .env
  const d = newDir();
  const first = await loadWebPassword({ envUser: USER, envPassword: ENV_PW, dataDir: d });
  await first.password.set(USER, PAGE_PW);
  const { password } = await loadWebPassword({ envUser: 'someone-else', envPassword: ENV_PW, dataDir: d });
  assert.equal(password.source(), 'env');
  assert.equal(password.user(), 'someone-else');
}

// ---- first password set in the page (no HUB_PASSWORD), later one in the .env wins ----
{
  const d = newDir();
  const first = await loadWebPassword({ envUser: '', envPassword: '', dataDir: d });
  await first.password.set('admin', PAGE_PW);
  assert.equal(first.password.source(), 'stored');
  assert.equal(first.password.user(), 'admin');
  assert.equal(await first.password.verify('admin', PAGE_PW), true);

  const again = await loadWebPassword({ envUser: '', envPassword: '', dataDir: d });
  assert.equal(again.password.source(), 'stored');

  const rescued = await loadWebPassword({ envUser: USER, envPassword: ENV_PW, dataDir: d });
  assert.equal(rescued.password.source(), 'env', 'a HUB_PASSWORD set later gets back in');
  assert.equal(await rescued.password.verify(USER, ENV_PW), true);
}

// ---- without a data dir nothing can be kept ----
{
  const { password } = await loadWebPassword({ envUser: USER, envPassword: ENV_PW, dataDir: '' });
  assert.equal(password.canStore, false);
  await assert.rejects(password.set(USER, PAGE_PW), /no_data_dir/);
  assert.equal(await password.verify(USER, ENV_PW), true, 'the .env password still applies');
}

// ---- a damaged file is ignored, never trusted ----
{
  const d = newDir();
  for (const junk of ['not json', '{"v":1}', JSON.stringify({ v: 1, user: 'x', hash: { N: 3, r: 8, p: 1, salt: 'AA', key: 'AA' }, env: null, changedAt: '' })]) {
    fs.writeFileSync(fileIn(d), junk);
    const { password, notes } = await loadWebPassword({ envUser: USER, envPassword: ENV_PW, dataDir: d });
    assert.equal(password.source(), 'env', `a damaged file (${junk.slice(0, 12)}...) falls back to the .env`);
    assert.match(notes.join('\n'), /could not be read/);
  }
}

console.log('web password tests passed');
