import { Issue, IssueSet } from "../core/types";

export const MONITOR_JQL =
  "(assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser()) ORDER BY updated DESC";

export const ISSUE_FIELDS = ["summary", "status", "assignee", "reporter", "priority", "updated", "watches"];

export function parseIssue(rawIssue: any, myAccountId: string): Issue {
  const f = rawIssue.fields ?? {};
  const assigneeAccountId = f.assignee?.accountId ?? null;
  const reporterAccountId = f.reporter?.accountId ?? null;
  const isWatching = f.watches?.isWatching === true;

  const sets: IssueSet[] = [];
  if (assigneeAccountId === myAccountId) sets.push("assigned");
  if (isWatching) sets.push("watching");
  if (reporterAccountId === myAccountId) sets.push("reported");

  return {
    key: rawIssue.key,
    summary: f.summary ?? "",
    status: f.status?.name ?? "Unknown",
    assigneeAccountId,
    reporterAccountId,
    priority: f.priority?.name ?? null,
    updated: f.updated ?? "",
    sets
  };
}
