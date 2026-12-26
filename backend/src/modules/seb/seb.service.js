import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { ALL_PERMISSIONS, SYSTEM_ROLES } from '@codeathon/shared';
import { signAccessToken, signRefreshToken } from '../../utils/jwt.js';
import { refreshTokenRepository } from '../auth/refreshToken.repository.js';
import { userRepository } from '../users/users.repository.js';
import { roleRepository } from '../roles/roles.repository.js';
import { sebLaunchTokenRepository } from './sebLaunchToken.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { assignmentsService } from '../assignments/assignments.service.js';

const PRODUCTION_PORTAL_BASE = 'https://contest.hackpro.in';

export function resolveSebPortalBase(configuredUrl = env.STUDENT_PORTAL_URL) {
  const raw = String(configuredUrl || '').trim().replace(/\/+$/, '');
  if (!raw || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(raw)) {
    return PRODUCTION_PORTAL_BASE;
  }
  return raw;
}

export function resolveSebApiBase(reqLike = null) {
  if (reqLike && typeof reqLike.get === 'function') {
    const host = reqLike.get('x-forwarded-host') || reqLike.get('host');
    const proto = (reqLike.get('x-forwarded-proto') || reqLike.protocol || 'https').split(',')[0].trim();
    if (host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
      return `${proto}://${host}`;
    }
  }
  return `http://localhost:${env.PORT || 5000}`;
}

function normalizeUrlOriginPattern(rawUrl) {
  if (!rawUrl) return null;
  try {
    const u = new URL(String(rawUrl).trim());
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return null;
  }
}

/**
 * Recursively sort dictionary keys alphabetically as required by the official SEB-JSON Config Key spec.
 */
function sortSebValue(val) {
  if (Array.isArray(val)) {
    return val.map((item) => sortSebValue(item));
  }
  if (val && typeof val === 'object') {
    const sorted = {};
    for (const key of Object.keys(val).sort()) {
      if (key === 'originatorVersion' || val[key] === undefined) continue;
      sorted[key] = sortSebValue(val[key]);
    }
    return sorted;
  }
  return val;
}

/**
 * Compute official SEB-JSON SHA-256 Config Key from a configuration dictionary.
 */
export function computeSebConfigKey(dict) {
  const sorted = sortSebValue(dict);
  const compactJson = JSON.stringify(sorted);
  return crypto.createHash('sha256').update(compactJson, 'utf8').digest('hex').toLowerCase();
}

/**
 * Compute expected X-SafeExamBrowser-ConfigKeyHash = SHA256(url + configKey).
 */
export function computeSebRequestHash(pageUrl, configKey) {
  return crypto
    .createHash('sha256')
    .update(`${String(pageUrl || '')}${String(configKey || '')}`, 'utf8')
    .digest('hex')
    .toLowerCase();
}

