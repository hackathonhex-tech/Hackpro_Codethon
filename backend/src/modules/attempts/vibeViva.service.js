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
 * Ultra-low-token semantic check (~180 input / ~80 output tokens total) with automatic provider failover.
 * Returns { score: 0..1, note: string } or null if all providers fail/timeout.
 */
async function callTinySemanticCheck({ transcript, prompt, missingKeywords }) {
  const compactTranscript = String(transcript || '').trim().slice(0, 700);
  if (!compactTranscript || missingKeywords.length === 0) return null;

  const sysPrompt = 'Return ONLY JSON: {"score":0.0-1.0,"note":"<=15 words"}';
  const userPrompt = `Q:${String(prompt || 'Explain solution').slice(0, 120)}\nConcepts:${missingKeywords.join(', ')}\nAnswer:${compactTranscript}\nScore if explained conceptually even without exact words.`;

  const providers = [
    env.GROQ_API_KEY && {
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: env.GROQ_API_KEY,
      model: env.GROQ_VIBE_MODEL || 'openai/gpt-oss-120b',
    },
    env.OPENAI_API_KEY && {
      name: 'openai',
      url: 'https://api.openai.com/v1/chat/completions',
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
          max_tokens: 90,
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
      return { score, note: String(parsed.note || '').slice(0, 140), provider: p.name };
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
}) {
  const keywords = Array.isArray(vivaConfig?.keywords) ? vivaConfig.keywords : [];
  const vivaWeightPercent =
    vivaConfig?.vivaWeightPercent !== undefined ? Math.min(100, Math.max(0, Number(vivaConfig.vivaWeightPercent))) : 30;
  const maxVivaMarks = Number(((questionMarks * vivaWeightPercent) / 100).toFixed(2));

  const { matchedKeywords, missingKeywords, keywordRatio } = matchKeywordsFlexible(transcript, keywords);

  let aiSemanticScore = null;
  let reviewerNote = '';
  let evaluationMode = 'keyword_only';
  let vivaRatio = keywordRatio;

  // Token-saving optimization: only call AI semantic check if keywords were missed and transcript has real speech
  if (
    vivaConfig?.useSemanticAi !== false &&
    missingKeywords.length > 0 &&
    String(transcript || '').trim().length >= 12
  ) {
    const aiRes = await callTinySemanticCheck({
      transcript,
      prompt: vivaConfig?.prompt || '',
      missingKeywords,
    });
    if (aiRes) {
      aiSemanticScore = aiRes.score;
      reviewerNote = aiRes.note;
      evaluationMode = `blended_${aiRes.provider}`;
      // Blended: 60% deterministic keyword match + 40% semantic AI check
      vivaRatio = Math.min(1, Math.max(0, keywordRatio * 0.6 + aiRes.score * 0.4));
    }
  } else if (missingKeywords.length === 0 && keywords.length > 0) {
    reviewerNote = 'All expected concepts mentioned naturally.';
  }

  const vivaMarksEarned = Number((vivaRatio * maxVivaMarks).toFixed(2));

  return {
    transcript: String(transcript || '').trim(),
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
