import { Issue, Snapshot, ChangeEvent, NotifyConfig, IssueSet } from "./types";

export interface DiffInput {
  previous: Snapshot;
  current: Issue[];
  myAccountId: string;
  notify: NotifyConfig;
  now: string;
}
export interface DiffResult {
  events: ChangeEvent[];
  nextSnapshot: Snapshot;
}

function isMine(i: Issue, me: string): boolean {
  return i.assigneeAccountId === me;
}
function primarySet(i: Issue): IssueSet {
  if (i.sets.includes("assigned")) return "assigned";
  if (i.sets.includes("watching")) return "watching";
  return "reported";
}

export function diff(input: DiffInput): DiffResult {
  const { previous, current, myAccountId: me, notify, now } = input;
  const events: ChangeEvent[] = [];
  const firstRun = previous.lastSuccessfulPollAt === null;
  const curByKey = new Map(current.map(i => [i.key, i]));

  if (!firstRun) {
    for (const cur of current) {
      const prev = previous.issues[cur.key];
      if (!prev) {
        if (isMine(cur, me) && notify.newAssigned)
          events.push({ type: "NEW_ASSIGNED", issueKey: cur.key, summary: cur.summary, set: "assigned", timestamp: now });
        continue;
      }
      if (prev.status !== cur.status && notify.statusChanged)
        events.push({ type: "STATUS_CHANGED", issueKey: cur.key, summary: cur.summary, from: prev.status, to: cur.status, set: primarySet(cur), timestamp: now });
      if (isMine(prev, me) && !isMine(cur, me) && notify.reassignedAway)
        events.push({ type: "REASSIGNED_AWAY", issueKey: cur.key, summary: cur.summary, set: "assigned", timestamp: now });
    }
    for (const key of Object.keys(previous.issues)) {
      if (curByKey.has(key)) continue;
      const prev = previous.issues[key];
      if (isMine(prev, me) && notify.reassignedAway)
        events.push({ type: "REASSIGNED_AWAY", issueKey: key, summary: prev.summary, set: "assigned", timestamp: now });
    }
  }

  const nextSnapshot: Snapshot = {
    issues: Object.fromEntries(current.map(i => [i.key, i])),
    lastSuccessfulPollAt: now
  };
  return { events, nextSnapshot };
}
