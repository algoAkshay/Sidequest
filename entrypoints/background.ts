import { getActiveSession } from '@/storage';
import { checkExpiredSession, endSession } from '@/storage/sessionLifecycle';
import { SESSION_END_ALARM } from '@/storage/types';

export default defineBackground(() => {
  void checkExpiredSession();

  chrome.runtime.onStartup.addListener(() => {
    void checkExpiredSession();
  });

  chrome.runtime.onInstalled.addListener(() => {
    void checkExpiredSession();
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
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
      } else {
        await chrome.alarms.clear(SESSION_END_ALARM);
        await chrome.alarms.create(SESSION_END_ALARM, { when: session.endTime });
      }
    })();
  });
});
