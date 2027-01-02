import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

/**
 * Transcribe candidate audio/video explanation using Groq Whisper (whisper-large-v3-turbo).
 * Uses existing GROQ_API_KEY with zero heavy local CPU/RAM load on Railway.
 */
export async function transcribeWithGroqWhisper({ buffer, mimeType = 'audio/webm', filename = 'viva.webm' }) {
  if (!env.GROQ_API_KEY) {
    logger.warn('GROQ_API_KEY missing; skipping Groq Whisper transcription.');
    return '';
  }
  if (!buffer || buffer.length === 0) return '';

  const formData = new FormData();
  const blob = new Blob([buffer], { type: mimeType || 'audio/webm' });
  formData.append('file', blob, filename);
  formData.append('model', 'whisper-large-v3-turbo');
  formData.append('language', 'en');
  formData.append('response_format', 'json');

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GROQ_API_KEY}`,
    },
    body: formData,
    signal: AbortSignal.timeout(25000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Groq Whisper HTTP ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = await response.json();
  return String(data?.text || '').trim();
}

function normalizeForMatch(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s+#.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Flexible deterministic keyword matcher (0 tokens).
 * Supports single terms ("binary search") and pipe-separated aliases ("hash map | hashmap | dictionary").
 */
export function matchKeywordsFlexible(transcript, rawKeywords = []) {
  const cleanTranscript = ` ${normalizeForMatch(transcript)} `;
  const keywords = (Array.isArray(rawKeywords) ? rawKeywords : [])
    .map((k) => String(k || '').trim())
    .filter(Boolean);

  if (keywords.length === 0) {
    return { matchedKeywords: [], missingKeywords: [], keywordRatio: 1 };
  }

  const matchedKeywords = [];
  const missingKeywords = [];

  for (const entry of keywords) {
    const aliases = entry
      .split('|')
      .map((a) => normalizeForMatch(a))
      .filter(Boolean);
    const hit = aliases.some((alias) => {
      if (cleanTranscript.includes(` ${alias} `) || cleanTranscript.includes(alias)) {
        return true;
      }
      // Flexible multi-word match: all words of the phrase appear in the transcript
      const words = alias.split(' ').filter((w) => w.length >= 2);
      if (words.length > 1 && words.every((w) => cleanTranscript.includes(w))) {
        return true;
      }
      return false;
    });
    if (hit) matchedKeywords.push(entry);
    else missingKeywords.push(entry);
  }

  return {
    matchedKeywords,
    missingKeywords,
    keywordRatio: keywords.length > 0 ? matchedKeywords.length / keywords.length : 1,
  };
}

/**
 * Zero-token question summary extractor (hard-capped at 120 chars ≈ 30 input tokens).
 */
export function extractQuestionSummary(question, vivaConfig = {}) {
  const title = String(question?.title || '').trim();
  const rawStatement = String(question?.statement || vivaConfig?.prompt || '')
    .replace(/[#*`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const combined = title ? `${title}: ${rawStatement}` : rawStatement;
  return combined.slice(0, 120).trim();
}

/**
 * Zero-token regex code structure extractor (hard-capped at 200 chars ≈ 50 input tokens).
 * Extracts loops, conditionals, data structures, key operations, and defined functions
 * without sending raw source code to the LLM.
 */
