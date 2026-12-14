import {
  buildHostPermissionPatternsForDomain,
  buildHostPermissionPatternsForDomains,
  getExactUrlPermissionPattern,
} from '@/core/permissions';

/**
 * Checks whether optional host permission is currently granted for a configured domain.
 */
export async function hasHostPermissionForDomain(domain: string): Promise<boolean> {
  if (!chrome.permissions?.contains) {
    return false;
  }

  const origins = buildHostPermissionPatternsForDomain(domain);
  if (origins.length === 0) {
    return false;
  }

  try {
    return await chrome.permissions.contains({ origins });
  } catch {
    return false;
  }
}

/**
 * Checks whether optional host permission is currently granted for a tab's specific URL
 * or its matching configured blocked domain.
 */
export async function hasHostPermissionForUrl(
  rawUrl: string | undefined,
  blockedDomain?: string | null,
): Promise<boolean> {
  if (!chrome.permissions?.contains) {
    return false;
  }

  const exactOrigin = getExactUrlPermissionPattern(rawUrl);
  if (exactOrigin) {
    try {
      if (await chrome.permissions.contains({ origins: [exactOrigin] })) {
        return true;
      }
    } catch {
      // Ignore and check domain patterns below
    }
  }

  if (blockedDomain) {
    return hasHostPermissionForDomain(blockedDomain);
  }

  return false;
}

/**
 * Requests optional host permissions scoped strictly to the specified domains.
 * Must be invoked directly from a user gesture (click/submit).
 */
export async function requestHostPermissionsForDomains(
  domains: readonly string[],
): Promise<boolean> {
  if (!chrome.permissions?.request) {
    return false;
  }

  const origins = buildHostPermissionPatternsForDomains(domains);
  if (origins.length === 0) {
    return false;
  }

  try {
    return await chrome.permissions.request({ origins });
  } catch {
    return false;
  }
}

/**
 * Revokes optional host permissions for a removed domain unless still covered by remaining sites.
 */
export async function removeHostPermissionsForDomain(
  removedDomain: string,
  remainingBlockedSites: readonly string[],
): Promise<void> {
  if (!chrome.permissions?.remove) {
    return;
  }

  const candidateOrigins = buildHostPermissionPatternsForDomain(removedDomain);
  if (candidateOrigins.length === 0) {
    return;
  }

  const retainedOrigins = new Set(buildHostPermissionPatternsForDomains(remainingBlockedSites));
  const removable = candidateOrigins.filter((origin) => !retainedOrigins.has(origin));
  if (removable.length === 0) {
    return;
  }

  try {
    await chrome.permissions.remove({ origins: removable });
  } catch {
    // Ignore errors when permission was never granted or already revoked
  }
}

/**
 * Returns configured distracting domains that do not yet have toast host permission granted.
 */
export async function getDomainsMissingToastPermission(
  blockedSites: readonly string[],
): Promise<string[]> {
  const missing: string[] = [];
  for (const domain of blockedSites) {
    if (!(await hasHostPermissionForDomain(domain))) {
      missing.push(domain);
    }
  }
  return missing;
}
