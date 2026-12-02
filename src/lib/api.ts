import { z } from 'zod';
import {
  capabilitiesSchema, codeResultSchema, imageResultSchema, planResultSchema, transcriptionResultSchema,
  type CodeRequest, type ImageRequest, type PlanRequest, type TranscriptionOptions, type VoiceRequest,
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

export const api = {
  capabilities: (signal: AbortSignal) => json('/api/capabilities', capabilitiesSchema, signal),
  image: (body: ImageRequest, signal: AbortSignal) => json('/api/image', imageResultSchema, signal, body),
  plan: (body: PlanRequest, signal: AbortSignal) => json('/api/plan', planResultSchema, signal, body),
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
