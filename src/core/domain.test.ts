import { describe, expect, it } from 'vitest';
import { addBlockedDomain, isDomainBlocked, matchesBlockedDomain, normalizeDomain } from './domain';

describe('normalizeDomain', () => {
  it('turns URLs into clean domains and strips only www.', () => {
    expect(normalizeDomain('https://www.youtube.com/watch?v=1')).toEqual({
      ok: true,
      domain: 'youtube.com',
    });
    expect(normalizeDomain('HTTP://WWW.REDDIT.COM/r/programming?sort=top#top')).toEqual({
      ok: true,
      domain: 'reddit.com',
    });
    expect(normalizeDomain('youtube.com/shorts/abc')).toEqual({
      ok: true,
      domain: 'youtube.com',
    });
    expect(normalizeDomain('  www.x.com:8443/home  ')).toEqual({
      ok: true,
      domain: 'x.com',
    });
  });

  it('keeps non-www subdomains intact', () => {
    expect(normalizeDomain('https://m.youtube.com/watch?v=1')).toEqual({
      ok: true,
      domain: 'm.youtube.com',
    });
    expect(normalizeDomain('https://music.youtube.com')).toEqual({
      ok: true,
      domain: 'music.youtube.com',
    });
    expect(normalizeDomain('https://www.m.youtube.com')).toEqual({
      ok: true,
      domain: 'm.youtube.com',
    });
  });

  it('rejects localhost, IP addresses, single words, and invalid inputs', () => {
    const invalidInputs = [
      '',
      '   ',
      'youtube',
      'intranet',
      'localhost',
      'http://localhost:3000',
      'app.localhost',
      '127.0.0.1',
      'http://192.168.1.1/admin',
      'http://[::1]:8080',
      'chrome://settings',
      'file:///Users/test/index.html',
      'javascript:alert(1)',
      'user@youtube.com',
      'not a domain',
      '-bad.com',
      'bad-.com',
      'example..com',
      'example.123',
    ];

    for (const input of invalidInputs) {
      const res = normalizeDomain(input);
      expect(res.ok, `expected "${input}" to be rejected`).toBe(false);
    }
  });
});

describe('addBlockedDomain', () => {
  it('adds a normalized domain when valid and not duplicated', () => {
    const res = addBlockedDomain('https://www.youtube.com/watch?v=1', ['reddit.com']);
    expect(res).toEqual({
      ok: true,
      domain: 'youtube.com',
      domains: ['reddit.com', 'youtube.com'],
    });
  });

  it('rejects duplicates after normalization', () => {
    const res = addBlockedDomain('https://www.youtube.com/shorts/123', ['youtube.com']);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('youtube.com');
    }
  });
});

describe('blocked domain matching', () => {
  it('matches exact domain and subdomains, but not lookalike domains', () => {
    expect(matchesBlockedDomain('youtube.com', 'youtube.com')).toBe(true);
    expect(matchesBlockedDomain('m.youtube.com', 'youtube.com')).toBe(true);
    expect(matchesBlockedDomain('studio.music.youtube.com', 'youtube.com')).toBe(true);
    expect(matchesBlockedDomain('notyoutube.com', 'youtube.com')).toBe(false);
    expect(matchesBlockedDomain('youtube.com.evil.org', 'youtube.com')).toBe(false);
  });

  it('matches subdomains only below the blocked entry', () => {
    expect(matchesBlockedDomain('youtube.com', 'm.youtube.com')).toBe(false);
    expect(matchesBlockedDomain('m.youtube.com', 'm.youtube.com')).toBe(true);
  });

  it('checks full URLs against a blocked domain list', () => {
    const blocked = ['youtube.com', 'reddit.com'];
    expect(isDomainBlocked('https://m.youtube.com/watch?v=1', blocked)).toBe(true);
    expect(isDomainBlocked('https://www.youtube.com/', blocked)).toBe(true);
    expect(isDomainBlocked('https://notyoutube.com/', blocked)).toBe(false);
    expect(isDomainBlocked('chrome://extensions', blocked)).toBe(false);
  });
});
