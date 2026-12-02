import { z } from 'zod';
import {
  capabilitiesSchema, codeResultSchema, imageResultSchema, planResultSchema, planStreamEventSchema, transcriptionResultSchema,
  type CodeRequest, type ImageRequest, type PlanProgress, type PlanRequest, type PlanResult, type TranscriptionOptions, type VoiceRequest,
} from '../../shared/contracts';

async function checked(response: Response) {
  if (!response.ok) {
    const fallback = `The request failed (HTTP ${response.status}). Ask the kiosk operator to check the server connection.`;
    if (!response.headers.get('Content-Type')?.includes('application/json')) throw new Error(fallback);
    let body: unknown;
    try { body = await response.json(); }
    catch (error) {
      if (error instanceof SyntaxError) throw new Error(fallback);
      throw error;
    }
    const parsed = z.object({ error: z.string() }).safeParse(body);
    throw new Error(parsed.success ? parsed.data.error : fallback);
  }
  return response;
}

async function json<T>(url: string, schema: z.ZodType<T>, signal: AbortSignal, body?: unknown): Promise<T> {
  const response = await checked(await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal,
  }));
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) throw new Error('The server returned an unexpected response. Ask the kiosk operator to check the application version.');
  return parsed.data;
}

async function streamPlan(body: PlanRequest, signal: AbortSignal, onProgress: (event: PlanProgress) => void): Promise<PlanResult> {
  const response = await checked(await fetch('/api/plan/stream', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  }));
  if (!response.body || !response.headers.get('Content-Type')?.includes('application/x-ndjson')) {
    throw new Error('The server did not return a planning activity stream. Ask the kiosk operator to check the application version.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: PlanResult | undefined;
  const consume = (line: string) => {
    if (!line.trim()) return;
    let value: unknown;
    try { value = JSON.parse(line); }
    catch { throw new Error('The planning activity stream contained invalid JSON. Please try again.'); }
    const parsed = planStreamEventSchema.safeParse(value);
    if (!parsed.success || result) throw new Error('The planning activity stream was invalid. Please try again.');
    const event = parsed.data;
    if (event.type === 'error') throw new Error(event.error);
    if (event.type === 'result') result = event.result;
    else onProgress(event);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      buffer += decoder.decode(value, { stream: !done });
      if (buffer.length > 256_000) throw new Error('The planning activity stream exceeded its size limit.');
      let end: number;
      while ((end = buffer.indexOf('\n')) !== -1) {
        consume(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
      }
      if (done) break;
    }
    if (buffer.trim()) consume(buffer);
    if (!result) throw new Error('The planning connection ended before a checked itinerary was received. Please try again.');
    return result;
  } finally {
    try { await reader.cancel(); }
    finally { reader.releaseLock(); }
  }
}

export const api = {
  capabilities: (signal: AbortSignal) => json('/api/capabilities', capabilitiesSchema, signal),
  image: (body: ImageRequest, signal: AbortSignal) => json('/api/image', imageResultSchema, signal, body),
  plan: (body: PlanRequest, signal: AbortSignal, onProgress?: (event: PlanProgress) => void) =>
    onProgress ? streamPlan(body, signal, onProgress) : json('/api/plan', planResultSchema, signal, body),
  code: (body: CodeRequest, signal: AbortSignal) => json('/api/code/fix', codeResultSchema, signal, body),
  async voice(body: VoiceRequest, signal: AbortSignal) {
    const response = await checked(await fetch('/api/voice', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    }));
    return { audio: await response.blob(), latencyMs: Number(response.headers.get('X-Latency-Ms')) };
  },
  async transcribe(audio: Blob, options: TranscriptionOptions, signal: AbortSignal) {
    const body = new FormData();
    body.set('audio', audio, 'recording.wav');
    body.set('options', JSON.stringify(options));
    const response = await checked(await fetch('/api/transcribe', { method: 'POST', body, signal }));
    const parsed = transcriptionResultSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error('The server returned an unexpected transcript.');
    return parsed.data;
  },
};
