import { clearWarningBadge, handleBreakEndedOnActiveTab } from '@/background/rulesEngine';
import {
  checkAndRunDueSchedules,
  handleScheduleAlarm,
  syncScheduleAlarms,
} from '@/background/scheduler';
import { recoverStaleTracking, syncTracking } from '@/background/tracker';
import { IDLE_DETECTION_SECONDS } from '@/core/tracking';
import {
  clearActiveWarningNotice,
  clearLastSafeTargetIfTab,
  clearTabDecision,
  clearTabReturnEntry,
  clearTabSafeTarget,
  getActiveSession,
  getSettings,
  hasAcceptedConsent,
  migrateTabNavigationState,
  pruneBlockedSafeTargets,
} from '@/storage';
import { checkExpiredSession, endBreak, endSession } from '@/storage/sessionLifecycle';
import {
  BREAK_END_ALARM,
  DISTRACTION_THRESHOLD_ALARM,
  HEARTBEAT_ALARM,
  SESSION_END_ALARM,
  STORAGE_KEYS,
} from '@/storage/types';

export default defineBackground(() => {
  chrome.idle.setDetectionInterval(IDLE_DETECTION_SECONDS);

  const syncIdleInterval = async () => {
    const settings = await getSettings();
    chrome.idle.setDetectionInterval(settings.idleTimeoutMinutes * 60);
  };

  const initialize = async (isBrowserStartup: boolean) => {
    await syncIdleInterval();
    if (!(await hasAcceptedConsent())) {
      return;
    }
    await recoverStaleTracking(isBrowserStartup);
    await checkExpiredSession();
    await checkAndRunDueSchedules();
    await syncScheduleAlarms();
    await syncTracking();
  };

  void initialize(false);

  chrome.runtime.onStartup.addListener(() => {
    void initialize(true);
  });

  chrome.runtime.onInstalled.addListener((details) => {
    void (async () => {
      await initialize(false);
      if (details.reason === 'install' && !(await hasAcceptedConsent())) {
        await chrome.tabs.create({ url: chrome.runtime.getURL('/consent.html') });
      }
    })();
  });

  chrome.tabs.onActivated.addListener(() => {
    void syncTracking();
  });

  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (
      changeInfo.url !== undefined ||
      changeInfo.audible !== undefined ||
      changeInfo.status === 'complete' ||
      (changeInfo.status === 'loading' && Boolean(tab?.pendingUrl))
    ) {
      void syncTracking();
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void (async () => {
      await clearTabDecision(tabId);
      await clearTabReturnEntry(tabId);
      await clearTabSafeTarget(tabId);
      await clearLastSafeTargetIfTab(tabId);
      await syncTracking();
    })();
  });

  chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
    void (async () => {
      await migrateTabNavigationState(removedTabId, addedTabId);
      await syncTracking();
    })();
  });

  chrome.windows.onFocusChanged.addListener(() => {
    void syncTracking();
  });

  chrome.idle.onStateChanged.addListener(() => {
    void syncTracking();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') {
      return;
    }

    if (changes[STORAGE_KEYS.CONSENT]) {
      void (async () => {
        if (await hasAcceptedConsent()) {
          await checkAndRunDueSchedules();
          await syncScheduleAlarms();
          await syncTracking();
        }
      })();
      return;
    }

    if (changes[STORAGE_KEYS.SCHEDULES]) {
      void syncScheduleAlarms();
    }

    const breakChange = changes[STORAGE_KEYS.ACTIVE_BREAK];
    if (breakChange?.oldValue && !breakChange.newValue) {
      void (async () => {
        const session = await getActiveSession();
        if (session?.status === 'running') {
          const result = await handleBreakEndedOnActiveTab();
          if (result.allowanceExhausted && result.startedDistractionClock) {
            chrome.notifications.create(`dd-allowance-out-${Date.now()}`, {
              type: 'basic',
              iconUrl: chrome.runtime.getURL('/icon/128.png'),
              title: 'Daily break allowance used up',
              message:
                'Your break ended and today’s leisure allowance is empty. Distraction clock started.',
            });
          }
        }
        await syncTracking();
      })();
      return;
    }

    if (changes[STORAGE_KEYS.SETTINGS]) {
      void syncIdleInterval();
      void (async () => {
        const nextSettings = await getSettings();
        await pruneBlockedSafeTargets(nextSettings.blockedSites);
      })();
    }

    if (changes[STORAGE_KEYS.ACTIVE_SESSION] && !changes[STORAGE_KEYS.ACTIVE_SESSION]?.newValue) {
      void clearActiveWarningNotice();
      void clearWarningBadge();
    }

    if (
      changes[STORAGE_KEYS.ACTIVE_SESSION] ||
      changes[STORAGE_KEYS.SETTINGS] ||
      changes[STORAGE_KEYS.ACTIVE_BREAK]
    ) {
      void syncTracking();
    }
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === DISTRACTION_THRESHOLD_ALARM) {
      void (async () => {
        // Chrome alarms can fire slightly before scheduledTime; wait tiny jitter so threshold math
        // triggers at the exact minute instead of rescheduling under MV3's 30s clamp.
        const earlyMs = alarm.scheduledTime - Date.now();
        if (earlyMs > 0 && earlyMs <= 2000) {
          await new Promise((resolve) => setTimeout(resolve, earlyMs + 15));
        }
        await syncTracking();
      })();
      return;
    }

    if (alarm.name === HEARTBEAT_ALARM) {
      void syncTracking();
      return;
    }

    if (alarm.name === BREAK_END_ALARM) {
      void (async () => {
        await endBreak();
        const result = await handleBreakEndedOnActiveTab();
        if (result.allowanceExhausted && result.startedDistractionClock) {
          chrome.notifications.create(`dd-allowance-out-${Date.now()}`, {
            type: 'basic',
            iconUrl: chrome.runtime.getURL('/icon/128.png'),
            title: 'Daily break allowance used up',
            message:
              'Your break ended and today’s leisure allowance is empty. Distraction clock started.',
          });
        }
        await syncTracking();
      })();
      return;
    }

    if (alarm.name === SESSION_END_ALARM) {
      void (async () => {
        const session = await getActiveSession();
        if (!session || session.status !== 'running' || session.endTime === null) {
          return;
        }

        const now = Date.now();
        if (now + 1000 >= session.endTime) {
          await endSession({
            completed: true,
            now: Math.max(now, session.endTime),
          });
          await syncTracking();
        } else {
          await chrome.alarms.clear(SESSION_END_ALARM);
          await chrome.alarms.create(SESSION_END_ALARM, { when: session.endTime });
        }
      })();
      return;
    }

    void handleScheduleAlarm(alarm.name).then((handled) => {
      if (handled) {
        return syncTracking();
      }
      return undefined;
    });
  });
});
