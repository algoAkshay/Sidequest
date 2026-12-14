import { describe, expect, it } from 'vitest';
import {
  type OpenSegment,
  type TrackingSnapshot,
  closeOpenSegment,
  extractTrackedDomain,
  reconcileTracking,
  recoverStaleOpenSegment,
  shouldTrackSnapshot,
} from './tracking';

function localTime(
  year: number,
  month1Based: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
): number {
  return new Date(year, month1Based - 1, day, hour, minute, second, 0).getTime();
}

function makeIdFactory() {
  let count = 0;
  return () => `seg-${++count}`;
}

const baseSnapshot: TrackingSnapshot = {
  sessionRunning: true,
  sessionId: 'sess-1',
  windowFocused: true,
  tabActive: true,
  incognito: false,
  audible: false,
  idleState: 'active',
  domain: 'docs.google.com',
};

describe('extractTrackedDomain', () => {
  it('stores domains only and strips leading www.', () => {
    expect(extractTrackedDomain('https://www.youtube.com/watch?v=123')).toBe('youtube.com');
    expect(extractTrackedDomain('https://m.youtube.com/watch?v=123')).toBe('m.youtube.com');
    expect(extractTrackedDomain('http://localhost:3000/dashboard')).toBe('localhost');
  });

  it('ignores non-http(s) URLs such as chrome:// and extension pages', () => {
    expect(extractTrackedDomain('chrome://extensions')).toBeNull();
    expect(extractTrackedDomain('chrome-extension://abcdef/popup.html')).toBeNull();
    expect(extractTrackedDomain('about:blank')).toBeNull();
    expect(extractTrackedDomain(undefined)).toBeNull();
  });
});

describe('shouldTrackSnapshot', () => {
  it('requires a running session, focused window, active tab, and non-incognito', () => {
    expect(shouldTrackSnapshot(baseSnapshot)).toBe(true);
    expect(shouldTrackSnapshot({ ...baseSnapshot, sessionRunning: false })).toBe(false);
    expect(shouldTrackSnapshot({ ...baseSnapshot, windowFocused: false })).toBe(false);
    expect(shouldTrackSnapshot({ ...baseSnapshot, tabActive: false })).toBe(false);
    expect(shouldTrackSnapshot({ ...baseSnapshot, incognito: true })).toBe(false);
    expect(shouldTrackSnapshot({ ...baseSnapshot, domain: null })).toBe(false);
  });

  it('stops on lock, stops on idle without audio, and continues on idle with audio', () => {
    expect(shouldTrackSnapshot({ ...baseSnapshot, idleState: 'locked', audible: true })).toBe(
      false,
    );
    expect(shouldTrackSnapshot({ ...baseSnapshot, idleState: 'idle', audible: false })).toBe(false);
    expect(shouldTrackSnapshot({ ...baseSnapshot, idleState: 'idle', audible: true })).toBe(true);
  });

  it('freezes goal and leisure time when paused, but keeps counting distraction time', () => {
    const pausedSnapshot: TrackingSnapshot = {
      ...baseSnapshot,
      sessionRunning: false,
      sessionPaused: true,
      domain: 'youtube.com',
    };

    expect(shouldTrackSnapshot(pausedSnapshot, 'goal')).toBe(false);
    expect(shouldTrackSnapshot(pausedSnapshot, 'leisure')).toBe(false);
    expect(shouldTrackSnapshot(pausedSnapshot, 'distraction')).toBe(true);
  });
});

describe('closeOpenSegment and midnight splitting', () => {
  it('splits a segment crossing local midnight into separate day records', () => {
    const start = localTime(2026, 12, 14, 23, 50);
    const end = localTime(2026, 12, 15, 0, 15);
    const open: OpenSegment = {
      id: 'open-1',
      sessionId: 'sess-1',
      domain: 'developer.mozilla.org',
      start,
      lastHeartbeat: start + 5 * 60_000,
      category: 'goal',
    };

    const closed = closeOpenSegment(open, end, makeIdFactory());
    expect(closed).toEqual([
      {
        id: 'open-1',
        sessionId: 'sess-1',
        domain: 'developer.mozilla.org',
        start,
        end: localTime(2026, 12, 15, 0, 0),
        category: 'goal',
      },
      {
        id: 'seg-1',
        sessionId: 'sess-1',
        domain: 'developer.mozilla.org',
        start: localTime(2026, 12, 15, 0, 0),
        end,
        category: 'goal',
      },
    ]);
  });
});

