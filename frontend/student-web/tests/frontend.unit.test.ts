import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, highlightCode } from '../src/lib/codeHighlight.ts';
import { detectPreExamHeadPose, analyzeFaceLightingAndGlare } from '../src/lib/preExamPose.ts';
import { detectBrowserExtensions } from '../src/lib/extensionDetector.ts';
import { isClientRunnable, runJsInBrowser } from '../src/lib/clientRunner.ts';

describe('Student Frontend Unit Tests', () => {
  describe('codeHighlight.ts', () => {
    it('escapes HTML entities to prevent XSS inside rendered code overlay', () => {
      const escaped = escapeHtml('<script>alert("xss")</script>');
      assert.equal(escaped, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');

      const highlighted = highlightCode('print("<img src=x>")', 'python');
      assert.ok(!highlighted.includes('<img'));
      assert.ok(highlighted.includes('&lt;img src=x&gt;'));
      // Builtin print highlighted in amber (#FFA657), string in green (#7EE787)
      assert.ok(highlighted.includes('#FFA657'));
      assert.ok(highlighted.includes('#7EE787'));
    });

    it('highlights Python, Java, C#, and JavaScript keywords accurately', () => {
      assert.ok(highlightCode('def solve():\n  return 1', 'python').includes('#FF7B72'));
      assert.ok(highlightCode('public class Solution {}', 'java').includes('#FF7B72'));
      assert.ok(highlightCode('namespace App { class Program {} }', 'csharp').includes('#FF7B72'));
      assert.ok(highlightCode('const fn = () => 42;', 'javascript').includes('#FF7B72'));
    });
  });

  describe('preExamPose.ts', () => {
    const makeLandmarks = (noseX: number, noseY = 0.5) => {
      const arr: Array<{ x: number; y: number; z?: number }> = Array.from({ length: 468 }, () => ({
        x: 0.5,
        y: 0.5,
        z: 0,
      }));
      arr[234] = { x: 0.3, y: 0.5 }; // left cheek
      arr[454] = { x: 0.7, y: 0.5 }; // right cheek
      arr[10] = { x: 0.5, y: 0.2 };  // forehead
      arr[152] = { x: 0.5, y: 0.8 }; // chin
      arr[33] = { x: 0.4, y: 0.4 };  // left eye
      arr[263] = { x: 0.6, y: 0.4 }; // right eye
      arr[1] = { x: noseX, y: noseY }; // nose tip
      return arr;
    };

    it('classifies Front, Left, Right, Up/Down poses accurately', () => {
      assert.equal(detectPreExamHeadPose([]), null);
      assert.equal(detectPreExamHeadPose(makeLandmarks(0.5, 0.53))?.pose, 'front');
      assert.equal(detectPreExamHeadPose(makeLandmarks(0.58, 0.53))?.pose, 'left');
      assert.equal(detectPreExamHeadPose(makeLandmarks(0.42, 0.53))?.pose, 'right');
      assert.equal(detectPreExamHeadPose(makeLandmarks(0.5, 0.3))?.pose, 'up_down');
    });

    it('detects dark environment, facial glare, harsh backlight, and balanced lighting', () => {
      const makeCtx = (fillFn: (x: number, y: number) => [number, number, number]) => {
        const w = 100;
        const h = 100;
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const [r, g, b] = fillFn(x, y);
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
          }
        }
        return { getImageData: () => ({ data }) } as unknown as CanvasRenderingContext2D;
      };

      const darkRes = analyzeFaceLightingAndGlare(makeCtx(() => [20, 20, 20]), 100, 100);
      assert.equal(darkRes.status, 'too_dark');

      const glareRes = analyzeFaceLightingAndGlare(makeCtx(() => [250, 250, 250]), 100, 100);
      assert.equal(glareRes.status, 'glare');

      const backlightRes = analyzeFaceLightingAndGlare(
        makeCtx((x, y) => {
          const inFace = x >= 28 && x < 72 && y >= 18 && y < 78;
          return inFace ? [75, 75, 75] : [220, 220, 220];
        }),
        100,
        100
      );
      assert.equal(backlightRes.status, 'backlight');

      const okRes = analyzeFaceLightingAndGlare(makeCtx(() => [125, 125, 125]), 100, 100);
      assert.equal(okRes.status, 'ok');
    });
  });

  describe('extensionDetector.ts', () => {
    it('flags injected extension resources and tampered prototypes without false-triggering on Next.js nodes', () => {
      const origWindow = (globalThis as any).window;
      const origDoc = (globalThis as any).document;
      const origPerf = (globalThis as any).performance;
      const origEvent = (globalThis as any).Event;
      const origEventTarget = (globalThis as any).EventTarget;
      const origFnToString = Function.prototype.toString;

      try {
        const nativePrevent = () => {};
        const nativeStop = () => {};
        const nativeAdd = () => {};
        const tamperedPrevent = () => {};

        Function.prototype.toString = function (this: any) {
          if (this === nativePrevent || this === nativeStop || this === nativeAdd) {
            return 'function () { [native code] }';
          }
          if (this === tamperedPrevent) {
            return 'function () { /* bypassed */ }';
          }
          return origFnToString.call(this);
        };

        (globalThis as any).window = {};
        (globalThis as any).Event = { prototype: { preventDefault: nativePrevent, stopPropagation: nativeStop } };
        (globalThis as any).EventTarget = { prototype: { addEventListener: nativeAdd } };
        (globalThis as any).performance = { getEntriesByType: () => [] };
        (globalThis as any).document = {
          querySelectorAll: () => [],
          querySelector: () => null,
          documentElement: { children: [{ tagName: 'NEXT-ROUTE-ANNOUNCER' }] },
          body: { children: [{ tagName: 'DIV' }] },
        };

        const cleanRes = detectBrowserExtensions();
        assert.equal(cleanRes.detected, false);
        assert.deepEqual(cleanRes.reasons, []);

        // Simulate injected chrome-extension:// script + tampered preventDefault
        (globalThis as any).document.querySelectorAll = () => [
          { getAttribute: (attr: string) => (attr === 'src' ? 'chrome-extension://abc123/content.js' : null) },
        ];
        (globalThis as any).Event.prototype.preventDefault = tamperedPrevent;

        const dirtyRes = detectBrowserExtensions();
        assert.equal(dirtyRes.detected, true);
        assert.ok(dirtyRes.reasons.length >= 2);
      } finally {
        Function.prototype.toString = origFnToString;
        (globalThis as any).window = origWindow;
        (globalThis as any).document = origDoc;
        (globalThis as any).performance = origPerf;
        (globalThis as any).Event = origEvent;
        (globalThis as any).EventTarget = origEventTarget;
      }
    });
  });

  describe('clientRunner.ts', () => {
    it('identifies client-runnable languages and executes isolated JS snippets', async () => {
      assert.equal(isClientRunnable('python'), true);
      assert.equal(isClientRunnable('javascript'), true);
      assert.equal(isClientRunnable('java'), false);
      assert.equal(isClientRunnable('csharp'), false);

      const ok = await runJsInBrowser({
        code: 'const fs = require("fs"); const x = Number(fs.readFileSync(0,"utf-8").trim()); console.log(x + 10);',
        input: '32',
        timeLimitMs: 1000,
      });
      assert.equal(ok.verdict, 'PASSED');
      assert.equal(ok.stdout, '42');

      const err = await runJsInBrowser({
        code: 'throw new Error("bad_input");',
        input: '',
        timeLimitMs: 1000,
      });
      assert.equal(err.verdict, 'RUNTIME_ERROR');
      assert.ok(err.stderr.includes('bad_input'));
    });
  });
});
