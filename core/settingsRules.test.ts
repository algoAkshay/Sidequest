import { describe, expect, it } from 'vitest';
import {
  PRESET_BLOCKED_SITES,
  canChangeDailyAllowance,
  canRemoveBlockedSite,
} from './settingsRules';

describe('active session settings guards', () => {
  it('blocks removing sites during an active or paused session', () => {
    expect(canRemoveBlockedSite(false)).toEqual({ ok: true });
    const blocked = canRemoveBlockedSite(true);
    expect(blocked.ok).toBe(false);
  });

  it('prevents raising daily allowance during a session but allows lowering it', () => {
    // Idle: raising and lowering both allowed
    expect(canChangeDailyAllowance(30, 60, false)).toEqual({ ok: true });
    expect(canChangeDailyAllowance(30, 15, false)).toEqual({ ok: true });

    // Active/paused: lowering or keeping same allowed, raising rejected
    expect(canChangeDailyAllowance(30, 15, true)).toEqual({ ok: true });
    expect(canChangeDailyAllowance(30, 30, true)).toEqual({ ok: true });
    expect(canChangeDailyAllowance(30, 31, true).ok).toBe(false);
  });

  it('provides one-click preset sites', () => {
    expect(PRESET_BLOCKED_SITES.map((s) => s.domain)).toEqual([
      'youtube.com',
      'instagram.com',
      'reddit.com',
      'x.com',
    ]);
  });
});
