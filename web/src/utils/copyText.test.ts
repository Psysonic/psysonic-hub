import { afterEach, expect, it, vi } from 'vitest';

import { copyText } from './copyText.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

/** Plain http: no clipboard API, only the old copy command (which jsdom does not have). */
function plainHttp() {
  vi.stubGlobal('isSecureContext', false);
  const execCommand = vi.fn(() => true);
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
  return execCommand;
}

it('uses the clipboard where the page may', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  expect(await copyText('docker compose pull')).toBe(true);
  expect(writeText).toHaveBeenCalledWith('docker compose pull');
});

it('over plain http selects the text of a field and copies it the old way', async () => {
  const execCommand = plainHttp();
  const input = document.createElement('input');
  input.value = 'token';
  document.body.append(input);
  expect(await copyText('token', input)).toBe(true);
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(5);
  expect(execCommand).toHaveBeenCalledWith('copy');
});

it('over plain http selects the text of any element, such as a shown command', async () => {
  const execCommand = plainHttp();
  const code = document.createElement('code');
  code.textContent = 'docker compose pull && docker compose up -d';
  document.body.append(code);
  expect(await copyText(code.textContent, code)).toBe(true);
  expect(window.getSelection()?.toString()).toBe('docker compose pull && docker compose up -d');
  expect(execCommand).toHaveBeenCalledWith('copy');
});

it('without a clipboard and without anything to select it does not pretend', async () => {
  plainHttp();
  expect(await copyText('x')).toBe(false);
});
