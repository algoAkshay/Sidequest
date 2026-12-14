import { describe, expect, it } from 'vitest';
import {
  buildHostPermissionPatternsForDomain,
  buildHostPermissionPatternsForDomains,
  getExactUrlPermissionPattern,
} from './permissions';

describe('optional host permission pattern builders', () => {
  it('builds narrow domain-scoped patterns and strips www.', () => {
    expect(buildHostPermissionPatternsForDomain('https://www.reddit.com/r/dsa')).toEqual([
      'https://reddit.com/*',
      'https://*.reddit.com/*',
      'http://reddit.com/*',
      'http://*.reddit.com/*',
    ]);

    expect(buildHostPermissionPatternsForDomain('localhost')).toEqual([]);
    expect(buildHostPermissionPatternsForDomain('127.0.0.1')).toEqual([]);
  });

  it('deduplicates patterns across configured domains', () => {
    expect(
      buildHostPermissionPatternsForDomains(['reddit.com', 'https://www.reddit.com/', 'x.com']),
    ).toEqual([
      'http://*.reddit.com/*',
      'http://*.x.com/*',
      'http://reddit.com/*',
      'http://x.com/*',
      'https://*.reddit.com/*',
      'https://*.x.com/*',
      'https://reddit.com/*',
      'https://x.com/*',
    ]);
  });

  it('extracts exact origin match patterns only for http/https URLs', () => {
    expect(getExactUrlPermissionPattern('https://old.reddit.com/r/programming')).toBe(
      'https://old.reddit.com/*',
    );
    expect(getExactUrlPermissionPattern('chrome-extension://abc/block.html?tabId=1')).toBeNull();
    expect(getExactUrlPermissionPattern('chrome://extensions')).toBeNull();
  });
});
