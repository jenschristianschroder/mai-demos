import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('visible API errors', () => {
  it.each([
    ['text/html', '<html>reverse proxy unavailable</html>'],
    ['application/json', 'invalid-json'],
  ])('reports a useful HTTP failure for %s error responses', async (contentType, body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 502, headers: { 'Content-Type': contentType } })));
    await expect(api.capabilities(new AbortController().signal)).rejects.toThrow('HTTP 502');
  });
  it('preserves the server error instead of replacing it with a generic success-shaped result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'Model access needs operator approval.' }, { status: 503 })));
    await expect(api.capabilities(new AbortController().signal)).rejects.toThrow('Model access needs operator approval.');
  });
});
