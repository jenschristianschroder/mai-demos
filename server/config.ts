import { z } from 'zod';
import type { Capabilities, DemoId } from '../shared/contracts.ts';
import { AppError } from './errors.ts';

const endpoint = z.string().url().refine((value) => new URL(value).protocol === 'https:', 'Endpoints must use HTTPS.');
const optional = (schema: z.ZodType<string>) => z.preprocess((value) => value === '' ? undefined : value, schema.optional());
export const configSchema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(60).max(900).default(120),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),
  KIOSK_ORIGIN: optional(endpoint.refine((value) => new URL(value).origin === value, 'Use an origin without a trailing slash.')),
  FOUNDRY_ENDPOINT: optional(endpoint.refine((value) => new URL(value).pathname === '/', 'Use the Foundry resource root.')),
  FOUNDRY_API_KEY: optional(z.string().min(1)),
  MAI_IMAGE_DEPLOYMENT: optional(z.string().min(1)),
  MAI_THINKING_DEPLOYMENT: optional(z.string().min(1)),
  MAI_CODE_RESPONSES_URL: optional(endpoint),
  MAI_CODE_DEPLOYMENT: optional(z.string().min(1)),
  SPEECH_ENDPOINT: optional(endpoint.refine((value) => new URL(value).pathname === '/', 'Use the Speech resource root.')),
  SPEECH_KEY: optional(z.string().min(1)),
  MAI_VOICE_MODEL: z.enum(['MAI-Voice-2.1', 'MAI-Voice-2.1-Flash']).default('MAI-Voice-2.1'),
  ENABLE_CODE_EXECUTION: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  CODE_RUNNER_IMAGE: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]+$/).default('node:24-alpine'),
});
export type Config = z.infer<typeof configSchema>;

export function getCapabilities(config: Config): Capabilities {
  const required: Record<DemoId, (keyof Config)[]> = {
    creative: ['FOUNDRY_ENDPOINT', 'MAI_IMAGE_DEPLOYMENT'],
    voice: ['SPEECH_ENDPOINT'],
    transcribe: ['SPEECH_ENDPOINT'],
    planner: ['FOUNDRY_ENDPOINT', 'MAI_THINKING_DEPLOYMENT'],
    code: ['MAI_CODE_RESPONSES_URL', 'MAI_CODE_DEPLOYMENT', 'ENABLE_CODE_EXECUTION'],
  };
  const models: Record<DemoId, string> = {
    creative: config.MAI_IMAGE_DEPLOYMENT ?? 'MAI-Image-2.7',
    voice: config.MAI_VOICE_MODEL,
    transcribe: 'MAI-Transcribe-2',
    planner: config.MAI_THINKING_DEPLOYMENT ?? 'MAI-Thinking-1',
    code: config.MAI_CODE_DEPLOYMENT ?? 'MAI-Code-2-Flash',
  };
  const status = (id: DemoId) => {
    const missing = required[id].filter((key) => !config[key]);
    return { configured: missing.length === 0, missing, model: models[id] };
  };
  return {
    idleTimeoutSeconds: config.IDLE_TIMEOUT_SECONDS,
    demos: { creative: status('creative'), voice: status('voice'), transcribe: status('transcribe'), planner: status('planner'), code: status('code') },
  };
}

export function requireDemo(config: Config, id: DemoId) {
  const status = getCapabilities(config).demos[id];
  if (!status.configured) {
    throw new AppError(503, 'NOT_CONFIGURED', `This demo needs server configuration: ${status.missing.join(', ')}.`);
  }
}