describe('recoverStaleOpenSegment', () => {
  it('closes a stale open segment at its last heartbeat after restart or missed heartbeats', () => {
    const start = localTime(2026, 12, 14, 10, 0);
    const lastHeartbeat = localTime(2026, 12, 14, 10, 4);
    const open: OpenSegment = {
      id: 'open-1',
      sessionId: 'sess-1',
      domain: 'github.com',
      start,
      lastHeartbeat,
      category: 'goal',
    };

    const recovered = recoverStaleOpenSegment(open, localTime(2026, 12, 14, 10, 30), {
      forceStale: false,
      idFactory: makeIdFactory(),
    });

    expect(recovered.recoveredOpen).toBeNull();
    expect(recovered.closedSegments).toEqual([
      {
        id: 'open-1',
        sessionId: 'sess-1',
        domain: 'github.com',
        start,
        end: lastHeartbeat,
        category: 'goal',
      },
    ]);
  });

  it('keeps open segment intact across short service worker restarts', () => {
    const start = localTime(2026, 12, 14, 10, 0);
    const lastHeartbeat = localTime(2026, 12, 14, 10, 1);
    const open: OpenSegment = {
      id: 'open-1',
      sessionId: 'sess-1',
      domain: 'github.com',
      start,
      lastHeartbeat,
      category: 'goal',
    };

    const recovered = recoverStaleOpenSegment(open, localTime(2026, 12, 14, 10, 1, 20), {
      forceStale: false,
      idFactory: makeIdFactory(),
    });

    expect(recovered.recoveredOpen).toEqual(open);
    expect(recovered.closedSegments).toEqual([]);
  });
});

describe('reconcileTracking', () => {
  it('closes old segment and opens new one when domain or focus changes', () => {
    const t0 = localTime(2026, 12, 14, 11, 0);
    const ids = makeIdFactory();

    const step1 = reconcileTracking(null, baseSnapshot, 'goal', t0, ids);
    expect(step1.closedSegments).toEqual([]);
    expect(step1.nextOpen?.domain).toBe('docs.google.com');

    // Switch domain at +5m
    const t1 = t0 + 5 * 60_000;
    const step2 = reconcileTracking(
      step1.nextOpen,
      { ...baseSnapshot, domain: 'github.com' },
      'goal',
      t1,
      ids,
    );
    expect(step2.closedSegments).toHaveLength(1);
    expect(step2.closedSegments[0]?.end).toBe(t1);
    expect(step2.nextOpen?.domain).toBe('github.com');

    // Minimise / unfocus window at +8m
    const t2 = t0 + 8 * 60_000;
    const step3 = reconcileTracking(
      step2.nextOpen,
      { ...baseSnapshot, domain: 'github.com', windowFocused: false },
      'goal',
      t2,
      ids,
    );
    expect(step3.nextOpen).toBeNull();
    expect(step3.closedSegments).toHaveLength(1);
    expect(step3.closedSegments[0]?.end).toBe(t2);
  });

  it('flushes pre-midnight slice when heartbeat crosses midnight while active', () => {
    const tBefore = localTime(2026, 12, 14, 23, 55);
    const tAfter = localTime(2026, 12, 15, 0, 5);
    const ids = makeIdFactory();

    const open: OpenSegment = {
      id: 'open-midnight',
      sessionId: 'sess-1',
      domain: 'docs.google.com',
      start: tBefore,
      lastHeartbeat: tBefore,
      category: 'goal',
    };

    const step = reconcileTracking(open, baseSnapshot, 'goal', tAfter, ids);
    expect(step.closedSegments).toEqual([
      {
        id: 'open-midnight',
        sessionId: 'sess-1',
        domain: 'docs.google.com',
        start: tBefore,
        end: localTime(2026, 12, 15, 0, 0),
        category: 'goal',
      },
    ]);
    expect(step.nextOpen).toEqual({
      id: 'seg-1',
      sessionId: 'sess-1',
      domain: 'docs.google.com',
      start: localTime(2026, 12, 15, 0, 0),
      lastHeartbeat: tAfter,
      category: 'goal',
    });
  });
});
