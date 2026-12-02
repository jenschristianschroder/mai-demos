import { DefaultAzureCredential } from '@azure/identity';
import { z } from 'zod';
import {
  generatedCodeSchema, generatedPlanSchema, stations, voices,
  type CodeRequest, type ImageRequest, type ImageResult, type PlanRequest,
  type PlanProgress, type PlanResult, type PlanStep, type TranscriptionOptions, type TranscriptionResult, type VoiceRequest,
} from '../shared/contracts.ts';
import { challenges } from '../shared/contracts.ts';
import type { Config } from './config.ts';
import { requireDemo } from './config.ts';
import { AppError } from './errors.ts';
import { validatePlan } from './planning.ts';

const imageResponseSchema = z.object({ data: z.array(z.object({ b64_json: z.string().min(1) })).min(1) });
const toolResponseSchema = z.object({ choices: z.array(z.object({
  finish_reason: z.string(),
  message: z.object({
    role: z.literal('assistant').default('assistant'),
    content: z.string().nullable().optional(),
    tool_calls: z.array(z.object({
      id: z.string().min(1),
      type: z.literal('function'),
      function: z.object({ name: z.string(), arguments: z.string().max(16_000) }),
    })).optional(),
  }),
})).min(1) });
const responsesSchema = z.object({
  status: z.string(),
  output: z.array(z.object({
    type: z.string(),
    content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
  })),
});
const transcriptionSchema = z.object({
  combinedPhrases: z.array(z.object({ text: z.string() })).optional(),
  phrases: z.array(z.object({
    text: z.string(), speaker: z.union([z.number(), z.string()]).optional(),
    offsetMilliseconds: z.number().optional(), durationMilliseconds: z.number().optional(),
  })).optional(),
});

