import { describe, it, expect } from "vitest";
import { MONITOR_JQL, ISSUE_FIELDS, parseIssue } from "../../src/jira/queries";

const ME = "acc-me";
function raw(over: any = {}) {
  return {
    key: "A-1",
    fields: {
      summary: "标题",
      status: { name: "In Progress" },
      assignee: { accountId: ME },
      reporter: { accountId: "acc-other" },
      priority: { name: "High" },
      updated: "2026-05-29T01:00:00.000Z",
      watches: { isWatching: false },
      ...over
    }
  };
}

describe("queries", () => {
  it("JQL 覆盖 assignee/watcher/reporter 三类", () => {
    expect(MONITOR_JQL).toContain("assignee = currentUser()");
    expect(MONITOR_JQL).toContain("watcher = currentUser()");
    expect(MONITOR_JQL).toContain("reporter = currentUser()");
  });

  it("字段集包含 watches", () => {
    expect(ISSUE_FIELDS).toContain("watches");
  });

  it("解析 assignee=我 → sets 含 assigned", () => {
    const i = parseIssue(raw(), ME);
    expect(i.key).toBe("A-1");
    expect(i.status).toBe("In Progress");
    expect(i.assigneeAccountId).toBe(ME);
    expect(i.sets).toContain("assigned");
  });

  it("isWatching=true → sets 含 watching", () => {
    const i = parseIssue(raw({ watches: { isWatching: true }, assignee: null }), ME);
    expect(i.sets).toContain("watching");
    expect(i.assigneeAccountId).toBeNull();
  });

  it("reporter=我 → sets 含 reported", () => {
    const i = parseIssue(raw({ reporter: { accountId: ME }, assignee: null }), ME);
    expect(i.sets).toContain("reported");
  });

  it("可同时属于多个 set", () => {
    const i = parseIssue(raw({ reporter: { accountId: ME }, watches: { isWatching: true } }), ME);
    expect(i.sets.sort()).toEqual(["assigned", "reported", "watching"]);
  });
});
