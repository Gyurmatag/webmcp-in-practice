import type { AbsenceReason, ISODate, JobStatus, Priority, Region, Skill } from './calendar';

/** Shapes the API returns. The UI renders them and the tools return them to agents unchanged. */
export interface Technician {
  id: string;
  label: string;
  region: Region;
  skills: Skill[];
}

export interface Job {
  id: string;
  num: number;
  title: string;
  skill: Skill;
  region: Region;
  hours: number;
  priority: Priority;
  status: JobStatus;
  customer: string;
  note: string;
  due_date: ISODate;
  technician_id: string | null;
  date: ISODate | null;
  start_hour: number | null;
  cancel_reason: string | null;
}

export interface Absence {
  technician_id: string;
  date: ISODate;
  reason: AbsenceReason;
}

export interface Slot {
  technician: string;
  name: string;
  region: Region;
  date: ISODate;
  day: string;
  from: string;
  to: string;
}

export interface FreeSlots {
  job?: string;
  skill: Skill;
  hours: number;
  when: string;
  slots: Slot[];
  more?: number;
  hint: string;
}

export interface Proposal {
  proposal: string;
  status: 'open' | 'applied' | 'rejected' | 'superseded';
  kind: 'assign' | 'reschedule';
  change: string;
  job: string;
  title: string;
  technician: string;
  date: ISODate;
  start: string;
  end: string;
  from?: { technician: string; date: ISODate; start: string; end: string };
  hash: string;
  created_by: 'assistant' | 'dispatcher';
}

export interface ProposalResult extends Proposal {
  next: string;
}