export function escapeXml(value: string) {
  return value.replace(/[<>&"']/g, (character) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[character]!);
}

export function buildSsml(input: VoiceRequest, model: string) {
  const voice = voices.find((entry) => entry.id === input.voice)!;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="${voice.locale}"><voice name="${input.voice}:${model}"><mstts:express-as style="${input.style}">${escapeXml(input.text)}</mstts:express-as></voice></speak>`;
}

export function transcriptionDefinition(input: TranscriptionOptions) {
  return {
    enhancedMode: { enabled: true, model: 'MAI-Transcribe-2', modelOptions: { transcribeStyle: input.style, timestamps: 'word' } },
    diarization: { enabled: input.diarize },
    ...(input.keywords.length ? { phraseList: { phrases: input.keywords } } : {}),
  };
}

export function decodeImage(value: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) {
    throw new AppError(400, 'INVALID_IMAGE', 'Upload a valid PNG or JPEG image.');
  }
  const data = Buffer.from(value, 'base64');
  const png = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = data[0] === 255 && data[1] === 216 && data[2] === 255;
  if ((!png && !jpeg) || data.length > 5 * 1024 * 1024) {
    throw new AppError(400, 'INVALID_IMAGE', 'Only PNG or JPEG images up to 5 MB are supported.');
  }
  return { data, mime: png ? 'image/png' : 'image/jpeg', extension: png ? 'png' : 'jpg' };
}

function parseStructured<T>(text: string, schema: z.ZodType<T>): T {
  const normalized = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/, '$1');
  let value: unknown;
  try { value = JSON.parse(normalized); }
  catch { throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'The model did not return valid JSON. Please try again.'); }
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'The model response did not match the required format. Please try again.');
  return result.data;
}

async function readJson(response: Response): Promise<unknown> {
  try { return await response.json(); }
  catch (error) {
    if (error instanceof SyntaxError) throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'The AI service returned an invalid JSON response.');
    throw error;
  }
}

export function createProviders(config: Config, fetcher: typeof fetch = fetch) {
  const credential = new DefaultAzureCredential();
  const root = config.FOUNDRY_ENDPOINT?.replace(/\/$/, '');
  const speechRoot = config.SPEECH_ENDPOINT?.replace(/\/$/, '');

  async function auth(signal: AbortSignal, speech = false): Promise<Record<string, string>> {
    signal.throwIfAborted();
    const key = speech ? config.SPEECH_KEY : config.FOUNDRY_API_KEY;
    if (key) return { [speech ? 'Ocp-Apim-Subscription-Key' : 'api-key']: key };
    const token = await credential.getToken('https://cognitiveservices.azure.com/.default', { abortSignal: signal });
    return { Authorization: `Bearer ${token.token}` };
  }

  async function request(url: string, init: RequestInit, signal: AbortSignal) {
    const response = await fetcher(url, { ...init, signal, redirect: 'error' });
    if (!response.ok) {
      console.error(JSON.stringify({ event: 'provider-error', status: response.status, requestId: response.headers.get('apim-request-id') }));
      // Do not return provider bodies: they can contain visitor content or resource details.
      throw new AppError(response.status === 429 ? 429 : 502, 'PROVIDER_ERROR',
        response.status === 429 ? 'The model is busy. Please wait a moment and try again.' : `The AI service rejected the request (HTTP ${response.status}). Ask the kiosk operator to check model access and configuration.`);
    }
    return response;
  }

  async function json<T>(url: string, body: unknown, schema: z.ZodType<T>, signal: AbortSignal) {
    const response = await request(url, {
      method: 'POST', headers: { ...await auth(signal), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }, signal);
    const result = schema.safeParse(await readJson(response));
    if (!result.success) throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'The AI service returned an unexpected response.');
    return result.data;
  }

  return {
    async image(input: ImageRequest, signal: AbortSignal): Promise<ImageResult> {
      requireDemo(config, 'creative');
      const start = Date.now();
      const [width, height] = input.format === 'landscape' ? [1536, 1024] : input.format === 'portrait' ? [1024, 1536] : [1024, 1024];
      let response: Response;
      if (input.imageBase64) {
        const { data, mime, extension } = decodeImage(input.imageBase64);
        const form = new FormData();
        form.set('model', config.MAI_IMAGE_DEPLOYMENT!);
        form.set('prompt', input.prompt);
        form.set('image', new Blob([new Uint8Array(data)], { type: mime }), `reference.${extension}`);
        response = await request(`${root}/mai/v1/images/edits`, { method: 'POST', headers: await auth(signal), body: form }, signal);
      } else {
        response = await request(`${root}/mai/v1/images/generations`, {
          method: 'POST', headers: { ...await auth(signal), 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: config.MAI_IMAGE_DEPLOYMENT, prompt: input.prompt, width, height }),
        }, signal);
      }
      const result = imageResponseSchema.safeParse(await readJson(response));
      if (!result.success) throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'The model did not return an image.');
      return { imageBase64: result.data.data[0]!.b64_json, model: config.MAI_IMAGE_DEPLOYMENT!, latencyMs: Date.now() - start };
    },

    async voice(input: VoiceRequest, signal: AbortSignal) {
      requireDemo(config, 'voice');
      const response = await request(`${speechRoot}/tts/cognitiveservices/v1`, {
        method: 'POST',
        headers: {
          ...await auth(signal, true), 'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-160kbitrate-mono-mp3',
          'User-Agent': 'InnovationHub-MAI-Demos',
        },
        body: buildSsml(input, config.MAI_VOICE_MODEL),
      }, signal);
      const audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length) throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'The speech service returned no audio.');
      return audio;
    },

    async transcribe(audio: Buffer, filename: string, input: TranscriptionOptions, signal: AbortSignal): Promise<TranscriptionResult> {
      requireDemo(config, 'transcribe');
      const start = Date.now();
      const isWav = audio.toString('ascii', 0, 4) === 'RIFF' && audio.toString('ascii', 8, 12) === 'WAVE';
      const isFlac = audio.toString('ascii', 0, 4) === 'fLaC';
      const isMp3 = audio.toString('ascii', 0, 3) === 'ID3' || (audio[0] === 255 && ((audio[1] ?? 0) & 224) === 224);
      if (!isWav && !isFlac && !isMp3) throw new AppError(400, 'INVALID_AUDIO', 'Upload WAV, MP3, or FLAC audio.');
      const form = new FormData();
      form.set('audio', new Blob([new Uint8Array(audio)]), filename);
      form.set('definition', JSON.stringify(transcriptionDefinition(input)));
      const response = await request(`${speechRoot}/speechtotext/transcriptions:transcribe?api-version=2025-10-15`, {
        method: 'POST', headers: await auth(signal, true), body: form,
      }, signal);
      const parsed = transcriptionSchema.safeParse(await readJson(response));
      if (!parsed.success || (!parsed.data.combinedPhrases && !parsed.data.phrases)) {
        throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'The speech service returned an unexpected transcript.');
      }
      const { phrases = [], combinedPhrases } = parsed.data;
      return {
        text: combinedPhrases ? combinedPhrases.map((phrase) => phrase.text).join(' ') : phrases.map((phrase) => phrase.text).join(' '),
        phrases: phrases.map((phrase) => ({
          text: phrase.text, speaker: phrase.speaker === undefined ? undefined : String(phrase.speaker),
          offsetMs: phrase.offsetMilliseconds, durationMs: phrase.durationMilliseconds,
        })),
        model: 'MAI-Transcribe-2', latencyMs: Date.now() - start,
      };
    },

    async plan(input: PlanRequest, signal: AbortSignal, onProgress?: (event: PlanProgress) => void): Promise<PlanResult> {
      requireDemo(config, 'planner');
      const start = Date.now();
      const trace: PlanStep[] = [];
      const update = (step: PlanStep) => {
        signal.throwIfAborted();
        trace[step.id] = step;
        onProgress?.({ type: 'step', step });
        return step;
      };
      const begin = (kind: PlanStep['kind'], title: string, detail: string, input?: object) => update({
        id: trace.length, kind, status: 'running', title, detail, elapsedMs: Date.now() - start,
        ...(input ? { input: JSON.stringify(input, null, 2) } : {}),
      });
      const finish = (step: PlanStep, detail: string, status: PlanStep['status'] = 'complete', output?: object) => update({
        ...step, detail, status, elapsedMs: Date.now() - start,
        ...(output ? { output: JSON.stringify(output, null, 2) } : {}),
      });
      finish(begin('input', 'Visit constraints received', 'Reading this request.'),
        `${input.minutes} minutes, ${input.groupSize} visitors; ${input.accessible ? 'step-free access required' : 'no step-free requirement'}; interests: ${input.interests.join(', ')}.${input.closedStation ? ` Unavailable: ${input.closedStation}.` : ''}`);
      const messages: object[] = [
        { role: 'system', content: 'Plan a fictional Innovation Hub visit using function calls only, not text responses. First call get_station_catalog. Then call validate_visit_plan with your complete proposed itinerary in its function arguments. Match interests where possible. Respect the time budget, exact station durations, capacity, accessibility and closed stations. Allow at least two minutes between stops. If validation rejects a draft, correct it and call validate_visit_plan again. Provide a concise visitor-facing decision summary and a brief justification per stop in the tool arguments; do not provide hidden chain-of-thought or internal deliberation. Never invent stations, knowledge sources or tool results.' },
        { role: 'user', content: JSON.stringify({ request: input }) },
      ];
      const callTool = async (name: string, description: string, parameters: object) => {
        const step = begin('model', name === 'get_station_catalog' ? 'Model requests grounding' : 'Model proposes a schedule',
          'Waiting for MAI-Thinking-1. Private reasoning is not displayed.');
        const response = await json(`${root}/mai/v1/chat/completions`, {
          model: config.MAI_THINKING_DEPLOYMENT,
          max_completion_tokens: 8192,
          messages,
          tools: [{ type: 'function', function: { name, description, parameters } }],
          tool_choice: 'required',
          parallel_tool_calls: false,
        }, toolResponseSchema, signal);
        const choice = response.choices[0]!;
        if (choice.finish_reason === 'length') throw new AppError(502, 'INCOMPLETE_PLAN', 'The model could not finish the schedule. Please try again.');
        const calls = choice.message.tool_calls;
        if (!['stop', 'tool_calls'].includes(choice.finish_reason) || calls?.length !== 1 || calls[0]!.function.name !== name) {
          throw new AppError(502, 'INVALID_TOOL_CALL', 'The model did not return the required planning tool call. Please try again.');
        }
        finish(step, `Received a model function call: ${name}.`);
        messages.push(choice.message);
        return calls[0]!;
      };
      const catalogCall = await callTool('get_station_catalog', 'Retrieve the fictional local station catalog, including source IDs, durations, visitor capacities, accessibility and topics.', {
        type: 'object', properties: {}, additionalProperties: false,
      });
      parseStructured(catalogCall.function.arguments, z.object({}).strict());
      const lookup = begin('tool', 'get_station_catalog', 'Reading the application station catalog.', {});
      const catalog = { source: 'Fictional local station catalog', stations };
      messages.push({ role: 'tool', tool_call_id: catalogCall.id, content: JSON.stringify(catalog) });
      finish(lookup, `Returned ${stations.length} fictional stations with durations, capacities, accessibility and topics. No web search or live booking data.`, 'complete', catalog);
      onProgress?.({ type: 'grounding', stations: [...stations] });
      for (let attempt = 0; attempt < 3; attempt++) {
        const call = await callTool('validate_visit_plan', 'Check the proposed plan against the actual visit constraints and retrieved station catalog. Include a short public decision summary and brief reasons for each stop, not internal reasoning.', z.toJSONSchema(generatedPlanSchema));
        let validation = begin('tool', 'validate_visit_plan', 'Checking the function arguments and proposed itinerary.');
        let plan: z.infer<typeof generatedPlanSchema>;
        let checks: string[];
        try {
          let value: unknown;
          try { value = JSON.parse(call.function.arguments); }
          catch { throw new AppError(502, 'INVALID_MODEL_OUTPUT', 'Function arguments must be a JSON object with summary and stops.'); }
          const parsed = generatedPlanSchema.safeParse(value);
          if (!parsed.success) {
            const issues = parsed.error.issues.slice(0, 8).map((issue) => `${issue.path.join('.') || 'plan'}: ${issue.message.slice(0, 160)}`).join('; ');
            throw new AppError(502, 'INVALID_MODEL_OUTPUT', `Correct the proposed itinerary format: ${issues}`);
          }
          plan = parsed.data;
          validation = update({ ...validation, detail: `Checking ${plan.stops.length} proposed stops against timing, transfer, capacity, accessibility and closure constraints.`, input: JSON.stringify(plan, null, 2) });
          checks = validatePlan(plan, input);
        }
        catch (error) {
          if (!(error instanceof AppError) || !['INVALID_PLAN', 'INVALID_MODEL_OUTPUT'].includes(error.code)) throw error;
          const output = { valid: false, error: error.message, constraints: input };
          finish(validation, `Draft rejected. ${error.message}`, 'rejected', output);
          messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(output) });
          continue;
        }
        finish(validation, `Passed: ${checks.join('; ')}.`, 'complete', { valid: true, checks });
        return {
          ...plan, checks, trace, grounding: [...stations],
          model: config.MAI_THINKING_DEPLOYMENT!, latencyMs: Date.now() - start,
        };
      }
      throw new AppError(502, 'INVALID_PLAN', 'The model could not produce a valid schedule after three checked drafts. Adjust the visit constraints and try again.');
    },

    async generateCode(input: CodeRequest, signal: AbortSignal) {
      requireDemo(config, 'code');
      const challenge = challenges.find((entry) => entry.id === input.challenge)!;
      const response = await json(config.MAI_CODE_RESPONSES_URL!, {
        model: config.MAI_CODE_DEPLOYMENT,
        store: false,
        max_output_tokens: 8192,
        instructions: 'Fix the supplied JavaScript function. Return ONLY JSON with fields "source" (the complete plain function declaration, no imports, exports, markdown, logging or top-level calls) and "explanation" (a short visitor-friendly description). Preserve the function name and signature. Only pure, synchronous JavaScript is allowed.',
        input: JSON.stringify(challenge),
      }, responsesSchema, signal);
      if (response.status !== 'completed') throw new AppError(502, 'INCOMPLETE_CODE', 'The coding model did not finish. Please try again.');
      const text = response.output.filter((item) => item.type === 'message')
        .flatMap((item) => item.content ?? [])
        .filter((item) => item.type === 'output_text').map((item) => item.text ?? '').join('');
      return parseStructured(text, generatedCodeSchema);
    },
  };
}
export type Providers = ReturnType<typeof createProviders>;
