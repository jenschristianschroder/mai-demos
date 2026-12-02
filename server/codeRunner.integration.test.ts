import { describe, expect, it } from 'vitest';
import { challenges } from '../shared/contracts.ts';
import { configSchema } from './config.ts';
import { runCode } from './codeRunner.ts';

describe.skipIf(process.env.RUN_DOCKER_TESTS !== 'true')('real isolated Docker execution (opt-in)', () => {
  const config = configSchema.parse({ ENABLE_CODE_EXECUTION: 'true', CODE_RUNNER_IMAGE: process.env.CODE_RUNNER_IMAGE ?? 'node:24-alpine' });
  it('observes original failures and verifies a repair without executing either on the host', async () => {
    const challenge = challenges[0];
    const before = await runCode(config, challenge, challenge.source, new AbortController().signal);
    expect(before.some((test) => !test.passed)).toBe(true);
    const after = await runCode(config, challenge, 'function calculateTotal(items) { return items.reduce((sum, item) => sum + item.price * item.quantity, 0); }', new AbortController().signal);
    expect(after.every((test) => test.passed)).toBe(true);
  }, 45_000);
  it('bounds infinite loops and denies host process access inside the inner VM', async () => {
    const loops = await runCode(config, challenges[0], 'function calculateTotal() { while (true) {} }', new AbortController().signal);
    expect(loops.every((test) => !test.passed && test.error)).toBe(true);
    const processAccess = await runCode(config, challenges[0], 'function calculateTotal() { return process.pid; }', new AbortController().signal);
    expect(processAccess.every((test) => !test.passed)).toBe(true);
  }, 45_000);
});