export function extractCodeSignature(code = '') {
  const src = String(code || '').replace(/\/\/.*$|#.*$/gm, '');
  if (!src.trim()) return '';

  const parts = [];
  const loops = [];
  if (/\bfor\b/.test(src)) loops.push('for');
  if (/\bwhile\b/.test(src)) loops.push('while');
  if (/\b(map|forEach|filter|reduce)\s*\(/.test(src)) loops.push('iter');
  if (loops.length) parts.push(`loops:${loops.join(',')}`);

  if (/\b(if|elif|else\s+if|switch)\b/.test(src)) parts.push('cond:if/branch');

  const ds = [];
  if (/\b(dict|HashMap|Map|unordered_map)\b|\{\s*["']/.test(src)) ds.push('map/dict');
  if (/\b(set|HashSet|Set|unordered_set)\b/.test(src)) ds.push('set');
  if (/\b(deque|queue|Queue|LinkedList)\b/.test(src)) ds.push('queue');
  if (/\b(heapq|PriorityQueue)\b/.test(src)) ds.push('heap');
  if (/\b(list|ArrayList|vector|\[.*\])\b/.test(src)) ds.push('array/list');
  if (ds.length) parts.push(`ds:${ds.join(',')}`);

  const ops = [];
  if (/\b(sort|sorted)\b/.test(src)) ops.push('sort');
  if (/\b(split|strip|join|replace)\b/.test(src)) ops.push('str-parse');
  if (/\b(binary|mid\s*=|left\s*<=\s*right|lo\s*<=\s*hi)\b/i.test(src)) ops.push('binary-search');
  if (/\b(dp|memo|cache)\b/i.test(src)) ops.push('dp/memo');
  if (/\b(int|float|parseInt|Number)\s*\(/.test(src)) ops.push('num-cast');
  if (/\b(print|console\.log|cout|System\.out)\b/.test(src)) ops.push('output');
  if (ops.length) parts.push(`ops:${ops.join(',')}`);

  const fnMatch = src.match(/(?:def|function)\s+([A-Za-z_][A-Za-z0-9_]*)/g);
  if (fnMatch && fnMatch.length > 0) {
    const names = fnMatch
      .slice(0, 3)
      .map((m) => m.replace(/^(def|function)\s+/, ''))
      .filter((n) => n !== 'main');
    if (names.length) {
      parts.push(`fn:${names.join(',')}`);
      if (names.some((n) => (src.match(new RegExp(`\\b${n}\\s*\\(`, 'g')) || []).length >= 2)) {
        parts.push('recursion');
      }
    }
  }

  return parts.join(' | ').slice(0, 200);
}

/**
 * Hard-capped (<400 input tokens) prompt builder across Question + Code Signature + Criteria + Transcript.
 */
export function buildCompactVivaPrompt({
  questionSummary = '',
  codeSignature = '',
  missingKeywords = [],
  transcript = '',
}) {
  const sysPrompt = 'Return ONLY JSON: {"score":0-1,"note":"<=10 words"}';
  const qPart = String(questionSummary || '').trim().slice(0, 120);
  const cPart = String(codeSignature || '').trim().slice(0, 200);
  const kPart = (Array.isArray(missingKeywords) ? missingKeywords : []).join(', ').slice(0, 160);
  const aPart = String(transcript || '').trim().slice(0, 720);

  const lines = [];
  if (qPart) lines.push(`Q:${qPart}`);
  if (cPart) lines.push(`C:${cPart}`);
  if (kPart) lines.push(`K:${kPart}`);
  lines.push(`A:${aPart}`);
  const userPrompt = lines.join('\n');

  const estimatedInputTokens = Math.ceil((sysPrompt.length + userPrompt.length) / 4);
  return { sysPrompt, userPrompt, estimatedInputTokens };
}

/**
 * Ultra-low-token semantic check (<400 input tokens) with automatic Groq -> OpenAI failover.
 * Returns { score: 0..1, note, provider, estimatedInputTokens } or null if all providers fail/timeout.
 */
async function callTinySemanticCheck({ transcript, questionSummary, codeSignature, missingKeywords }) {
  const compactTranscript = String(transcript || '').trim().slice(0, 720);
  if (!compactTranscript) return null;

  const { sysPrompt, userPrompt, estimatedInputTokens } = buildCompactVivaPrompt({
    questionSummary,
    codeSignature,
    missingKeywords,
    transcript: compactTranscript,
  });

  const providers = [
    env.GROQ_API_KEY && {
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: env.GROQ_API_KEY,
      model: env.GROQ_VIBE_MODEL || 'openai/gpt-oss-120b',
    },
    env.OPENAI_API_KEY && {
      name: 'openai',
      url: 'https://api.openai.com/openai/v1/chat/completions',
      key: env.OPENAI_API_KEY,
      model: env.OPENAI_VIBE_MODEL || 'gpt-4.1-mini',
    },
  ].filter(Boolean);

  for (const p of providers) {
    try {
      const res = await fetch(p.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${p.key}`,
        },
        body: JSON.stringify({
          model: p.model,
          temperature: 0,
          max_tokens: 60,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const raw = String(data?.choices?.[0]?.message?.content || '').trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) continue;
      const parsed = JSON.parse(jsonMatch[0]);
      const score = Math.min(1, Math.max(0, Number(parsed.score) || 0));
      return {
        score,
        note: String(parsed.note || '').slice(0, 120),
        provider: p.name,
        estimatedInputTokens,
      };
    } catch (err) {
      logger.warn(`Viva semantic provider ${p.name} failed, trying failover`, { message: err?.message });
    }
  }

  return null;
}

export async function evaluateVivaAnswer({
  transcript,
  questionMarks = 50,
  vivaConfig = {},
  question = null,
  generatedCode = '',
}) {
  const keywords = Array.isArray(vivaConfig?.keywords) ? vivaConfig.keywords : [];
  const vivaWeightPercent =
    vivaConfig?.vivaWeightPercent !== undefined ? Math.min(100, Math.max(0, Number(vivaConfig.vivaWeightPercent))) : 30;
  const maxVivaMarks = Number(((questionMarks * vivaWeightPercent) / 100).toFixed(2));

  // 0-token local pre-processing: question summary, code structure signature, keyword match
  const questionSummary = extractQuestionSummary(question, vivaConfig);
  const codeSignature = extractCodeSignature(generatedCode);
  const { matchedKeywords, missingKeywords, keywordRatio } = matchKeywordsFlexible(transcript, keywords);

  let aiSemanticScore = null;
  let reviewerNote = '';
  let evaluationMode = 'keyword_only';
  let estimatedInputTokens = 0;
  let vivaRatio = keywordRatio;

  const hasSpeech = String(transcript || '').trim().length >= 12;
  const shouldCallAi =
    vivaConfig?.useSemanticAi !== false &&
    hasSpeech &&
    (missingKeywords.length > 0 || Boolean(codeSignature));

  if (shouldCallAi) {
    const aiRes = await callTinySemanticCheck({
      transcript,
      questionSummary,
      codeSignature,
      missingKeywords,
    });
    if (aiRes) {
      aiSemanticScore = aiRes.score;
      reviewerNote = aiRes.note;
      estimatedInputTokens = aiRes.estimatedInputTokens;
      evaluationMode = `blended_${aiRes.provider}`;
      // Balanced 50/50 blend: 50% deterministic keyword match + 50% Question+Code+Transcript AI check
      vivaRatio = Math.min(1, Math.max(0, keywordRatio * 0.5 + aiRes.score * 0.5));
    }
  } else if (missingKeywords.length === 0 && keywords.length > 0) {
    reviewerNote = 'All expected concepts mentioned naturally.';
  }

  const vivaMarksEarned = Number((vivaRatio * maxVivaMarks).toFixed(2));

  return {
    transcript: String(transcript || '').trim(),
    questionSummary,
    codeSignature,
    estimatedInputTokens,
    matchedKeywords,
    missingKeywords,
    keywordRatio: Number(keywordRatio.toFixed(3)),
    aiSemanticScore,
    vivaRatio: Number(vivaRatio.toFixed(3)),
    vivaMarksEarned,
    maxVivaMarks,
    vivaWeightPercent,
    reviewerNote,
    evaluationMode,
    evaluatedAt: new Date().toISOString(),
  };
}
