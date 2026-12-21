import { BaseRunner } from '../src/modules/execution/runners/baseRunner.js';
import { executionService } from '../src/modules/execution/executionService.js';
import { ExecutionQueue } from '../src/modules/execution/executionQueue.js';
import { SUBMISSION_VERDICT } from '@codeathon/shared';

describe('Compiler Engine: Security Sandbox, Verdicts & Concurrency Load', () => {
  it('sanitizes child process environment variables so secrets are never exposed to student code', () => {
    const runner = new BaseRunner();
    const safeEnv = runner.getSanitizedEnv();

    expect(safeEnv.MONGO_URI).toBeUndefined();
    expect(safeEnv.JWT_ACCESS_SECRET).toBeUndefined();
    expect(safeEnv.JWT_REFRESH_SECRET).toBeUndefined();
    expect(safeEnv.R2_SECRET_ACCESS_KEY).toBeUndefined();
    expect(safeEnv.BREVO_API_KEY).toBeUndefined();
    expect(safeEnv.SUPER_ADMIN_PASSWORD).toBeUndefined();
  });

  it('executes JavaScript code cleanly and handles PASSED, RUNTIME_ERROR, COMPILE_ERROR, and TLE', async () => {
    const passRes = await executionService.executeCode({
      language: 'javascript',
      code: 'const fs = require("fs"); const n = Number(fs.readFileSync(0,"utf8").trim()); console.log(n * 2);',
      input: '21',
      timeLimitMs: 3000,
    });
    expect(passRes.verdict).toBe(SUBMISSION_VERDICT.PASSED);
    expect(passRes.stdout).toBe('42');

    const syntaxRes = await executionService.executeCode({
      language: 'javascript',
      code: 'const broken = ;',
      timeLimitMs: 3000,
    });
    expect(syntaxRes.verdict).toBe(SUBMISSION_VERDICT.COMPILE_ERROR);

    const runtimeRes = await executionService.executeCode({
      language: 'javascript',
      code: 'throw new Error("boom");',
      timeLimitMs: 3000,
    });
    expect(runtimeRes.verdict).toBe(SUBMISSION_VERDICT.RUNTIME_ERROR);
    expect(runtimeRes.stderr).toContain('boom');

    const tleRes = await executionService.executeCode({
      language: 'javascript',
      code: 'while (true) {}',
      timeLimitMs: 350,
    });
    expect(tleRes.verdict).toBe(SUBMISSION_VERDICT.TLE);
  });

  it('terminates runaway stdout exceeding 512KB with Output Limit Exceeded', async () => {
    const runner = new BaseRunner();
    const res = await runner.runProcess({
      command: 'node',
      args: ['-e', 'console.log("A".repeat(600000));'],
      cwd: process.cwd(),
      timeLimitMs: 4000,
      isolate: false,
    });
    expect(res.verdict).toBe(SUBMISSION_VERDICT.RUNTIME_ERROR);
    expect(res.stderr).toMatch(/Output Limit Exceeded/);
  });

  it('handles 50 concurrent execution requests under strict concurrency cap without dropping jobs', async () => {
    const queue = new ExecutionQueue(2, 100);
    let active = 0;
    let peak = 0;

    const jobs = Array.from({ length: 50 }, (_, idx) =>
      queue.enqueue(async () => {
        active++;
        if (active > peak) peak = active;
        await new Promise((r) => setTimeout(r, 8));
        active--;
        return idx * 2;
      })
    );

    const results = await Promise.all(jobs);
    expect(results).toHaveLength(50);
    expect(results[0]).toBe(0);
    expect(results[49]).toBe(98);
    expect(peak).toBeLessThanOrEqual(2);
    expect(queue.getStats().queuedTasks).toBe(0);
    expect(queue.getStats().activeWorkers).toBe(0);
  });
});
