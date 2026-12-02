import { z } from 'zod';

export const demoIds = ['creative', 'voice', 'transcribe', 'planner', 'code'] as const;
export type DemoId = (typeof demoIds)[number];
export const demoIdSchema = z.enum(demoIds);

export const imageRequestSchema = z.object({
  prompt: z.string().trim().min(5).max(1200),
  format: z.enum(['square', 'landscape', 'portrait']),
  imageBase64: z.string().min(1).max(7_000_000).optional(),
}).strict();
export type ImageRequest = z.infer<typeof imageRequestSchema>;
export const imageResultSchema = z.object({
  imageBase64: z.string().min(1),
  model: z.string(),
  latencyMs: z.number(),
});
export type ImageResult = z.infer<typeof imageResultSchema>;

export const voices = [
  { id: 'en-US-Harper', label: 'Harper / English', locale: 'en-US', styles: ['neutral', 'narrator', 'educational', 'excited', 'hopeful', 'softvoice'] },
  { id: 'en-US-Ethan', label: 'Ethan / English', locale: 'en-US', styles: ['neutral', 'excited', 'hopeful', 'softvoice'] },
  { id: 'da-DK-Harper', label: 'Harper / Danish', locale: 'da-DK', styles: ['neutral', 'narrator', 'educational'] },
  { id: 'de-DE-Harper', label: 'Harper / German', locale: 'de-DE', styles: ['neutral', 'narrator', 'educational'] },
] as const;
export const voiceRequestSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  voice: z.enum(['en-US-Harper', 'en-US-Ethan', 'da-DK-Harper', 'de-DE-Harper']),
  style: z.enum(['neutral', 'narrator', 'educational', 'excited', 'hopeful', 'softvoice']),
}).strict().refine(
  (value) => voices.some((voice) => voice.id === value.voice && voice.styles.some((style) => style === value.style)),
  { message: 'This style is not supported by the selected voice.', path: ['style'] },
);
export type VoiceRequest = z.infer<typeof voiceRequestSchema>;

export const transcriptionOptionsSchema = z.object({
  style: z.enum(['verbatim', 'clean']),
  diarize: z.boolean(),
  keywords: z.array(z.string().trim().min(1).max(80)).max(20),
}).strict();
export type TranscriptionOptions = z.infer<typeof transcriptionOptionsSchema>;
export const transcriptionResultSchema = z.object({
  text: z.string(),
  phrases: z.array(z.object({
    text: z.string(),
    speaker: z.string().optional(),
    offsetMs: z.number().optional(),
    durationMs: z.number().optional(),
  })),
  latencyMs: z.number(),
  model: z.string(),
});
export type TranscriptionResult = z.infer<typeof transcriptionResultSchema>;

export const topics = ['Creativity', 'Voice', 'Agents', 'Data', 'Robotics'] as const;
export const stations = [
  { id: 'creative', name: 'Creative Studio', duration: 12, capacity: 16, accessible: true, topic: 'Creativity' },
  { id: 'voice', name: 'Voice Lab', duration: 10, capacity: 8, accessible: true, topic: 'Voice' },
  { id: 'agents', name: 'Agent Workshop', duration: 15, capacity: 12, accessible: true, topic: 'Agents' },
  { id: 'data', name: 'Data Discovery', duration: 12, capacity: 16, accessible: true, topic: 'Data' },
  { id: 'robotics', name: 'Robotics Bench', duration: 18, capacity: 6, accessible: false, topic: 'Robotics' },
  { id: 'showcase', name: 'AI Showcase', duration: 8, capacity: 20, accessible: true, topic: 'Agents' },
] as const;
export const stationIdSchema = z.enum(['creative', 'voice', 'agents', 'data', 'robotics', 'showcase']);
export const stationSchema = z.object({
  id: stationIdSchema,
  name: z.string(),
  duration: z.number().int().positive(),
  capacity: z.number().int().positive(),
  accessible: z.boolean(),
  topic: z.enum(topics),
});
export const planStepSchema = z.object({
  id: z.number().int().nonnegative(),
  kind: z.enum(['input', 'model', 'tool']),
  status: z.enum(['running', 'complete', 'rejected']),
  title: z.string().max(120),
  detail: z.string().max(2000),
  input: z.string().max(20_000).optional(),
  output: z.string().max(20_000).optional(),
  elapsedMs: z.number().nonnegative(),
});
export type PlanStep = z.infer<typeof planStepSchema>;
export const planRequestSchema = z.object({
  minutes: z.number().int().min(20).max(120),
  groupSize: z.number().int().min(1).max(16),
  accessible: z.boolean(),
  interests: z.array(z.enum(topics)).min(1).max(5),
  closedStation: stationIdSchema.optional(),
  previousStops: z.array(stationIdSchema).max(6).optional(),
}).strict();
export type PlanRequest = z.infer<typeof planRequestSchema>;
export const generatedPlanSchema = z.object({
  summary: z.string().min(1).max(800),
  stops: z.array(z.object({
    stationId: stationIdSchema,
    startMinute: z.number().int().nonnegative(),
    reason: z.string().min(1).max(300),
  }).strict()).min(1).max(6),
}).strict();
export type GeneratedPlan = z.infer<typeof generatedPlanSchema>;
export const planResultSchema = generatedPlanSchema.extend({
  latencyMs: z.number(),
  model: z.string(),
  checks: z.array(z.string()),
  trace: z.array(planStepSchema).max(32),
  grounding: z.array(stationSchema).max(6),
});
export type PlanResult = z.infer<typeof planResultSchema>;
export const planProgressSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('step'), step: planStepSchema }),
  z.object({ type: z.literal('grounding'), stations: z.array(stationSchema).max(6) }),
]);
export type PlanProgress = z.infer<typeof planProgressSchema>;
export const planStreamEventSchema = z.union([
  planProgressSchema,
  z.object({ type: z.literal('result'), result: planResultSchema }),
  z.object({ type: z.literal('error'), error: z.string(), code: z.string() }),
]);
export type PlanStreamEvent = z.infer<typeof planStreamEventSchema>;