export function buildSebPlistDict({
  contest,
  portalBaseUrl,
  apiBaseUrl,
  r2Endpoint = env.R2_ENDPOINT,
  launchToken = '',
}) {
  const contestId = String(contest?.id || contest?._id || '');
  const sebCfg = contest?.sebConfig || {};
  const resolvedPortal = resolveSebPortalBase(portalBaseUrl);
  const query = launchToken ? `?sebToken=${encodeURIComponent(launchToken)}` : '';
  const startUrl = contestId ? `${resolvedPortal}/contest/${contestId}${query}` : `${resolvedPortal}/login`;
  const quitUrl = `${resolvedPortal}/seb-exit`;

  const urlFilterRules = [];
  const addRule = (expression) => {
    if (!expression) return;
    urlFilterRules.push({
      action: 1,
      active: true,
      expression,
      regex: false,
    });
  };

  addRule(normalizeUrlOriginPattern(resolvedPortal) || `${resolvedPortal}/*`);
  addRule(normalizeUrlOriginPattern(apiBaseUrl));
  addRule(normalizeUrlOriginPattern(r2Endpoint));
  // Required for AI face/object detection WASM & model loading
  addRule('https://cdn.jsdelivr.net/*');
  addRule('https://storage.googleapis.com/*');

  if (Array.isArray(sebCfg.allowedUrls)) {
    for (const extra of sebCfg.allowedUrls) {
      const trimmed = String(extra || '').trim();
      if (trimmed) addRule(trimmed);
    }
  }

  const dict = {
    allowBrowsingBackForward: false,
    allowDeveloperConsole: false,
    allowDisplayMirroring: false,
    allowQuit: true,
    allowScreenCapture: false,
    allowScreenSharing: false,
    allowSwitchToApplications: false,
    allowVirtualMachine: false,
    browserMediaCaptureCamera: true,
    browserMediaCaptureMicrophone: true,
    createNewDesktop: true,
    enableAppSwitcherCheck: true,
    enablePrivateClipboard: true,
    enableURLContentFilter: false,
    enableURLFilter: true,
    examSessionClearCookiesOnEnd: true,
    examSessionClearCookiesOnStart: true,
    killExplorerShell: false,
    quitURL: quitUrl,
    quitURLConfirm: false,
    sendBrowserExamKey: true,
    showReloadButton: true,
    showTaskBar: true,
    startURL: startUrl,
    URLFilterRules: urlFilterRules,
  };

  if (sebCfg.quitPassword && String(sebCfg.quitPassword).trim()) {
    dict.hashedQuitPassword = crypto
      .createHash('sha256')
      .update(String(sebCfg.quitPassword).trim(), 'utf8')
      .digest('hex')
      .toLowerCase();
  }

  return dict;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function serializePlistValue(val, indent = '  ') {
  if (typeof val === 'boolean') {
    return `${indent}${val ? '<true/>' : '<false/>'}`;
  }
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? `${indent}<integer>${val}</integer>`
      : `${indent}<real>${val}</real>`;
  }
  if (typeof val === 'string') {
    return `${indent}<string>${escapeXml(val)}</string>`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return `${indent}<array/>`;
    const items = val.map((item) => serializePlistValue(item, `${indent}  `)).join('\n');
    return `${indent}<array>\n${items}\n${indent}</array>`;
  }
  if (val && typeof val === 'object') {
    const entries = Object.keys(val)
      .sort()
      .filter((k) => val[k] !== undefined)
      .map((k) => `${indent}  <key>${escapeXml(k)}</key>\n${serializePlistValue(val[k], `${indent}  `)}`)
      .join('\n');
    return entries ? `${indent}<dict>\n${entries}\n${indent}</dict>` : `${indent}<dict/>`;
  }
  return `${indent}<string/>`;
}

export function serializeSebPlistXml(dict) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    serializePlistValue(dict, ''),
    '</plist>',
    '',
  ].join('\n');
}

export function sanitizeSebConfigForStudent(contest) {
  const seb = contest?.sebConfig || {};
  return {
    enabled: Boolean(seb.enabled),
    strictKeyValidation: seb.strictKeyValidation !== false,
    allowQuitAfterSubmit: seb.allowQuitAfterSubmit !== false,
  };
}

function buildCandidatePageUrls(contestId, incomingPageUrl, portalBaseUrl) {
  const candidates = new Set();
  const addVariants = (u) => {
    const clean = String(u || '').trim();
    if (!clean) return;
    candidates.add(clean);
    candidates.add(clean.replace(/\/+$/, ''));
    if (!clean.endsWith('/')) candidates.add(`${clean}/`);
    try {
      const parsed = new URL(clean);
      candidates.add(`${parsed.origin}${parsed.pathname}`);
      candidates.add(`${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`);
    } catch {}
  };

  addVariants(incomingPageUrl);
  const base = resolveSebPortalBase(portalBaseUrl);
  addVariants(`${base}/contest/${contestId}`);
  addVariants(`${base}/contest/${contestId}/attempt`);
  addVariants(`${base}/login`);
  return Array.from(candidates);
}

/**
 * Validate whether an incoming attempt request satisfies Safe Exam Browser requirements.
 */
