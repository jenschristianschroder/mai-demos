import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import type { PlanProgress } from '../../shared/contracts';

afterEach(() => vi.unstubAllGlobals());

describe('visible API errors', () => {
  it.each([
    ['text/html', '<html>reverse proxy unavailable</html>'],
    ['application/json', 'invalid-json'],
  ])('reports a useful HTTP failure for %s error responses', async (contentType, body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 502, headers: { 'Content-Type': contentType } })));
    await expect(api.capabilities(new AbortController().signal)).rejects.toThrow('HTTP 502');
  });

  describe('planning activity stream', () => {
    const input = { minutes: 30, groupSize: 4, accessible: false, interests: ['Agents' as const] };
    const step = { id: 0, kind: 'model', status: 'running', title: 'Model proposes a schedule', detail: 'Waiting for the model.', elapsedMs: 0 };
    const result = { summary: 'A visit.', stops: [{ stationId: 'agents', startMinute: 0, reason: 'Matches your interests.' }], checks: ['Within the time budget'], model: 'mai-thinking', latencyMs: 2, trace: [{ ...step, status: 'complete' }], grounding: [] };
    function mockStream(chunks: string[]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new ReadableStream({
        start(controller) {
          const encoder = new TextEncoder();
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }), { headers: { 'Content-Type': 'application/x-ndjson' } })));
    }

    it('decodes split records, emits actual progress and requires a complete checked result', async () => {
      const wire = `${JSON.stringify({ type: 'step', step })}\n${JSON.stringify({ type: 'result', result })}\n`;
      mockStream([wire.slice(0, 40), wire.slice(40, 100), wire.slice(100)]);
      const events: PlanProgress[] = [];
      expect(await api.plan(input, new AbortController().signal, (event) => events.push(event))).toEqual(result);
      expect(events).toEqual([{ type: 'step', step }]);
    });

    it.each([
      ['truncated', `${JSON.stringify({ type: 'step', step })}\n`, 'ended before'],
      ['malformed', 'not-json\n', 'invalid JSON'],
      ['wrong shape', '{"type":"pretend-thinking"}\n', 'invalid'],
      ['provider error', '{"type":"error","error":"Model busy. Please retry.","code":"PROVIDER_ERROR"}\n', 'Model busy'],
    ])('surfaces %s streams as failures, not successful itineraries', async (_label, wire, expected) => {
      mockStream([wire]);
      await expect(api.plan(input, new AbortController().signal, () => {})).rejects.toThrow(expected);
    });

    it('suppresses queued progress when the visitor resets the request', async () => {
      mockStream([`${JSON.stringify({ type: 'step', step })}\n`]);
      const controller = new AbortController();
      controller.abort();
      const progress = vi.fn();
      await expect(api.plan(input, controller.signal, progress)).rejects.toMatchObject({ name: 'AbortError' });
      expect(progress).not.toHaveBeenCalled();
    });
  });
  it('preserves the server error instead of replacing it with a generic success-shaped result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'Model access needs operator approval.' }, { status: 503 })));
    await expect(api.capabilities(new AbortController().signal)).rejects.toThrow('Model access needs operator approval.');
  });
});
