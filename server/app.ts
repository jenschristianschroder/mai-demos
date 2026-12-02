import express, { type ErrorRequestHandler, type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import {
  challenges, codeRequestSchema, imageRequestSchema, planRequestSchema,
  transcriptionOptionsSchema, voiceRequestSchema, type PlanStreamEvent,
} from '../shared/contracts.ts';
import { getCapabilities, requireDemo, type Config } from './config.ts';
import { createProviders, type Providers } from './providers.ts';
import { runCode } from './codeRunner.ts';
import { AppError } from './errors.ts';

type Work = (req: Request, res: Response, signal: AbortSignal) => Promise<void>;

export function createApp(config: Config, providers: Providers = createProviders(config), runner = runCode) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet({
    frameguard: false,
    contentSecurityPolicy: { directives: {
      'frame-ancestors': ["'self'", ...(config.KIOSK_ORIGIN ? [config.KIOSK_ORIGIN] : [])],
      'img-src': ["'self'", 'data:', 'blob:'],
      'media-src': ["'self'", 'blob:'],
      'upgrade-insecure-requests': null,
    } },
  }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get(['/health/startup', '/health/live', '/health/ready'], (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/api/capabilities', (_req, res) => res.json(getCapabilities(config)));
  app.use('/api', rateLimit({
    windowMs: 60_000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a minute and try again.', code: 'RATE_LIMITED' },
  }));
  app.use('/api', (req, _res, next) => {
    if (req.method !== 'POST') { next(); return; }
    const origin = req.get('origin');
    if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.get('host'))) {
      next(new AppError(403, 'ORIGIN_REJECTED', 'Requests must originate from the demo application.'));
      return;
    }
    next();
  });
  app.use(express.json({ limit: '8mb' }));

  let activeRequests = 0;
  const modelHandler = (work: Work) => async (req: Request, res: Response, next: NextFunction) => {
    if (activeRequests >= 2) {
      next(new AppError(429, 'BUSY', 'Two demos are already running. Please wait for one to finish.'));
      return;
    }
    activeRequests++;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new AppError(504, 'TIMEOUT', 'The model request timed out. Please try again.')), 210_000);
    const cancel = () => { if (!res.writableEnded) controller.abort(new AppError(499, 'CANCELLED', 'Request cancelled.')); };
    res.on('close', cancel);
    try { await work(req, res, controller.signal); }
    catch (error) { next(controller.signal.aborted ? controller.signal.reason : error); }
    finally {
      clearTimeout(timeout);
      res.off('close', cancel);
      activeRequests--;
    }
  };

  app.post('/api/image', modelHandler(async (req, res, signal) => {
    const input = imageRequestSchema.parse(req.body);
    res.json(await providers.image(input, signal));
  }));
  app.post('/api/voice', modelHandler(async (req, res, signal) => {
    const input = voiceRequestSchema.parse(req.body);
    const start = Date.now();
    const audio = await providers.voice(input, signal);
    res.set({ 'Content-Type': 'audio/mpeg', 'X-Latency-Ms': String(Date.now() - start) }).send(audio);
  }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 1, fieldSize: 4096 } });
  app.post('/api/transcribe', upload.single('audio'), modelHandler(async (req, res, signal) => {
    if (!req.file) throw new AppError(400, 'MISSING_AUDIO', 'Choose or record an audio clip first.');
    let options: unknown;
    try { options = JSON.parse(String(req.body?.options)); }
    catch { throw new AppError(400, 'INVALID_OPTIONS', 'Transcription options must be valid JSON.'); }
    res.json(await providers.transcribe(req.file.buffer, 'recording.wav', transcriptionOptionsSchema.parse(options), signal));
  }));
  app.post('/api/plan', modelHandler(async (req, res, signal) => {
    res.json(await providers.plan(planRequestSchema.parse(req.body), signal));
  }));
  app.post('/api/plan/stream', modelHandler(async (req, res, signal) => {
    const input = planRequestSchema.parse(req.body);
    requireDemo(config, 'planner');
    res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const send = (event: PlanStreamEvent) => {
      if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
    };
    try {
      const result = await providers.plan(input, signal, send);
      signal.throwIfAborted();
      send({ type: 'result', result });
    } catch (reason) {
      const error: unknown = signal.aborted ? signal.reason : reason;
      console.error(JSON.stringify({ event: 'plan-stream-error', error: error instanceof Error ? error.name : 'Unknown', code: error instanceof AppError ? error.code : undefined }));
      send({
        type: 'error',
        code: error instanceof AppError ? error.code : 'INTERNAL_ERROR',
        error: error instanceof AppError ? error.message : 'The planning request failed. Please try again or ask the kiosk operator to check the server logs.',
      });
    } finally { res.end(); }
  }));
  app.post('/api/code/fix', modelHandler(async (req, res, signal) => {
    const input = codeRequestSchema.parse(req.body);
    requireDemo(config, 'code');
    const challenge = challenges.find((entry) => entry.id === input.challenge)!;
    const start = Date.now();
    const before = await runner(config, challenge, challenge.source, signal);
    const generated = await providers.generateCode(input, signal);
    const after = await runner(config, challenge, generated.source, signal);
    res.json({ ...generated, before, after, latencyMs: Date.now() - start, model: config.MAI_CODE_DEPLOYMENT });
  }));

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'API route not found.')));
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  app.use(express.static(dist, {
    index: false,
    maxAge: 0,
    setHeaders: (res, filePath) => {
      if (filePath === path.join(dist, 'samples', 'harbour.svg')) {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      }
    },
  }));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));

  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    console.error(JSON.stringify({ event: 'request-error', error: error instanceof Error ? error.name : 'Unknown', code: error instanceof AppError ? error.code : undefined }));
    if (res.destroyed || res.headersSent) return;
    if (error instanceof AppError) { res.status(error.status).json({ error: error.message, code: error.code }); return; }
    if (error instanceof ZodError) { res.status(400).json({ error: error.issues.map((issue) => issue.message).join(' '), code: 'INVALID_INPUT' }); return; }
    if (error instanceof multer.MulterError) { res.status(400).json({ error: 'Upload one audio file up to 15 MB.', code: 'INVALID_UPLOAD' }); return; }
    if (error instanceof Error && 'status' in error && (error.status === 413 || error.status === 400)) {
      res.status(error.status).json({ error: error.status === 413 ? 'The request is too large.' : 'The request body is not valid JSON.', code: 'INVALID_BODY' });
      return;
    }
    res.status(500).json({ error: 'The request could not be completed. Ask the kiosk operator to check the server logs and Azure credentials.', code: 'INTERNAL_ERROR' });
  };
  app.use(errorHandler);
  return app;
}