export function verifySebRequest({
  contest,
  headers = {},
  body = {},
  portalBaseUrl = env.STUDENT_PORTAL_URL,
  apiBaseUrl = `http://localhost:${env.PORT || 5000}`,
  extraConfigKeys = [],
  hasVerifiedHandoff = false,
}) {
  const sebCfg = contest?.sebConfig || {};
  if (!sebCfg.enabled) {
    return { required: false, verified: true, mode: 'disabled' };
  }

  const contestId = String(contest?.id || contest?._id || '');
  const userAgent = String(headers['user-agent'] || body.userAgent || '');
  const isSebUa = /\bSEB\b|SafeExamBrowser/i.test(userAgent);
  const hasJsBridgeProof = Boolean(body.sebDetected);
  const hasExplicitCustomKey = Boolean(sebCfg.customConfigKey && String(sebCfg.customConfigKey).trim());

  const dict = buildSebPlistDict({ contest, portalBaseUrl, apiBaseUrl });
  const defaultConfigKey =
    (hasExplicitCustomKey && String(sebCfg.customConfigKey).trim().toLowerCase()) ||
    computeSebConfigKey(dict);

  const candidateKeys = Array.from(
    new Set(
      [defaultConfigKey, ...(extraConfigKeys || [])]
        .map((k) => String(k || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );

  const incomingRawConfigKey = String(body.sebConfigKey || '').trim().toLowerCase();
  const incomingRequestHash = String(
    headers['x-safeexambrowser-configkeyhash'] || body.sebConfigKeyHash || ''
  )
    .trim()
    .toLowerCase();
  const incomingPageUrl = String(
    body.sebPageUrl || headers['x-safeexambrowser-pageurl'] || headers.referer || ''
  ).trim();

  if (incomingRawConfigKey && candidateKeys.includes(incomingRawConfigKey)) {
    return { required: true, verified: true, mode: 'config_key_direct' };
  }

  if (incomingRequestHash) {
    if (candidateKeys.includes(incomingRequestHash)) {
      return { required: true, verified: true, mode: 'config_key_hash_direct' };
    }
    const candidateUrls = buildCandidatePageUrls(contestId, incomingPageUrl, portalBaseUrl);
    for (const key of candidateKeys) {
      for (const candidateUrl of candidateUrls) {
        if (computeSebRequestHash(candidateUrl, key) === incomingRequestHash) {
          return { required: true, verified: true, mode: 'request_hash_match' };
        }
      }
    }
  }

  // Real SEB Windows/macOS versions serialize default plist keys slightly differently from generic
  // JSON calculators. When launched via HACKPRO's signed SEB handoff token inside genuine SEB
  // (and no external customConfigKey override was set), trust the SEB-exchanged handoff session.
  if (!hasExplicitCustomKey && hasVerifiedHandoff && (isSebUa || hasJsBridgeProof)) {
    return { required: true, verified: true, mode: 'seb_handoff_verified' };
  }

  // Fallback when strict cryptographic validation is turned off or JS bridge/UA confirmed inside SEB
  if (sebCfg.strictKeyValidation === false && (isSebUa || hasJsBridgeProof)) {
    return { required: true, verified: true, mode: 'ua_only' };
  }

  if (isSebUa && (incomingRequestHash || incomingRawConfigKey)) {
    throw ApiError.forbidden(
      'Safe Exam Browser configuration mismatch. Please relaunch the exam using the official .seb file from HACKPRO.',
      'SEB_CONFIG_MISMATCH'
    );
  }

  throw ApiError.forbidden(
    'This assessment requires Safe Exam Browser (SEB). Download and open the exam using Safe Exam Browser.',
    'SEB_REQUIRED'
  );
}

/**
 * Create a short-lived authenticated handoff token embedded in the `.seb` startURL so launching
 * SEB from Chrome/Edge opens directly into the assessment page without asking for login again.
 */
export async function issueSebLaunchSession({ contest, user, portalBaseUrl, apiBaseUrl }) {
  const contestId = String(contest?.id || contest?._id || '');
  const token = crypto.randomBytes(24).toString('hex');
  const dict = buildSebPlistDict({
    contest,
    portalBaseUrl,
    apiBaseUrl,
    launchToken: token,
  });
  const configKey = computeSebConfigKey(dict);
  const now = Date.now();

  await sebLaunchTokenRepository.create({
    token,
    contestId,
    userId: String(user.userId),
    batchCode: user.batchCode || contest.batchCode || null,
    configKey,
    portalBaseUrl: resolveSebPortalBase(portalBaseUrl),
    apiBaseUrl,
    expiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
    createdAt: new Date(now).toISOString(),
  });

  return { launchToken: token, configKey };
}

/**
 * Exchange a valid `.seb` launch token inside SEB for standard user auth tokens.
 */
export async function exchangeSebLaunchToken({
  sebToken,
  contestId,
  headers = {},
  sebDetected = false,
  sebConfigKeyHash = '',
  sebPageUrl = '',
}) {
  const cleanToken = String(sebToken || '').trim();
  if (!cleanToken) {
    throw ApiError.unauthorized('SEB launch token is required.', 'SEB_TOKEN_REQUIRED');
  }

  const record = await sebLaunchTokenRepository.findByToken(cleanToken);
  if (!record) {
    throw ApiError.unauthorized('SEB launch session expired or invalid. Please relaunch SEB from the portal.', 'SEB_TOKEN_INVALID');
  }

  if (contestId && String(record.contestId) !== String(contestId)) {
    throw ApiError.forbidden('SEB launch token does not match this assessment.', 'SEB_TOKEN_CONTEST_MISMATCH');
  }

  if (record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now()) {
    throw ApiError.unauthorized('SEB launch session expired. Please click Open in Safe Exam Browser again.', 'SEB_TOKEN_EXPIRED');
  }

  const ua = String(headers['user-agent'] || '');
  const isSebClient = Boolean(sebDetected) || /\bSEB\b|SafeExamBrowser/i.test(ua);
  const recordId = record.id || record._id;
  if (recordId) {
    await sebLaunchTokenRepository.update(recordId, {
      exchangedAt: new Date().toISOString(),
      exchangedInSeb: isSebClient,
      ...(sebConfigKeyHash ? { observedConfigKeyHash: String(sebConfigKeyHash).trim().toLowerCase() } : {}),
      ...(sebPageUrl ? { observedPageUrl: String(sebPageUrl).trim() } : {}),
    });
  }

  const user = await userRepository.findById(record.userId);
  if (!user || user.isActive === false) {
    throw ApiError.unauthorized('Candidate account is inactive or not found.');
  }

  const targetContestId = String(contestId || record.contestId || '');
  const targetContest = targetContestId ? await contestRepository.findById(targetContestId) : null;
  const isStaffAccount = user.role === SYSTEM_ROLES.SUPER_ADMIN || user.role === 'admin';
  if (targetContest?.mode === 'assessment_drive' && !isStaffAccount) {
    const enrolled = await assignmentsService.isUserEnrolled(targetContestId, {
      userId: user.id,
      email: user.email,
    });
    if (!enrolled) {
      if (recordId) {
        await sebLaunchTokenRepository.delete(recordId).catch(() => {});
      }
      throw ApiError.forbidden(
        'You are not enrolled in this assessment or your access has been removed.',
        'NOT_ENROLLED'
      );
    }
  }

  let permissions = [];
  let roleName = user.role || 'student';
  if (user.roleId) {
    const role = await roleRepository.findById(user.roleId);
    if (role) {
      permissions = role.permissions || [];
      roleName = role.name;
    }
  }

  const isSuper = user.role === SYSTEM_ROLES.SUPER_ADMIN;
  const tokenPayload = {
    userId: user.id,
    name: user.name,
    email: user.email,
    rollNumber: user.rollNumber,
    role: isSuper ? SYSTEM_ROLES.SUPER_ADMIN : user.role,
    roleId: isSuper ? SYSTEM_ROLES.SUPER_ADMIN : (user.roleId || user.role),
    roleName: isSuper ? 'Super Admin' : roleName,
    isSuperAdmin: isSuper,
    permissions: isSuper ? ALL_PERMISSIONS : permissions,
    contestScope: user.contestScope || [],
    batchCode: record.batchCode || user.batchCode || null,
  };

  const accessToken = signAccessToken(tokenPayload);
  const refreshToken = signRefreshToken({ userId: user.id, tokenId: uuidv4() });
  await refreshTokenRepository.create({
    userId: user.id,
    token: refreshToken,
    isRevoked: false,
  });

  return {
    user: tokenPayload,
    accessToken,
    refreshToken,
  };
}

const SEB_INSTALLER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let sebInstallerCache = null;

const FALLBACK_SEB_INSTALLERS = {
  windows: {
    platform: 'windows',
    version: '3.10.3',
    filename: 'SEB_3.10.3.960_SetupBundle.exe',
    url: 'https://github.com/SafeExamBrowser/seb-win-refactoring/releases/latest',
    sizeBytes: null,
    directFile: false,
  },
  macos: {
    platform: 'macos',
    version: '3.x',
    filename: 'SafeExamBrowser.dmg',
    url: 'https://github.com/SafeExamBrowser/seb-mac/releases/latest',
    sizeBytes: null,
    directFile: false,
  },
};

export function clearSebInstallerCache() {
  sebInstallerCache = null;
}

async function fetchLatestGithubAsset({ repo, matchAsset, fallback, fetchFn }) {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 4500) : null;
    try {
      const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'HACKPRO-Assessment-Portal',
        },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res?.ok) return { ...fallback };
      const release = await res.json();
      const assets = Array.isArray(release?.assets) ? release.assets : [];
      const picked = matchAsset(assets);
      if (!picked?.browser_download_url) return { ...fallback };
      const cleanVersion = String(release?.tag_name || fallback.version || '')
        .replace(/^v/i, '')
        .trim();
      return {
        platform: fallback.platform,
        version: cleanVersion || fallback.version,
        filename: String(picked.name || fallback.filename),
        url: String(picked.browser_download_url),
        sizeBytes: Number.isFinite(Number(picked.size)) ? Number(picked.size) : null,
        directFile: true,
      };
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  } catch {
    return { ...fallback };
  }
}

