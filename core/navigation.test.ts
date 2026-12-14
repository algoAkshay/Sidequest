import { describe, expect, it } from 'vitest';
import {
  type SafeTarget,
  extractSafeNavigationUrl,
  formatBackButtonLabel,
  formatWebsiteDisplayName,
  isValidSafeTarget,
  resolveReturnTarget,
} from './navigation';

describe('formatWebsiteDisplayName and formatBackButtonLabel', () => {
  it('formats known sites cleanly and preserves other domains', () => {
    expect(formatWebsiteDisplayName('leetcode.com')).toBe('LeetCode');
    expect(formatWebsiteDisplayName('www.github.com')).toBe('GitHub');
    expect(formatWebsiteDisplayName('docs.google.com')).toBe('Google Docs');
    expect(formatWebsiteDisplayName('docs.python.org')).toBe('docs.python.org');

    expect(
      formatBackButtonLabel({
        kind: 'same_tab',
        tabId: 10,
        url: 'https://leetcode.com/problems/two-sum/',
        domain: 'leetcode.com',
        label: 'LeetCode',
      }),
    ).toBe('Back to LeetCode');

    expect(formatBackButtonLabel(null)).toBe('Return to my goal');
  });
});

describe('resolveReturnTarget', () => {
  const leetcodeTarget: SafeTarget = {
    tabId: 10,
    windowId: 1,
    url: 'https://leetcode.com/problems/two-sum/',
    domain: 'leetcode.com',
    updatedAt: 1000,
  };

  it('prefers same-tab safe URL when blocked site replaced a safe page in the same tab', () => {
    const resolved = resolveReturnTarget({
      currentTabId: 10,
      sameTabSafe: leetcodeTarget,
      lastSafeTarget: {
        tabId: 20,
        windowId: 1,
        url: 'https://github.com/algoAkshay',
        domain: 'github.com',
        updatedAt: 900,
      },
    });

    expect(resolved).toEqual({
      kind: 'same_tab',
      tabId: 10,
      url: 'https://leetcode.com/problems/two-sum/',
      domain: 'leetcode.com',
      label: 'LeetCode',
    });
  });

  it('uses previous safe tab and window when blocked site opens in a new tab', () => {
    const resolved = resolveReturnTarget({
      currentTabId: 11,
      sameTabSafe: null,
      lastSafeTarget: leetcodeTarget,
    });

    expect(resolved).toEqual({
      kind: 'other_tab',
      tabId: 10,
      windowId: 1,
      url: 'https://leetcode.com/problems/two-sum/',
      domain: 'leetcode.com',
      label: 'LeetCode',
    });
  });

  it('returns null when neither same-tab URL nor another safe tab exists', () => {
    expect(
      resolveReturnTarget({
        currentTabId: 10,
        sameTabSafe: null,
        lastSafeTarget: null,
      }),
    ).toBeNull();

    // Never returns the current tab as an other_tab target
    expect(
      resolveReturnTarget({
        currentTabId: 10,
        sameTabSafe: null,
        lastSafeTarget: leetcodeTarget,
      }),
    ).toBeNull();
  });

  it('rejects blocked domains and extension pages from becoming return targets', () => {
    const blockedReddit: SafeTarget = {
      tabId: 10,
      windowId: 1,
      url: 'https://www.reddit.com/r/cscareerquestions/',
      domain: 'reddit.com',
      updatedAt: 2000,
    };

    expect(isValidSafeTarget(blockedReddit, ['reddit.com'])).toBe(false);
    expect(extractSafeNavigationUrl('https://old.reddit.com/', ['reddit.com'])).toBeNull();
    expect(extractSafeNavigationUrl('chrome-extension://id/block.html?tabId=10', [])).toBeNull();
    expect(
      extractSafeNavigationUrl('https://leetcode.com/problems/two-sum/', ['reddit.com']),
    ).toEqual({
      url: 'https://leetcode.com/problems/two-sum/',
      domain: 'leetcode.com',
    });

    // If sameTabSafe is polluted with reddit.com, reject it and fall back to valid other_tab or null
    expect(
      resolveReturnTarget({
        currentTabId: 10,
        sameTabSafe: blockedReddit,
        lastSafeTarget: {
          tabId: 12,
          windowId: 2,
          url: 'https://leetcode.com/problems/two-sum/',
          domain: 'leetcode.com',
          updatedAt: 1500,
        },
        blockedSites: ['reddit.com'],
      }),
    ).toEqual({
      kind: 'other_tab',
      tabId: 12,
      windowId: 2,
      url: 'https://leetcode.com/problems/two-sum/',
      domain: 'leetcode.com',
      label: 'LeetCode',
    });

    expect(
      resolveReturnTarget({
        currentTabId: 10,
        sameTabSafe: blockedReddit,
        lastSafeTarget: blockedReddit,
        blockedSites: ['reddit.com'],
      }),
    ).toBeNull();
  });
});
