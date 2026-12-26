import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, highlightCode } from '../src/lib/codeHighlight.ts';
import {
  detectPreExamHeadPose,
  analyzeFaceLightingAndGlare,
  PRE_MEDIAPIPE_WASM_URL,
  PRE_FACE_MODEL_URL,
  withTimeout,
  preloadPreExamFaceLandmarker,
  getSharedPreExamFaceLandmarker,
  resetSharedPreExamFaceLandmarkerCache,
} from '../src/lib/preExamPose.ts';
import { detectBrowserExtensions } from '../src/lib/extensionDetector.ts';
import { isClientRunnable, runJsInBrowser } from '../src/lib/clientRunner.ts';
import { getCodeCompletions, applyCompletionToCode } from '../src/lib/codeAutocomplete.ts';
import {
  extractFaceIdentitySignature,
  computeFaceIdentityMatch,
  isForwardFacingForIdentity,
  sanitizeSignaturePayload,
  type LandmarkPoint,
} from '../src/lib/faceIdentity.ts';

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

    it('uses same-origin MediaPipe paths for SEB compatibility and enforces load timeouts', async () => {
      assert.equal(PRE_MEDIAPIPE_WASM_URL, '/mediapipe/wasm');
      assert.equal(PRE_FACE_MODEL_URL, '/mediapipe/models/face_landmarker.task');
      const ok = await withTimeout(Promise.resolve('loaded'), 200, 'fast');
      assert.equal(ok, 'loaded');
      await assert.rejects(
        withTimeout(new Promise(() => {}), 30, 'hung_seb_gpu'),
        /hung_seb_gpu timed out/
      );
    });

    it('deduplicates preload calls and auto-retries silently after a transient cold-load error', async () => {
      resetSharedPreExamFaceLandmarkerCache();
      let calls = 0;
      const fakeDetector = { detect: () => ({ faceLandmarks: [] }), close: () => {} };
      const singleLoader = async () => {
        calls += 1;
        return fakeDetector;
      };

      const [a, b] = await Promise.all([
        preloadPreExamFaceLandmarker(3, singleLoader),
        preloadPreExamFaceLandmarker(3, singleLoader),
      ]);
      assert.equal(a, fakeDetector);
      assert.equal(b, fakeDetector);
      assert.equal(calls, 1);

      resetSharedPreExamFaceLandmarkerCache();
      let flakyCalls = 0;
      const flakyLoader = async () => {
        flakyCalls += 1;
        if (flakyCalls === 1) {
          throw new Error('Cold SEB timeout');
        }
        return fakeDetector;
      };
      const recovered = await getSharedPreExamFaceLandmarker(3, flakyLoader, 10);
      assert.equal(recovered, fakeDetector);
      assert.equal(flakyCalls, 2);
      resetSharedPreExamFaceLandmarkerCache();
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

  describe('codeAutocomplete.ts', () => {
    it('suggests Java System.out methods dynamically and places caret inside parentheses', () => {
      const code = 'public class Solution {\n  public static void main(String[] args) {\n    System.out.pr\n  }\n}';
      const cursor = code.indexOf('System.out.pr') + 'System.out.pr'.length;
      const { context, suggestions } = getCodeCompletions(code, cursor, 'java');

      assert.equal(context.isMemberAccess, true);
      assert.equal(context.receiverChain, 'System.out');
      assert.equal(context.prefix, 'pr');
      const println = suggestions.find((s) => s.label === 'println');
      assert.ok(println);

      const applied = applyCompletionToCode(code, println!, context);
      assert.ok(applied.nextCode.includes('System.out.println()'));
      // Caret placed cleanly between '(' and ')'
      assert.equal(applied.nextCode[applied.nextCursor - 1], '(');
      assert.equal(applied.nextCode[applied.nextCursor], ')');
    });

    it('infers declared Java variable types (List, Scanner, String) and user-defined methods', () => {
      const code = [
        'import java.util.*;',
        'public class Solution {',
        '  private static int solveGrid(int n) { return n; }',
        '  public static void main(String[] args) {',
        '    Scanner sc = new Scanner(System.in);',
        '    List<Integer> nums = new ArrayList<>();',
        '    String word = "hello";',
        '    sc.nextI',
        '    nums.',
        '    word.sub',
        '    sol',
        '  }',
        '}',
      ].join('\n');

      const scCursor = code.indexOf('sc.nextI') + 'sc.nextI'.length;
      const scRes = getCodeCompletions(code, scCursor, 'java');
      assert.ok(scRes.suggestions.some((s) => s.label === 'nextInt'));

      const numsCursor = code.indexOf('nums.') + 'nums.'.length;
      const numsRes = getCodeCompletions(code, numsCursor, 'java');
      assert.ok(numsRes.suggestions.some((s) => s.label === 'add'));
      assert.ok(numsRes.suggestions.some((s) => s.label === 'size'));

      const wordCursor = code.indexOf('word.sub') + 'word.sub'.length;
      const wordRes = getCodeCompletions(code, wordCursor, 'java');
      assert.ok(wordRes.suggestions.some((s) => s.label === 'substring'));

      const fnCursor = code.indexOf('    sol') + '    sol'.length;
      const fnRes = getCodeCompletions(code, fnCursor, 'java');
      assert.ok(fnRes.suggestions.some((s) => s.label === 'solveGrid'));
    });

    it('supports Python & JavaScript completions and skips comments unless triggered manually', () => {
      const pyCode = 'nums = [1, 2, 3]\nnums.app';
      const pyRes = getCodeCompletions(pyCode, pyCode.length, 'python');
      assert.ok(pyRes.suggestions.some((s) => s.label === 'append'));

      const jsCode = 'console.lo';
      const jsRes = getCodeCompletions(jsCode, jsCode.length, 'javascript');
      assert.ok(jsRes.suggestions.some((s) => s.label === 'log'));

      const commentCode = '// System.out.pr';
      const autoComment = getCodeCompletions(commentCode, commentCode.length, 'java', false);
      assert.equal(autoComment.suggestions.length, 0);

      const manualComment = getCodeCompletions(commentCode, commentCode.length, 'java', true);
      assert.ok(manualComment.suggestions.some((s) => s.label === 'println'));
    });
  });

  describe('faceIdentity.ts', () => {
    function buildSyntheticLandmarks(overrides: Record<number, LandmarkPoint> = {}, mirrored = false): LandmarkPoint[] {
      const lm: LandmarkPoint[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
      const base: Record<number, LandmarkPoint> = {
        1: { x: 0.5, y: 0.52, z: -0.04 }, // nose tip
        2: { x: 0.5, y: 0.59, z: -0.02 }, // subnasale
        10: { x: 0.5, y: 0.2, z: 0 }, // forehead
        33: { x: 0.37, y: 0.4, z: 0 }, // LE outer
        133: { x: 0.44, y: 0.4, z: 0 }, // LE inner
        362: { x: 0.56, y: 0.4, z: 0 }, // RE inner
        263: { x: 0.63, y: 0.4, z: 0 }, // RE outer
        168: { x: 0.5, y: 0.4, z: 0 }, // glabella
        129: { x: 0.45, y: 0.55, z: 0 }, // alar L
        358: { x: 0.55, y: 0.55, z: 0 }, // alar R
        105: { x: 0.4, y: 0.33, z: 0 }, // brow L
        334: { x: 0.6, y: 0.33, z: 0 }, // brow R
        234: { x: 0.29, y: 0.48, z: 0.03 }, // cheek L
        454: { x: 0.71, y: 0.48, z: 0.03 }, // cheek R
        127: { x: 0.31, y: 0.42, z: 0.02 }, // temple L
        356: { x: 0.69, y: 0.42, z: 0.02 }, // temple R
        172: { x: 0.34, y: 0.68, z: 0.03 }, // jaw L
        397: { x: 0.66, y: 0.68, z: 0.03 }, // jaw R
        58: { x: 0.36, y: 0.64, z: 0.03 }, // gonion L
        288: { x: 0.64, y: 0.64, z: 0.03 }, // gonion R
        61: { x: 0.43, y: 0.67, z: 0 }, // mouth L
        291: { x: 0.57, y: 0.67, z: 0 }, // mouth R
        152: { x: 0.5, y: 0.79, z: 0.01 }, // chin
        ...overrides,
      };
      for (const [idxStr, pt] of Object.entries(base)) {
        const idx = Number(idxStr);
        lm[idx] = mirrored ? { x: 1 - pt.x, y: pt.y, z: pt.z ?? 0 } : pt;
      }
      return lm;
    }

    function createSyntheticCtx(
      w: number,
      h: number,
      pixelShader: (nx: number, ny: number) => [number, number, number]
    ) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [r, g, b] = pixelShader(x / w, y / h);
          const idx = (y * w + x) * 4;
          data[idx] = Math.max(0, Math.min(255, r));
          data[idx + 1] = Math.max(0, Math.min(255, g));
          data[idx + 2] = Math.max(0, Math.min(255, b));
          data[idx + 3] = 255;
        }
      }
      return {
        getImageData: () => ({ data, width: w, height: h }),
      } as unknown as CanvasRenderingContext2D;
    }

    it('matches same candidate across brightness shift and camera mirror flip, while flagging a different person', () => {
      const w = 160;
      const h = 120;
      const personAShader = (nx: number, ny: number, brightnessGain = 1): [number, number, number] => {
        // Distinct eye sockets + brow ridge + warm skin tone
        const eyeL = Math.hypot(nx - 0.405, ny - 0.4) < 0.04 ? -55 : 0;
        const eyeR = Math.hypot(nx - 0.595, ny - 0.4) < 0.04 ? -55 : 0;
        const beardBand = ny > 0.63 ? -28 : 0;
        const r = (185 + eyeL + eyeR + beardBand + Math.sin(nx * 14) * 15) * brightnessGain;
        const g = (145 + eyeL + eyeR + beardBand + Math.cos(ny * 10) * 12) * brightnessGain;
        const b = (120 + eyeL + eyeR + beardBand) * brightnessGain;
        return [r, g, b];
      };

      const lmBaseline = buildSyntheticLandmarks();
      const ctxBaseline = createSyntheticCtx(w, h, (nx, ny) => personAShader(nx, ny, 1.0));
      const sigBaseline = extractFaceIdentitySignature(lmBaseline, ctxBaseline, w, h);
      assert.ok(sigBaseline);
      assert.equal(sigBaseline.geom.length, 18);
      assert.equal(sigBaseline.patch.length, 144);

      // Same person with brighter lighting (1.28x exposure gain) and slight translation
      const ctxBrighter = createSyntheticCtx(w, h, (nx, ny) => personAShader(nx, ny, 1.28));
      const sigBrighter = extractFaceIdentitySignature(lmBaseline, ctxBrighter, w, h);
      assert.ok(sigBrighter);
      const sameRes = computeFaceIdentityMatch(sigBaseline, sigBrighter);
      assert.equal(sameRes.matched, true);
      assert.ok(sameRes.similarity >= 0.85, `Expected high same-person similarity, got ${sameRes.similarity}`);

      // Mirror invariance check (x -> 1 - x)
      const lmMirrored = buildSyntheticLandmarks({}, true);
      const ctxMirrored = createSyntheticCtx(w, h, (nx, ny) => personAShader(1 - nx, ny, 1.0));
      const sigMirrored = extractFaceIdentitySignature(lmMirrored, ctxMirrored, w, h);
      assert.ok(sigMirrored);
      const mirrorRes = computeFaceIdentityMatch(sigBaseline, sigMirrored);
      assert.equal(mirrorRes.matched, true);
      assert.ok(mirrorRes.similarity >= 0.85);

      // Different person (altered jaw/cheek geometry + different facial features & shading)
      const lmPersonB = buildSyntheticLandmarks({
        234: { x: 0.24, y: 0.48, z: 0.03 },
        454: { x: 0.76, y: 0.48, z: 0.03 },
        152: { x: 0.5, y: 0.88, z: 0.01 },
        172: { x: 0.3, y: 0.75, z: 0.03 },
        397: { x: 0.7, y: 0.75, z: 0.03 },
        105: { x: 0.4, y: 0.28, z: 0 },
        334: { x: 0.6, y: 0.28, z: 0 },
      });
      const ctxPersonB = createSyntheticCtx(w, h, (nx, ny) => {
        const glasses = Math.abs(ny - 0.39) < 0.025 ? -70 : 0;
        const brightChin = ny > 0.65 ? 45 : 0;
        return [
          135 + glasses + brightChin + Math.cos(nx * 25) * 35,
          150 + glasses + brightChin,
          165 + glasses + brightChin + Math.sin(ny * 20) * 30,
        ];
      });
      const sigPersonB = extractFaceIdentitySignature(lmPersonB, ctxPersonB, w, h);
      assert.ok(sigPersonB);
      const diffRes = computeFaceIdentityMatch(sigBaseline, sigPersonB);
      assert.equal(diffRes.matched, false);
      assert.ok(diffRes.similarity < 0.56, `Expected mismatch similarity < 0.56, got ${diffRes.similarity}`);

      // Forward-facing gate check & sanitization
      assert.equal(isForwardFacingForIdentity(lmBaseline), true);
      const lmTurnedSideways = buildSyntheticLandmarks({ 1: { x: 0.62, y: 0.52, z: -0.02 } });
      assert.equal(isForwardFacingForIdentity(lmTurnedSideways), false);
      assert.ok(sanitizeSignaturePayload(sigBaseline));
      assert.equal(sanitizeSignaturePayload({ geom: [1], patch: [], chroma: [] }), null);
    });
  });
});
