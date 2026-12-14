import { findActiveOccurrence, getNextOccurrenceStart } from '@/core/schedules';
import {
  getActiveSession,
  getSchedules,
  getTriggeredOccurrences,
  hasAcceptedConsent,
  markOccurrenceTriggered,
} from '@/storage';
import { startNewSession } from '@/storage/sessionLifecycle';
import { SCHEDULE_ALARM_PREFIX } from '@/storage/types';

let scheduleQueue: Promise<void> = Promise.resolve();

function enqueueScheduleTask(task: () => Promise<void>): Promise<void> {
  const run = scheduleQueue.then(task, task);
  scheduleQueue = run.catch(() => undefined);
  return run;
}

function notifySchedule(idPrefix: string, title: string, message: string): void {
  if (!chrome.notifications?.create) {
    return;
  }

  chrome.notifications.create(`${idPrefix}-${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('/icon/128.png'),
    title,
    message,
  });
}

/**
 * Recreates chrome.alarms for all enabled schedules.
 */
export function syncScheduleAlarms(now = Date.now()): Promise<void> {
  return enqueueScheduleTask(async () => {
    const allAlarms = await chrome.alarms.getAll();
    for (const alarm of allAlarms) {
      if (alarm.name.startsWith(SCHEDULE_ALARM_PREFIX)) {
        await chrome.alarms.clear(alarm.name);
      }
    }

    if (!(await hasAcceptedConsent())) {
      return;
    }

    const schedules = await getSchedules();
    for (const schedule of schedules) {
      if (!schedule.enabled) {
        continue;
      }

      const nextStart = getNextOccurrenceStart(schedule, now);
      if (nextStart !== null) {
        await chrome.alarms.create(`${SCHEDULE_ALARM_PREFIX}${schedule.id}`, {
          when: nextStart,
        });
      }
    }
  });
}

/**
 * Checks whether any enabled schedule has an active un-triggered occurrence at `now`.
 * Starts a session for remaining window time, or skips & notifies if a session is already active.
 */
export function checkAndRunDueSchedules(now = Date.now()): Promise<void> {
  return enqueueScheduleTask(async () => {
    if (!(await hasAcceptedConsent())) {
      return;
    }

    const [schedules, triggeredList] = await Promise.all([
      getSchedules(),
      getTriggeredOccurrences(),
    ]);
    const triggered = new Set(triggeredList);

    for (const schedule of schedules) {
      const occurrence = findActiveOccurrence(schedule, now, triggered);
      if (!occurrence) {
        continue;
      }

      await markOccurrenceTriggered(occurrence.occurrenceKey);
      triggered.add(occurrence.occurrenceKey);

      const existingSession = await getActiveSession();
      if (existingSession) {
        notifySchedule(
          'dd-schedule-skip',
          'Scheduled session skipped',
          `Skipped "${schedule.goalName}" because another focus session is already active.`,
        );
        continue;
      }

      await startNewSession(schedule.goalName, occurrence.remainingMinutes, now, schedule.goalId);
      notifySchedule(
        'dd-schedule-start',
        'Scheduled focus started',
        `Focusing on "${schedule.goalName}" for ${occurrence.remainingMinutes} min.`,
      );
    }
  });
}

/**
 * Handles a fired schedule alarm and schedules its next occurrence.
 */
export async function handleScheduleAlarm(alarmName: string, now = Date.now()): Promise<boolean> {
  if (!alarmName.startsWith(SCHEDULE_ALARM_PREFIX)) {
    return false;
  }

  await checkAndRunDueSchedules(now);
  await syncScheduleAlarms(now);
  return true;
}
