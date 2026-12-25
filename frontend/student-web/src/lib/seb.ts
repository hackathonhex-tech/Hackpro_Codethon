export interface SebProof {
  detected: boolean;
  sebConfigKeyHash?: string;
  sebPageUrl?: string;
  sebVersion?: string;
}

declare global {
  interface Window {
    SafeExamBrowser?: {
      version?: string;
      security?: {
        configKey?: string;
        browserExamKey?: string;
        updateKeys?: (callback: () => void) => void;
      };
    };
  }
}

export function isRunningInSeb(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.SafeExamBrowser) return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /\bSEB\b|SafeExamBrowser/i.test(ua);
}

export function cacheSebProof(proof: SebProof): void {
  if (typeof window === 'undefined') return;
  try {
    if (proof.sebConfigKeyHash) {
      sessionStorage.setItem('hackpro_seb_config_key', proof.sebConfigKeyHash);
    }
    if (proof.sebPageUrl) {
      sessionStorage.setItem('hackpro_seb_page_url', proof.sebPageUrl);
    }
  } catch {}
}

export function getCachedSebHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const headers: Record<string, string> = {};
  const liveKey = window.SafeExamBrowser?.security?.configKey;
  const liveUrl = window.location.href.split('#')[0];
  if (liveKey) {
    headers['X-SafeExamBrowser-ConfigKeyHash'] = liveKey;
    headers['X-SafeExamBrowser-PageUrl'] = liveUrl;
    return headers;
  }
  try {
    const cachedKey = sessionStorage.getItem('hackpro_seb_config_key');
    const cachedUrl = sessionStorage.getItem('hackpro_seb_page_url');
    if (cachedKey) headers['X-SafeExamBrowser-ConfigKeyHash'] = cachedKey;
    if (cachedUrl) headers['X-SafeExamBrowser-PageUrl'] = cachedUrl;
  } catch {}
  return headers;
}

/**
 * Retrieve Safe Exam Browser cryptographic keys via the SEB 3.x JS API (`updateKeys`),
 * with a clean timeout fallback for older SEB builds.
 */
export async function getSebSecurityProof(): Promise<SebProof> {
  if (typeof window === 'undefined') {
    return { detected: false };
  }
  const detected = isRunningInSeb();
  if (!detected) {
    return { detected: false };
  }

  const pageUrl = window.location.href.split('#')[0];
  const sebObj = window.SafeExamBrowser;
  const version = sebObj?.version ? String(sebObj.version) : undefined;

  if (sebObj?.security?.configKey) {
    const proof: SebProof = {
      detected: true,
      sebConfigKeyHash: String(sebObj.security.configKey),
      sebPageUrl: pageUrl,
      sebVersion: version,
    };
    cacheSebProof(proof);
    return proof;
  }

  if (typeof sebObj?.security?.updateKeys === 'function') {
    await new Promise<void>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve();
        }
      }, 1500);
      try {
        sebObj.security!.updateKeys!(() => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve();
          }
        });
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }

  const resolvedKey = window.SafeExamBrowser?.security?.configKey;
  const proof: SebProof = {
    detected: true,
    ...(resolvedKey ? { sebConfigKeyHash: String(resolvedKey) } : {}),
    sebPageUrl: pageUrl,
    sebVersion: version,
  };
  cacheSebProof(proof);
  return proof;
}

export function buildSebLaunchUrls(contestId: string): {
  downloadUrl: string;
  deepLinkUrl: string;
} {
  const apiBase = String(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1').replace(/\/+$/, '');
  const portalOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  const query = portalOrigin ? `?portalUrl=${encodeURIComponent(portalOrigin)}` : '';
  const downloadUrl = `${apiBase}/seb/config/${contestId}${query}`;
  const deepLinkUrl = downloadUrl.startsWith('https://')
    ? downloadUrl.replace(/^https:\/\//i, 'sebs://')
    : downloadUrl.replace(/^http:\/\//i, 'seb://');
  return { downloadUrl, deepLinkUrl };
}
