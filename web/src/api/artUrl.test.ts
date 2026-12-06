import { expect, it, vi } from 'vitest';

import { artUrl } from './artUrl.ts';
import { fetchImage } from './fetchImage.ts';

vi.mock('./fetchImage.ts', () => ({ fetchImage: vi.fn(async (url: string) => `blob:${url}`) }));

it("asks the hub for the artwork of the player's room: the same cover id on another server is another image", async () => {
  await artUrl('pc', 'al-1', 160, 'r-5a80d5bd7179');
  expect(fetchImage).toHaveBeenLastCalledWith('/api/art?id=al-1&size=160&room=r-5a80d5bd7179');
  await artUrl('desk', 'al-2', 160);
  expect(fetchImage).toHaveBeenLastCalledWith('/api/art?id=al-2&size=160');
});
