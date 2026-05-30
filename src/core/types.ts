export type IssueSet = "assigned" | "watching" | "reported";

export interface Issue {
  key: string;
  summary: string;
  status: string;
  assigneeAccountId: string | null;
  reporterAccountId: string | null;
  priority: string | null;
  updated: string;
  sets: IssueSet[];
}

export interface Snapshot {
  issues: Record<string, Issue>;
  lastSuccessfulPollAt: string | null;
}

export type EventType = "NEW_ASSIGNED" | "STATUS_CHANGED" | "REASSIGNED_AWAY";

export interface ChangeEvent {
  type: EventType;
  issueKey: string;
  summary: string;
  from?: string;
  to?: string;
  set: IssueSet;
  timestamp: string;
}

export interface NotifyConfig {
  newAssigned: boolean;
  statusChanged: boolean;
  reassignedAway: boolean;
}

export interface Config {
  siteUrl: string;
  email: string;
  pollIntervalActiveMs: number;
  pollIntervalBackgroundMs: number;
  pollIntervalIdleMs: number;
  notify: NotifyConfig;
  startAtLogin: boolean;
  lastPollAt: string | null;
}

export const DEFAULT_CONFIG: Omit<Config, "siteUrl" | "email"> = {
  pollIntervalActiveMs: 15_000,
  pollIntervalBackgroundMs: 30_000,
  pollIntervalIdleMs: 180_000,
  notify: { newAssigned: true, statusChanged: true, reassignedAway: true },
  startAtLogin: false,
  lastPollAt: null
};
