import { findMatchingBlockedDomain } from './domain';
import { extractTrackedDomain } from './tracking';

export interface SafeTarget {
  tabId: number;
  windowId?: number;
  url: string;
  domain: string;
  updatedAt: number;
}

export type ReturnTarget =
  | {
      kind: 'same_tab';
      tabId: number;
      url: string;
      domain: string;
      label: string;
    }
  | {
      kind: 'other_tab';
      tabId: number;
      windowId?: number;
      url: string;
      domain: string;
      label: string;
    };

const KNOWN_SITE_NAMES: Record<string, string> = {
  'leetcode.com': 'LeetCode',
  'github.com': 'GitHub',
  'gitlab.com': 'GitLab',
  'stackoverflow.com': 'Stack Overflow',
  'docs.google.com': 'Google Docs',
  'drive.google.com': 'Google Drive',
  'slides.google.com': 'Google Slides',
  'sheets.google.com': 'Google Sheets',
  'classroom.google.com': 'Google Classroom',
  'scholar.google.com': 'Google Scholar',
  'mail.google.com': 'Gmail',
  'calendar.google.com': 'Google Calendar',
  'notion.so': 'Notion',
  'figma.com': 'Figma',
  'coursera.org': 'Coursera',
  'edx.org': 'edX',
  'khanacademy.org': 'Khan Academy',
  'udemy.com': 'Udemy',
  'wikipedia.org': 'Wikipedia',
  'en.wikipedia.org': 'Wikipedia',
  'developer.mozilla.org': 'MDN',
  'chatgpt.com': 'ChatGPT',
  'claude.ai': 'Claude',
  'canvas.instructure.com': 'Canvas',
  'zoom.us': 'Zoom',
  'slack.com': 'Slack',
  'linear.app': 'Linear',
  'overleaf.com': 'Overleaf',
  'arxiv.org': 'arXiv',
};

/**
 * Formats a clean, user-friendly website name for the dynamic Return button.
 */
export function formatWebsiteDisplayName(domain: string): string {
  const normalized = domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
  if (!normalized) {
    return 'previous page';
  }

  const exact = KNOWN_SITE_NAMES[normalized];
  if (exact) {
    return exact;
  }

  // Match parent domain in known map (e.g., docs.github.com -> GitHub? No, keep subdomain specific unless exact)
  return normalized;
}

/**
 * Formats the dynamic button text (for example, "Back to LeetCode").
 */
export function formatBackButtonLabel(target: ReturnTarget | null): string {
  if (!target) {
    return 'Return to my goal';
  }
  return `Back to ${target.label}`;
}

function isHttpUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

/**
 * Validates that a candidate safe target has an http(s) URL, a valid domain,
 * and does not point to any site in the user's blocked list.
 */
export function isValidSafeTarget(
  target: SafeTarget | null | undefined,
  blockedSites: readonly string[] = [],
): target is SafeTarget {
  if (!target || !target.domain || !isHttpUrl(target.url)) {
    return false;
  }

  const extractedDomain = extractTrackedDomain(target.url);
  if (!extractedDomain) {
    return false;
  }

  if (
    findMatchingBlockedDomain(target.domain, blockedSites) !== null ||
    findMatchingBlockedDomain(extractedDomain, blockedSites) !== null
  ) {
    return false;
  }

  return true;
}

/**
 * Extracts a safe http(s) URL + normalized domain only if it does not match any blocked site.
 */
export function extractSafeNavigationUrl(
  rawUrl: string | undefined,
  blockedSites: readonly string[] = [],
): { url: string; domain: string } | null {
  if (!rawUrl || !isHttpUrl(rawUrl)) {
    return null;
  }

  const domain = extractTrackedDomain(rawUrl);
  if (!domain) {
    return null;
  }

  if (findMatchingBlockedDomain(domain, blockedSites) !== null) {
    return null;
  }

  return { url: rawUrl, domain };
}

/**
 * Resolves the safe return destination when a blocked site opens:
 * 1) Same-tab previous safe URL if the blocked site replaced a safe page in the current tab.
 * 2) Previous active safe tab + window if the blocked site opened in a new tab.
 * 3) null if no safe destination exists.
 */
export function resolveReturnTarget(params: {
  currentTabId: number;
  sameTabSafe: SafeTarget | null;
  lastSafeTarget: SafeTarget | null;
  blockedSites?: readonly string[];
}): ReturnTarget | null {
  const blockedSites = params.blockedSites ?? [];

  if (isValidSafeTarget(params.sameTabSafe, blockedSites)) {
    return {
      kind: 'same_tab',
      tabId: params.currentTabId,
      url: params.sameTabSafe.url,
      domain: params.sameTabSafe.domain,
      label: formatWebsiteDisplayName(params.sameTabSafe.domain),
    };
  }

  if (
    params.lastSafeTarget &&
    params.lastSafeTarget.tabId !== params.currentTabId &&
    isValidSafeTarget(params.lastSafeTarget, blockedSites)
  ) {
    return {
      kind: 'other_tab',
      tabId: params.lastSafeTarget.tabId,
      ...(params.lastSafeTarget.windowId !== undefined
        ? { windowId: params.lastSafeTarget.windowId }
        : {}),
      url: params.lastSafeTarget.url,
      domain: params.lastSafeTarget.domain,
      label: formatWebsiteDisplayName(params.lastSafeTarget.domain),
    };
  }

  return null;
}
