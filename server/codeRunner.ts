import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { testResultsSchema, type challenges } from '../shared/contracts.ts';
import type { z } from 'zod';
import type { Config } from './config.ts';
import { AppError } from './errors.ts';

type Challenge = (typeof challenges)[number];

// This VM is defense in depth INSIDE Docker, never the host security boundary.
const harness = `
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const { source, functionName, tests } = JSON.parse(readFileSync(0, 'utf8'));
const results = tests.map(test => {
  try {
    const script = new vm.Script('"use strict";\\n' + source + '\\n' + functionName + '(' + test.input.map(value => JSON.stringify(value)).join(',') + ')');
    const result = script.runInNewContext(Object.create(null), {
      timeout: 500, contextCodeGeneration: { strings: false, wasm: false },
      microtaskMode: 'afterEvaluate'
    });
    const actual = typeof result === 'number' && Number.isFinite(result) ? result : null;
    return { name: test.name, passed: actual !== null && Math.abs(actual - test.expected) < 0.000001, expected: test.expected, actual };
  } catch {
    return { name: test.name, passed: false, expected: test.expected, actual: null, error: 'The function failed or exceeded its time limit.' };
  }
});
process.stdout.write(JSON.stringify(results));
`;

export function dockerArguments(name: string, image: string) {
  return [
    'run', '--name', name, '--pull=never',
    '--network=none', '--read-only', '--memory=96m', '--memory-swap=96m',
    '--cpus=0.5', '--pids-limit=32', '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true', '--user=65534:65534',
    '--log-driver=none', '--interactive',
    image, 'node', '--input-type=module', '-e', harness,
  ];
}

function execute(args: string[], input?: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('docker', args, {
      timeout: 12_000, maxBuffer: 32_000, signal, windowsHide: true,
    }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
    // execFile buffers stderr; stdin errors arrive separately if Docker exits early.
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') reject(error);
    });
    child.stdin?.end(input);
  });
}

export async function runCode(config: Config, challenge: Challenge, source: string, signal: AbortSignal) {
  if (!config.ENABLE_CODE_EXECUTION) {
    throw new AppError(503, 'RUNNER_DISABLED', 'Code execution is disabled. A dedicated Docker worker must be configured by the operator.');
  }
  const name = `mai-test-${randomUUID()}`;
  let originalError: unknown;
  let results: z.infer<typeof testResultsSchema> | undefined;
  try {
    const stdout = await execute(dockerArguments(name, config.CODE_RUNNER_IMAGE), JSON.stringify({
      source, functionName: challenge.signature.split('(')[0], tests: challenge.tests,
    }), signal);
    results = testResultsSchema.parse(JSON.parse(stdout));
    if (results.length !== challenge.tests.length || results.some((result, index) =>
      result.name !== challenge.tests[index]!.name || result.expected !== challenge.tests[index]!.expected)) {
      throw new AppError(502, 'INVALID_TEST_OUTPUT', 'The code worker returned an invalid test report.');
    }
  } catch (error) {
    originalError = error;
    console.error(JSON.stringify({ event: 'code-worker-failed', container: name, error: error instanceof Error ? error.name : 'Unknown' }));
  }
  // Killing the client alone does not stop a container. Always remove this exact, owned container.
  try { await execute(['rm', '--force', name]); }
  catch (error) {
    console.error(JSON.stringify({ event: 'code-worker-cleanup', container: name, error: error instanceof Error ? error.name : 'Unknown' }));
    try {
      const remaining = await execute(['ps', '--all', '--quiet', '--filter', `name=^/${name}$`]);
      if (remaining.trim()) throw new AppError(503, 'RUNNER_CLEANUP_FAILED', 'The code worker could not be stopped. Ask the operator to stop the worker before continuing.');
    } catch (verificationError) {
      if (!originalError) throw verificationError;
      console.error(JSON.stringify({ event: 'code-worker-cleanup-unverified', container: name }));
    }
  }
  if (signal.aborted) throw signal.reason;
  if (originalError instanceof AppError) throw originalError;
  if (originalError || !results) throw new AppError(503, 'RUNNER_UNAVAILABLE', 'The isolated code worker failed. Check that the Linux Docker engine is running and the runner image is already pulled.');
  return results;
}
