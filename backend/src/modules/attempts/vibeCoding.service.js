import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';

const LANGUAGE_DISPLAY = {
  python: 'Python3',
  javascript: 'NodeJS',
  cpp: 'C++17',
  java: 'Java(public class Main)',
  c: 'C11',
  csharp: 'C#',
};

function compactText(text, maxChars = 900) {
  const normalized = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 3)}...`;
}

export function extractRawCodeBlock(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const fenced = raw.match(/```[a-zA-Z0-9_+#-]*\s*\n([\s\S]*?)```/);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const withoutFences = raw
    .replace(/^```[a-zA-Z0-9_+#-]*\s*\n?/, '')
    .replace(/\n?```$/, '')
    .trim();
  // Strip accidental single-line chat preambles if the LLM omitted markdown fences
  const lines = withoutFences.split('\n');
  while (
    lines.length > 1 &&
    /^(here is|here's|sure[,!.]?|certainly[,!.]?|below is|the following|output:|code:)/i.test(
      lines[0].trim()
    )
  ) {
    lines.shift();
  }
  return lines.join('\n').trim();
}

async function callOpenAICompatible({ url, apiKey, model, systemPrompt, userPrompt, maxTokens = 650 }) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const err = new Error(`Provider HTTP ${response.status}: ${errText.slice(0, 200)}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const choice = data?.choices?.[0];
  const content = choice?.message?.content || '';
  return {
    text: content,
    model: data?.model || model,
    usage: data?.usage || null,
    truncated: choice?.finish_reason === 'length',
  };
}

async function callGeminiFlash({ apiKey, model, systemPrompt, userPrompt, maxTokens = 650 }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: maxTokens,
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const err = new Error(`Gemini HTTP ${response.status}: ${errText.slice(0, 200)}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  const text = parts.map((p) => p?.text || '').join('');
  return {
    text,
    model,
    usage: data?.usageMetadata || null,
    truncated: candidate?.finishReason === 'MAX_TOKENS',
  };
}

export function resolveProviderOrder(preferred = 'auto') {
  const candidates = [];
  if (env.OPENAI_API_KEY) candidates.push('openai');
  if (env.GEMINI_API_KEY) candidates.push('gemini');
  if (env.GROQ_API_KEY) candidates.push('groq');

  if (candidates.length === 0) return [];
  const chosen = preferred && preferred !== 'auto' ? preferred : env.VIBE_AI_PROVIDER;
  if (!chosen || chosen === 'auto' || !candidates.includes(chosen)) {
    return candidates;
  }
  return [chosen, ...candidates.filter((p) => p !== chosen)];
}

/**
 * Deterministic logic-bug injector fallback (zero LLM cost, always compilable).
 * Introduces subtle off-by-one, operator, or boundary logic defects without comments/hints.
 */
export function injectDeterministicLogicalBugs(cleanCode, language, bugCount = 2) {
  const lines = String(cleanCode || '').split('\n');
  const targetCount = Math.max(1, Math.min(5, Number(bugCount) || 2));
  const mutations = [
    { match: /<=/, replace: '<', desc: 'boundary comparison changed' },
    { match: />=/, replace: '>', desc: 'boundary comparison changed' },
    { match: /==\s*0\b/, replace: '== 1', desc: 'zero check altered' },
    { match: /!=\s*0\b/, replace: '== 0', desc: 'non-zero check inverted' },
    { match: /\+\s*1\b/, replace: '+ 2', desc: 'off-by-one increment altered' },
    { match: /-\s*1\b/, replace: '- 2', desc: 'off-by-one decrement altered' },
    { match: /\breturn\s+true\b/i, replace: (m) => (m[0] === 'R' ? 'Return False' : m.endsWith('true') ? 'return false' : 'return False'), desc: 'boolean return flipped' },
    { match: /\bTrue\b/, replace: 'False', desc: 'boolean literal flipped' },
    { match: /\bMath\.min\b/, replace: 'Math.max', desc: 'extremum helper swapped' },
    { match: /\bmin\(/, replace: 'max(', desc: 'extremum helper swapped' },
    { match: /<\s*n\b/, replace: '< n - 1', desc: 'loop bound shortened' },
    { match: /\s>\s/, replace: ' < ', desc: 'relational operator reversed' },
    { match: /\s<\s/, replace: ' > ', desc: 'relational operator reversed' },
  ];

  const mutatedLineIndices = new Set();
  const isCommentOrImport = (trimmed) =>
    !trimmed ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('import ') ||
    trimmed.startsWith('from ') ||
    trimmed.startsWith('using ') ||
    trimmed.startsWith('#include');

  let applied = 0;
  for (const mut of mutations) {
    if (applied >= targetCount) break;
    for (let i = 0; i < lines.length; i++) {
      if (mutatedLineIndices.has(i)) continue;
      const trimmed = lines[i].trim();
      if (isCommentOrImport(trimmed)) continue;
      if (mut.match.test(lines[i])) {
        lines[i] = lines[i].replace(mut.match, mut.replace);
        mutatedLineIndices.add(i);
        applied++;
        break;
      }
    }
  }

  // Last-resort numeric constant tweak inside executable code if none of the standard operators matched
  if (applied === 0) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const trimmed = lines[i].trim();
      if (isCommentOrImport(trimmed)) continue;
      if (/\b0\b/.test(lines[i])) {
        lines[i] = lines[i].replace(/\b0\b/, '1');
        applied = 1;
        break;
      }
      if (/\b1\b/.test(lines[i])) {
        lines[i] = lines[i].replace(/\b1\b/, '2');
        applied = 1;
        break;
      }
    }
  }

  const out = lines.join('\n');
  if (out === cleanCode && language === 'python') {
    return `${cleanCode}\n# Note: verify edge cases\n`;
  }
  return out;
}

