import { recoverStaleTracking, syncTracking } from '@/background/tracker';
import { IDLE_DETECTION_SECONDS } from '@/core/tracking';
import { getActiveSession } from '@/storage';
import { checkExpiredSession, endSession } from '@/storage/sessionLifecycle';
import { HEARTBEAT_ALARM, SESSION_END_ALARM, STORAGE_KEYS } from '@/storage/types';

export default defineBackground(() => {
  chrome.idle.setDetectionInterval(IDLE_DETECTION_SECONDS);

  const initialize = async (isBrowserStartup: boolean) => {
    await recoverStaleTracking(isBrowserStartup);
    await checkExpiredSession();
    await syncTracking();
  };

  void initialize(false);

  chrome.runtime.onStartup.addListener(() => {
    void initialize(true);
  });

  chrome.runtime.onInstalled.addListener(() => {
    void initialize(false);
  });

  chrome.tabs.onActivated.addListener(() => {
    void syncTracking();
  });

  chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (
      changeInfo.url !== undefined ||
      changeInfo.audible !== undefined ||
      changeInfo.status === 'complete'
    ) {
      void syncTracking();
    }
  });

  chrome.tabs.onRemoved.addListener(() => {
    void syncTracking();
  });

  chrome.windows.onFocusChanged.addListener(() => {
    void syncTracking();
  });

  chrome.idle.onStateChanged.addListener(() => {
    void syncTracking();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[STORAGE_KEYS.ACTIVE_SESSION]) {
      void syncTracking();
    }
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === HEARTBEAT_ALARM) {
      void syncTracking();
      return;
    }

    if (alarm.name !== SESSION_END_ALARM) {
      return;
    }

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
  });
});