export const challenges = [
  {
    id: 'basket', name: 'The shopping basket',
    description: 'Multiply each price by its quantity, then sum the line totals. An empty basket costs zero.',
    signature: 'calculateTotal(items)',
    source: 'function calculateTotal(items) {\n  return items.reduce((total, item) => total + item.price, 0);\n}',
    tests: [
      { name: 'Two of the same item', input: [[{ price: 25, quantity: 2 }]], expected: 50 },
      { name: 'Mixed basket', input: [[{ price: 10, quantity: 3 }, { price: 5, quantity: 2 }]], expected: 40 },
      { name: 'Empty basket', input: [[]], expected: 0 },
    ],
  },
  {
    id: 'discount', name: 'The discount that grew',
    description: 'Return the price after a percentage discount, rounded to two decimals. A 20% discount on 100 costs 80.',
    signature: 'discountedPrice(price, percent)',
    source: 'function discountedPrice(price, percent) {\n  return price * (1 + percent / 100);\n}',
    tests: [
      { name: 'Twenty percent off', input: [100, 20], expected: 80 },
      { name: 'No discount', input: [50, 0], expected: 50 },
      { name: 'Round currency', input: [19.99, 15], expected: 16.99 },
    ],
  },
  {
    id: 'average', name: 'The missing zero',
    description: 'Return the arithmetic mean. An empty array returns zero. Zero values must count.',
    signature: 'average(values)',
    source: 'function average(values) {\n  const nonZero = values.filter(Boolean);\n  return nonZero.reduce((a, b) => a + b, 0) / nonZero.length;\n}',
    tests: [
      { name: 'Zero is a value', input: [[0, 10]], expected: 5 },
      { name: 'Empty input', input: [[]], expected: 0 },
      { name: 'Negative values', input: [[-10, 0, 10]], expected: 0 },
    ],
  },
] as const;
export const codeRequestSchema = z.object({ challenge: z.enum(['basket', 'discount', 'average']) }).strict();
export type CodeRequest = z.infer<typeof codeRequestSchema>;
export const generatedCodeSchema = z.object({
  source: z.string().min(10).max(6000),
  explanation: z.string().min(1).max(1200),
}).strict();
export const testResultsSchema = z.array(z.object({
  name: z.string(),
  passed: z.boolean(),
  expected: z.number(),
  actual: z.number().nullable(),
  error: z.string().optional(),
})).min(1);
export const codeResultSchema = generatedCodeSchema.extend({
  before: testResultsSchema,
  after: testResultsSchema,
  latencyMs: z.number(),
  model: z.string(),
});
export type CodeResult = z.infer<typeof codeResultSchema>;

export const capabilitiesSchema = z.object({
  idleTimeoutSeconds: z.number(),
  demos: z.record(demoIdSchema, z.object({
    configured: z.boolean(),
    model: z.string(),
    missing: z.array(z.string()),
  })),
});
export type Capabilities = z.infer<typeof capabilitiesSchema>;
