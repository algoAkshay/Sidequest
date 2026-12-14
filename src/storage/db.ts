import Dexie, { type Table } from 'dexie';
import type { FinishedSession } from '@/core/session';
import type { SegmentRecord } from '@/core/tracking';

export type EventType = 'reminder' | 'block' | 'break' | 'override';

export interface EventRecord {
  id: string;
  sessionId: string;
  type: EventType;
  time: number;
}

class DisciplineDatabase extends Dexie {
  segments!: Table<SegmentRecord, string>;
  sessions!: Table<FinishedSession, string>;
  events!: Table<EventRecord, string>;

  constructor() {
    super('digital-discipline');
    this.version(1).stores({
      segments: 'id, sessionId, domain, start, end, category',
      sessions: 'id, start, end, completed',
      events: 'id, sessionId, type, time',
    });
  }
}

export const db = new DisciplineDatabase();
