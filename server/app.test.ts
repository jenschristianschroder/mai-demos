import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { configSchema } from './config.ts';
import { createApp } from './app.ts';
import { createProviders } from './providers.ts';
import { AppError } from './errors.ts';

describe('public demo API boundaries', () => {
  it('starts without credentials and reports missing configuration without leaking secrets', async () => {
    const app = createApp(configSchema.parse({ FOUNDRY_API_KEY: 'test-only-private-value' }));
    expect((await request(app).get('/health/ready')).status).toBe(200);
    const response = await request(app).get('/api/capabilities');
    expect(response.status).toBe(200);
    expect(response.body.demos.creative).toMatchObject({ configured: false, missing: ['FOUNDRY_ENDPOINT', 'MAI_IMAGE_DEPLOYMENT'] });
    expect(response.text).not.toContain('test-only-private-value');
    expect(response.headers['cache-control']).toBe('no-store');
    const run = await request(app).post('/api/image').send({ prompt: 'A Nordic showroom', format: 'square' });
    expect(run.status).toBe(503);
    expect(run.body.code).toBe('NOT_CONFIGURED');
    expect((await request(app).get('/api/unknown')).status).toBe(404);
  });

  it('rejects invalid input and cross-origin requests before calling a model', async () => {
    const app = createApp(configSchema.parse({}));
    expect((await request(app).post('/api/image').send({ prompt: '', format: 'square' })).status).toBe(400);
    expect((await request(app).post('/api/image').set('Origin', 'https://unrelated.example').send({})).status).toBe(403);
    expect((await request(app).post('/api/image').set('Origin', 'null').send({})).status).toBe(403);
    expect((await request(app).post('/api/transcribe')).status).toBe(400);
    expect((await request(app).post('/api/code/fix').send({ challenge: 'arbitrary-code', source: 'process.exit()' })).status).toBe(400);
  });

  it('does not call the coding model if the isolated worker cannot run the original tests', async () => {
    const config = configSchema.parse({
      MAI_CODE_RESPONSES_URL: 'https://example.services.ai.azure.com/openai/v1/responses',
      MAI_CODE_DEPLOYMENT: 'mai-code', ENABLE_CODE_EXECUTION: 'true',
    });
    const providers = createProviders(config);
    const generate = vi.spyOn(providers, 'generateCode');
    const runner = vi.fn().mockRejectedValue(new AppError(503, 'RUNNER_UNAVAILABLE', 'Worker unavailable'));
    const response = await request(createApp(config, providers, runner)).post('/api/code/fix').send({ challenge: 'basket' });
    expect(response.status).toBe(503);
    expect(generate).not.toHaveBeenCalled();
    expect(runner).toHaveBeenCalledOnce();
  });

  it('returns actual speech bytes and timing metadata, not a JSON-shaped audio fallback', async () => {
    const config = configSchema.parse({ SPEECH_ENDPOINT: 'https://example.cognitiveservices.azure.com' });
    const providers = createProviders(config);
    const audio = Buffer.from([73, 68, 51, 1, 2, 3]);
    vi.spyOn(providers, 'voice').mockResolvedValue(audio);
    const response = await request(createApp(config, providers)).post('/api/voice')
      .send({ text: 'Hello Copenhagen.', voice: 'en-US-Harper', style: 'neutral' });
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('audio/mpeg');
    expect(response.body).toEqual(audio);
    expect(Number(response.headers['x-latency-ms'])).toBeGreaterThanOrEqual(0);
  });

  it('does not report a generated fix as passing when its independent tests fail', async () => {
    const config = configSchema.parse({
      MAI_CODE_RESPONSES_URL: 'https://example.services.ai.azure.com/openai/v1/responses',
      MAI_CODE_DEPLOYMENT: 'mai-code', ENABLE_CODE_EXECUTION: 'true',
    });
    const providers = createProviders(config);
    vi.spyOn(providers, 'generateCode').mockResolvedValue({ source: 'function calculateTotal() { return 0; }', explanation: 'A proposed repair.' });
    const failed = [{ name: 'Two of the same item', passed: false, expected: 50, actual: 0 }];
    const runner = vi.fn().mockResolvedValue(failed);
    const response = await request(createApp(config, providers, runner)).post('/api/code/fix').send({ challenge: 'basket' });
    expect(response.status).toBe(200);
    expect(response.body.after[0].passed).toBe(false);
    expect(runner).toHaveBeenCalledTimes(2);
  });
});