/**
 * Resolve the latest official Safe Exam Browser Windows (.exe) and macOS (.dmg)
 * installers from official SEB GitHub releases with in-memory caching.
 */
export async function resolveOfficialSebInstallers({
  fetchFn = globalThis.fetch,
  forceRefresh = false,
} = {}) {
  const now = Date.now();
  if (!forceRefresh && sebInstallerCache && sebInstallerCache.expiresAt > now) {
    return sebInstallerCache.data;
  }

  if (typeof fetchFn !== 'function') {
    return {
      windows: { ...FALLBACK_SEB_INSTALLERS.windows },
      macos: { ...FALLBACK_SEB_INSTALLERS.macos },
      cachedAt: new Date(now).toISOString(),
    };
  }

  const [windows, macos] = await Promise.all([
    fetchLatestGithubAsset({
      repo: 'SafeExamBrowser/seb-win-refactoring',
      fallback: FALLBACK_SEB_INSTALLERS.windows,
      fetchFn,
      matchAsset: (assets) =>
        assets.find((a) => /setupbundle.*\.exe$/i.test(String(a?.name || ''))) ||
        assets.find((a) => /\.exe$/i.test(String(a?.name || ''))),
    }),
    fetchLatestGithubAsset({
      repo: 'SafeExamBrowser/seb-mac',
      fallback: FALLBACK_SEB_INSTALLERS.macos,
      fetchFn,
      matchAsset: (assets) => assets.find((a) => /\.dmg$/i.test(String(a?.name || ''))),
    }),
  ]);

  const data = {
    windows,
    macos,
    cachedAt: new Date(now).toISOString(),
  };

  if (windows.directFile || macos.directFile) {
    sebInstallerCache = {
      data,
      expiresAt: now + SEB_INSTALLER_CACHE_TTL_MS,
    };
  }

  return data;
}
