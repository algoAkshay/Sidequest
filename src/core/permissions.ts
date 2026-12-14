import { normalizeDomain } from './domain';
import { extractTrackedDomain } from './tracking';

/**
 * Builds narrow Chrome match patterns strictly scoped to a single domain and its subdomains.
 * Returns an empty array if the input cannot be normalized to a valid domain.
 */
export function buildHostPermissionPatternsForDomain(domainOrUrl: string): string[] {
  const normalized = normalizeDomain(domainOrUrl);
  if (!normalized.ok) {
    return [];
  }

  const domain = normalized.domain;
  return [
    `https://${domain}/*`,
    `https://*.${domain}/*`,
    `http://${domain}/*`,
    `http://*.${domain}/*`,
  ];
}

/**
 * Builds a deduplicated, sorted list of Chrome match patterns for multiple domains.
 */
export function buildHostPermissionPatternsForDomains(domains: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const domain of domains) {
    for (const pattern of buildHostPermissionPatternsForDomain(domain)) {
      unique.add(pattern);
    }
  }
  return Array.from(unique).sort();
}

/**
 * Returns the exact origin match pattern (`scheme://hostname/*`) for an http(s) URL, or null.
 */
export function getExactUrlPermissionPattern(rawUrl: string | undefined): string | null {
  if (!rawUrl) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (!parsed.hostname || !extractTrackedDomain(rawUrl)) {
    return null;
  }

  return `${parsed.protocol}//${parsed.hostname.toLowerCase()}/*`;
}
