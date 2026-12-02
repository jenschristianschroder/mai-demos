import { describe, expect, it, vi } from 'vitest';
import { DefaultAzureCredential } from '@azure/identity';
import { configSchema } from './config.ts';
import { buildSsml, createProviders, decodeImage, transcriptionDefinition } from './providers.ts';
import { voiceRequestSchema } from '../shared/contracts.ts';

const config = configSchema.parse({
  FOUNDRY_ENDPOINT: 'https://example.services.ai.azure.com',
  FOUNDRY_API_KEY: 'test-only-placeholder',
  MAI_IMAGE_DEPLOYMENT: 'mai-image',
  MAI_THINKING_DEPLOYMENT: 'mai-thinking',
  MAI_CODE_DEPLOYMENT: 'mai-code',
  MAI_CODE_RESPONSES_URL: 'https://example.services.ai.azure.com/openai/v1/responses',
  ENABLE_CODE_EXECUTION: 'true',
  SPEECH_ENDPOINT: 'https://example.cognitiveservices.azure.com',
  SPEECH_KEY: 'test-only-placeholder',
});

describe('MAI protocol adapters', () => {
  it('uses the MAI generation endpoint and requested dimensions, not OpenAI image parameters', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: [{ b64_json: 'image-data' }] }));
    const result = await createProviders(config, fetcher).image({ prompt: 'A Nordic showroom', format: 'portrait' }, new AbortController().signal);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://example.services.ai.azure.com/mai/v1/images/generations');
    expect(JSON.parse(String(init?.body))).toEqual({ model: 'mai-image', prompt: 'A Nordic showroom', width: 1024, height: 1536 });
    expect(result.imageBase64).toBe('image-data');
  });

  it('sends image edits as multipart data with the actual image MIME type', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: [{ b64_json: 'edited-image' }] }));
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64');
    await createProviders(config, fetcher).image({ prompt: 'Make it winter', format: 'landscape', imageBase64: png }, new AbortController().signal);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://example.services.ai.azure.com/mai/v1/images/edits');
    expect(init?.body).toBeInstanceOf(FormData);
    const form = init!.body as FormData;
    expect(form.get('model')).toBe('mai-image');
    const image = form.get('image');
    expect(image).toBeInstanceOf(Blob);
    if (!(image instanceof Blob)) throw new Error('Expected image blob.');
    expect(image.type).toBe('image/png');
    expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
  });

  it('rejects malformed, unsupported and oversized image bytes', () => {
    expect(() => decodeImage('<svg/>')).toThrow('valid PNG or JPEG');
    expect(() => decodeImage(Buffer.from('not-an-image').toString('base64'))).toThrow('PNG or JPEG');
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
    oversized.set([255, 216, 255]);
    expect(() => decodeImage(oversized.toString('base64'))).toThrow('5 MB');
  });

  it('escapes scripts as text in SSML and rejects unsupported voice/style pairs', () => {
    const input = voiceRequestSchema.parse({ text: '<voice name="other">A & B</voice>', voice: 'en-US-Harper', style: 'excited' });
    const ssml = buildSsml(input, 'MAI-Voice-2.1');
    expect(ssml).toContain('en-US-Harper:MAI-Voice-2.1');
    expect(ssml).toContain('&lt;voice name=&quot;other&quot;&gt;A &amp; B&lt;/voice&gt;');
    expect(voiceRequestSchema.safeParse({ ...input, voice: 'da-DK-Harper' }).success).toBe(false);
  });

  it('uses the Speech custom-domain synthesis path, which supports keyless authentication', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(new Uint8Array([73, 68, 51])));
    const token = vi.spyOn(DefaultAzureCredential.prototype, 'getToken').mockResolvedValue({ token: 'test-only-bearer', expiresOnTimestamp: Date.now() + 60_000 });
    try {
      await createProviders({ ...config, SPEECH_KEY: undefined }, fetcher).voice({ text: 'Hello Copenhagen.', voice: 'en-US-Harper', style: 'neutral' }, new AbortController().signal);
      expect(fetcher.mock.calls[0]![0]).toBe('https://example.cognitiveservices.azure.com/tts/cognitiveservices/v1');
      const headers = new Headers(fetcher.mock.calls[0]![1]?.headers);
      expect(headers.get('X-Microsoft-OutputFormat')).toBe('audio-24khz-160kbitrate-mono-mp3');
      expect(headers.get('Authorization')).toBe('Bearer test-only-bearer');
      expect(headers.has('Ocp-Apim-Subscription-Key')).toBe(false);
    } finally { token.mockRestore(); }
  });

  it('surfaces a malformed provider JSON response as an upstream failure', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>upstream proxy failure</html>'));
    await expect(createProviders(config, fetcher).image({ prompt: 'A Nordic showroom', format: 'square' }, new AbortController().signal))
      .rejects.toMatchObject({ status: 502, code: 'INVALID_MODEL_OUTPUT' });
  });

  it('selects MAI transcription explicitly and preserves speaker zero and empty speech results', async () => {
    const options = { style: 'clean' as const, diarize: true, keywords: ['Copenhagen'] };
    expect(transcriptionDefinition(options)).toEqual({
      enhancedMode: { enabled: true, model: 'MAI-Transcribe-2', modelOptions: { transcribeStyle: 'clean', timestamps: 'word' } },
      diarization: { enabled: true }, phraseList: { phrases: ['Copenhagen'] },
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      combinedPhrases: [{ text: 'Hello.' }],
      phrases: [{ text: 'Hello.', speaker: 0, offsetMilliseconds: 10, durationMilliseconds: 500 }],
    }));
    const provider = createProviders(config, fetcher);
    const wav = Buffer.from('RIFF0000WAVEdata');
    const result = await provider.transcribe(wav, 'clip.wav', options, new AbortController().signal);
    expect(result.phrases[0]).toEqual({ text: 'Hello.', speaker: '0', offsetMs: 10, durationMs: 500 });
    expect(fetcher.mock.calls[0]![0]).toContain('/speechtotext/transcriptions:transcribe?api-version=2025-10-15');
    fetcher.mockResolvedValueOnce(Response.json({ combinedPhrases: [], phrases: [] }));
    expect((await provider.transcribe(wav, 'clip.wav', options, new AbortController().signal)).text).toBe('');
  });

  it('does not turn a provider refusal into an image or expose its response body', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('private-provider-detail', { status: 403 }));
    await expect(createProviders(config, fetcher).image({ prompt: 'A Nordic showroom', format: 'square' }, new AbortController().signal))
      .rejects.toMatchObject({ status: 502, code: 'PROVIDER_ERROR' });
  });

  it('rejects truncated reasoning output instead of accepting an incomplete schedule', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ finish_reason: 'length', message: { content: '{"summary":"partial"}' } }],
    }));
    await expect(createProviders(config, fetcher).plan({ minutes: 30, groupSize: 4, accessible: false, interests: ['Agents'] }, new AbortController().signal))
      .rejects.toMatchObject({ code: 'INCOMPLETE_PLAN' });
  });

  it('uses the configured Responses endpoint, disables storage and ignores non-message output', async () => {
    const generated = { source: 'function average(values) { return 0; }', explanation: 'A proposed fix.' };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      status: 'completed', output: [
        { type: 'reasoning', content: [{ type: 'summary_text', text: 'not for display' }] },
        { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(generated) }] },
      ],
    }));
    expect(await createProviders(config, fetcher).generateCode({ challenge: 'average' }, new AbortController().signal)).toEqual(generated);
    expect(fetcher.mock.calls[0]![0]).toBe(config.MAI_CODE_RESPONSES_URL);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body)).store).toBe(false);
  });
});
