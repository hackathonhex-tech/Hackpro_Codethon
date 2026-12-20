export interface ExtensionDetectionResult {
  detected: boolean;
  reasons: string[];
}

const EXTENSION_PROTOCOLS = [
  'chrome-extension://',
  'extension://',
  'moz-extension://',
  'safari-web-extension://',
];

const KNOWN_EXTENSION_SELECTORS: Array<{ selector: string; label: string }> = [
  { selector: 'grammarly-desktop-integration, grammarly-extension, [data-grammarly-shadow-root]', label: 'Grammarly Extension' },
  { selector: '#sider-root, #sider-ai, .sider-root', label: 'Sider AI Extension' },
  { selector: '#monica-content-root, [id^="monica-"]', label: 'Monica AI Extension' },
  { selector: '#chatgpt-sidebar, [id*="chatgpt-extension"]', label: 'ChatGPT Browser Extension' },
  { selector: '#merlin-root, #harpa-root, #maxai-root, #liner-root, #glasp-root', label: 'AI Assistant Extension' },
  { selector: '#quillbot-extension, [data-quillbot-root], #wordtune-root', label: 'AI Writing Extension' },
  { selector: '#absolute-enable-right-click, [data-allow-copy]', label: 'Copy/Right-Click Unlocker Extension' },
  { selector: '[data-lastpass-root], com-1password-button, [data-bitwarden-watching]', label: 'Autofill / Password Extension' },
  { selector: '[data-extension-id]', label: 'Injected Browser Extension Widget' },
];

const ALLOWED_CUSTOM_TAGS = new Set(['NEXT-ROUTE-ANNOUNCER', 'VERCEL-LIVE-FEEDBACK']);

function startsWithExtensionProtocol(val: string | null | undefined): boolean {
  if (!val) return false;
  const lower = String(val).trim().toLowerCase();
  return EXTENSION_PROTOCOLS.some((p) => lower.startsWith(p));
}

function isNativeFn(fn: unknown): boolean {
  if (typeof fn !== 'function') return true;
  try {
    return Function.prototype.toString.call(fn).includes('[native code]');
  } catch {
    return true;
  }
}

export function detectBrowserExtensions(): ExtensionDetectionResult {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { detected: false, reasons: [] };
  }

  const reasons = new Set<string>();

  // 1. Check DOM elements loading chrome-extension:// or extension:// resources
  try {
    const nodes = document.querySelectorAll('script[src], link[href], iframe[src], img[src]');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const url = el.getAttribute('src') || el.getAttribute('href');
      if (startsWithExtensionProtocol(url)) {
        reasons.add('Extension script/resource injected into page');
        break;
      }
    }
  } catch {}

  // 2. Check Performance resource entries for web-accessible extension URLs
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    for (const entry of entries) {
      if (startsWithExtensionProtocol(entry.name)) {
        reasons.add('Active browser extension resource detected');
        break;
      }
    }
  } catch {}

  // 3. Check known AI / Copy-Paste / Writing extension containers
  for (const item of KNOWN_EXTENSION_SELECTORS) {
    try {
      if (document.querySelector(item.selector)) {
        reasons.add(item.label);
      }
    } catch {}
  }

  // 4. Check unexpected top-level custom elements or Shadow DOM hosts injected by extensions
  try {
    const roots = [document.documentElement, document.body].filter(Boolean) as HTMLElement[];
    for (const root of roots) {
      const children = root.children;
      for (let i = 0; i < children.length; i++) {
        const child = children[i] as HTMLElement;
        const tag = (child.tagName || '').toUpperCase();
        if (ALLOWED_CUSTOM_TAGS.has(tag)) continue;
        if (tag.includes('-') || Boolean((child as any).shadowRoot)) {
          reasons.add('Injected extension overlay / Shadow DOM element');
          break;
        }
      }
    }
  } catch {}

  // 5. Check native Event/Listener prototypes tampered with by Copy/Paste/Right-Click unlocker extensions
  if (
    !isNativeFn(Event.prototype.preventDefault) ||
    !isNativeFn(Event.prototype.stopPropagation) ||
    !isNativeFn(EventTarget.prototype.addEventListener)
  ) {
    reasons.add('Browser event protection tampered with (Copy/Paste or script blocker extension)');
  }

  const list = Array.from(reasons);
  return {
    detected: list.length > 0,
    reasons: list,
  };
}
