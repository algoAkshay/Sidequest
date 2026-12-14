export type DomainNormalizeResult = { ok: true; domain: string } | { ok: false; error: string };

export type AddBlockedDomainResult =
  { ok: true; domain: string; domains: string[] } | { ok: false; error: string };

const SCHEME_WITH_SLASHES_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//;
const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z\d+\-.]*):/;
const PORT_AFTER_COLON_RE = /^:\d{1,5}(?:[/?#]|$)/;
const IPV4_OR_NUMERIC_RE = /^\d+(?:\.\d+)*$/;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_LABEL_RE = /^(?:[a-z]{2,}|xn--[a-z0-9]{2,})$/;

/**
 * Normalizes a URL or domain string into a clean lowercase domain.
 * Strips only a leading "www." while preserving other subdomains.
 * Rejects localhost, IP addresses, single-word hosts, and invalid inputs.
 */
export function normalizeDomain(rawInput: string): DomainNormalizeResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a domain or URL.' };
  }

  if (/\s/.test(trimmed)) {
    return { ok: false, error: 'Domain or URL cannot contain spaces.' };
  }

  let candidateUrl = trimmed;
  if (SCHEME_WITH_SLASHES_RE.test(trimmed)) {
    candidateUrl = trimmed;
  } else {
    const schemeMatch = SCHEME_PREFIX_RE.exec(trimmed);
    if (schemeMatch) {
      const rest = trimmed.slice(schemeMatch[1]!.length);
      if (!PORT_AFTER_COLON_RE.test(rest)) {
        return {
          ok: false,
          error: 'Only http:// and https:// URLs or domain names are supported.',
        };
      }
    }
    candidateUrl = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return { ok: false, error: 'Enter a valid domain or URL (for example, youtube.com).' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Enter a website domain without login credentials.' };
  }

  let hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (hostname.startsWith('www.')) {
    hostname = hostname.slice(4);
  }

  if (!hostname) {
    return { ok: false, error: 'Enter a valid domain name.' };
  }

  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    return { ok: false, error: 'Localhost addresses cannot be added.' };
  }

  if (hostname.startsWith('[') || hostname.includes(':') || IPV4_OR_NUMERIC_RE.test(hostname)) {
    return { ok: false, error: 'IP addresses cannot be added. Enter a domain name instead.' };
  }

  if (!hostname.includes('.')) {
    return { ok: false, error: 'Enter a full domain name (for example, youtube.com).' };
  }

  if (hostname.length > 253) {
    return { ok: false, error: 'Domain name is too long.' };
  }

  const labels = hostname.split('.');
  for (const label of labels) {
    if (!DOMAIN_LABEL_RE.test(label)) {
      return { ok: false, error: 'Enter a valid domain name.' };
    }
  }

  const tld = labels[labels.length - 1];
  if (!tld || !TLD_LABEL_RE.test(tld)) {
    return { ok: false, error: 'Enter a valid domain name with a valid top-level domain.' };
  }

  return { ok: true, domain: hostname };
}

/**
 * Normalizes a domain/URL and appends it to an existing blocked list if valid and not a duplicate.
 */
export function addBlockedDomain(
  rawInput: string,
  existingDomains: readonly string[],
): AddBlockedDomainResult {
  const result = normalizeDomain(rawInput);
  if (!result.ok) {
    return result;
  }

  if (existingDomains.includes(result.domain)) {
    return { ok: false, error: `${result.domain} is already in your blocked list.` };
  }

  return {
    ok: true,
    domain: result.domain,
    domains: [...existingDomains, result.domain],
  };
}

/**
 * Returns true when candidateDomain equals blockedDomain or is a subdomain of blockedDomain.
 * For example, "youtube.com" matches "youtube.com" and "m.youtube.com", not "notyoutube.com".
 */
export function matchesBlockedDomain(candidateDomain: string, blockedDomain: string): boolean {
  const candidate = candidateDomain.trim().toLowerCase().replace(/\.+$/, '');
  const blocked = blockedDomain.trim().toLowerCase().replace(/\.+$/, '');

  if (!candidate || !blocked) {
    return false;
  }

  return candidate === blocked || candidate.endsWith(`.${blocked}`);
}

/**
 * Returns the first matching rule in blockedDomains for a host or URL, or null if none matches.
 */
export function findMatchingBlockedDomain(
  hostOrUrl: string,
  blockedDomains: readonly string[],
): string | null {
  const normalized = normalizeDomain(hostOrUrl);
  if (!normalized.ok) {
    return null;
  }

  return blockedDomains.find((blocked) => matchesBlockedDomain(normalized.domain, blocked)) ?? null;
}

/**
 * Checks whether a raw URL or hostname matches any domain in the blocked list.
 */
export function isDomainBlocked(hostOrUrl: string, blockedDomains: readonly string[]): boolean {
  return findMatchingBlockedDomain(hostOrUrl, blockedDomains) !== null;
}