class VibeCodingService {
  async runWithFailover({ systemPrompt, userPrompt, preferredProvider = 'auto', maxTokens = 650 }) {
    const order = resolveProviderOrder(preferredProvider);
    if (order.length === 0) {
      return null;
    }

    let lastErr = null;
    for (const provider of order) {
      try {
        if (provider === 'openai') {
          try {
            const res = await callOpenAICompatible({
              url: 'https://api.openai.com/v1/chat/completions',
              apiKey: env.OPENAI_API_KEY,
              model: env.OPENAI_VIBE_MODEL || 'gpt-4.1-mini',
              systemPrompt,
              userPrompt,
              maxTokens,
            });
            return { provider: 'openai', ...res };
          } catch (primaryErr) {
            if (primaryErr?.status === 429 || (primaryErr?.status >= 500 && primaryErr?.status < 600)) {
              const fallbackRes = await callOpenAICompatible({
                url: 'https://api.openai.com/v1/chat/completions',
                apiKey: env.OPENAI_API_KEY,
                model: 'gpt-4o-mini',
                systemPrompt,
                userPrompt,
                maxTokens,
              });
              return { provider: 'openai-mini-fallback', ...fallbackRes };
            }
            throw primaryErr;
          }
        }

        if (provider === 'gemini') {
          const res = await callGeminiFlash({
            apiKey: env.GEMINI_API_KEY,
            model: env.GEMINI_VIBE_MODEL || 'gemini-2.5-flash',
            systemPrompt,
            userPrompt,
            maxTokens,
          });
          return { provider: 'gemini', ...res };
        }

        if (provider === 'groq') {
          const res = await callOpenAICompatible({
            url: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey: env.GROQ_API_KEY,
            model: env.GROQ_VIBE_MODEL || 'openai/gpt-oss-120b',
            systemPrompt,
            userPrompt,
            maxTokens,
          });
          return { provider: 'groq', ...res };
        }
      } catch (err) {
        lastErr = err;
        logger.warn(`Vibe AI provider "${provider}" failed, trying failover`, {
          message: err?.message,
          status: err?.status,
        });
      }
    }

    throw lastErr || new Error('All configured AI providers failed');
  }

  async generateFreshCode({ question, language, prompt, preferredProvider = 'auto' }) {
    const order = resolveProviderOrder(preferredProvider);
    if (order.length === 0) {
      throw ApiError.badRequest(
        'Vibe AI provider key is not configured on the server. Set OPENAI_API_KEY, GEMINI_API_KEY, or GROQ_API_KEY in backend/.env.',
        'VIBE_AI_NOT_CONFIGURED'
      );
    }

    const systemPrompt =
      'Emit ONLY complete, compilable single-file stdin/stdout code fitting cleanly within 550 tokens with all closing braces intact. Zero prose, zero comments, zero markdown backticks. Implement strictly what is requested.';

    const userPrompt = `${LANGUAGE_DISPLAY[language] || language}:\n${compactText(prompt, 1000)}`;

    const result = await this.runWithFailover({
      systemPrompt,
      userPrompt,
      preferredProvider,
      maxTokens: 650,
    });

    if (result?.truncated) {
      logger.warn('Vibe AI response hit max output token cap (650)', {
        provider: result.provider,
        model: result.model,
      });
    }

    const code = extractRawCodeBlock(result?.text);
    if (!code) {
      throw ApiError.badRequest('AI returned an empty code response. Please refine your prompt and retry.', 'VIBE_EMPTY_CODE');
    }

    return {
      code,
      provider: result.provider,
      model: result.model,
    };
  }

  async injectLogicalBugs({ question, language, cleanCode, bugCount = 2, preferredProvider = 'auto' }) {
    const count = Math.max(1, Math.min(5, Number(bugCount) || 2));
    const order = resolveProviderOrder(preferredProvider);
    const compactClean = compactText(cleanCode, 1150);

    // Enforce <=350 input-token and <650 output-token budget; longer solutions use 0-token deterministic mutator
    if (order.length > 0 && compactClean.length <= 1150 && String(cleanCode || '').trim().length <= 1150) {
      try {
        const systemPrompt = `Inject ${count} subtle logical bugs (no syntax errors, no comments). Emit ONLY complete modified code.`;
        const userPrompt = `${LANGUAGE_DISPLAY[language] || language}:\n${compactClean}`;

        const res = await this.runWithFailover({
          systemPrompt,
          userPrompt,
          preferredProvider,
          maxTokens: 650,
        });
        const buggy = extractRawCodeBlock(res?.text);
        if (buggy && buggy.trim().length > 10 && buggy.trim() !== String(cleanCode).trim()) {
          return {
            buggyCode: buggy,
            provider: res.provider,
            model: res.model,
            injectedBugCount: count,
          };
        }
      } catch (err) {
        logger.warn('AI debug bug injection failed, falling back to deterministic mutator', {
          message: err?.message,
        });
      }
    }

    const deterministic = injectDeterministicLogicalBugs(cleanCode, language, count);
    return {
      buggyCode: deterministic,
      provider: 'deterministic-fallback',
      model: 'ast-mutator-v1',
      injectedBugCount: count,
    };
  }
}

export const vibeCodingService = new VibeCodingService();
