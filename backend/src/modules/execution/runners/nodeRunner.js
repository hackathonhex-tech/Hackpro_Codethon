import fs from 'fs';
import path from 'path';
import { BaseRunner } from './baseRunner.js';
import { SUBMISSION_VERDICT } from '@codeathon/shared';

export class NodeRunner extends BaseRunner {
  async execute({ code, input = '', timeLimitMs = 2000, memoryLimitMb = 256 }) {
    const [result] = await this.executeBatch({
      code,
      testCases: [{ input }],
      timeLimitMs,
      memoryLimitMb,
    });
    return result;
  }

  /**
   * Write script once and execute all test cases inside the same workspace.
   */
  async executeBatch({ code, testCases = [], timeLimitMs = 2000, memoryLimitMb = 256 }) {
    if (!testCases.length) return [];

    const workspace = this.createTempWorkspace('codeathon-js-');
    const scriptPath = path.join(workspace, 'solution.js');

    try {
      fs.writeFileSync(scriptPath, code, 'utf8');
      const results = [];

      for (const tc of testCases) {
        const result = await this.runProcess({
          command: 'node',
          args: [`--max-old-space-size=${memoryLimitMb}`, 'solution.js'],
          cwd: workspace,
          input: tc?.input ?? '',
          timeLimitMs,
        });

        if (result.verdict) {
          results.push(result);
        } else if (result.exitCode !== 0) {
          const isSyntax =
            result.stderr.includes('SyntaxError:') ||
            result.stderr.includes('Unexpected token') ||
            result.stderr.includes('Unexpected identifier');

          results.push({
            stdout: result.stdout,
            stderr: result.stderr,
            verdict: isSyntax ? SUBMISSION_VERDICT.COMPILE_ERROR : SUBMISSION_VERDICT.RUNTIME_ERROR,
            timeMs: result.timeMs,
            memoryKb: 25000,
          });
        } else {
          results.push({
            stdout: result.stdout,
            stderr: result.stderr,
            verdict: SUBMISSION_VERDICT.PASSED,
            timeMs: result.timeMs,
            memoryKb: 22000,
          });
        }
      }

      return results;
    } finally {
      this.cleanupWorkspace(workspace);
    }
  }
}

export const nodeRunner = new NodeRunner();
