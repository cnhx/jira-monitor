import { describe, it, expect } from "vitest";
import { diff } from "../../src/core/differ";
import { Issue, Snapshot, NotifyConfig } from "../../src/core/types";

const ME = "acc-me";
const ALL_ON: NotifyConfig = { newAssigned: true, statusChanged: true, reassignedAway: true };
const NOW = "2026-05-29T00:00:00.000Z";

function issue(p: Partial<Issue> & { key: string }): Issue {
  return {
    summary: "s", status: "To Do", assigneeAccountId: ME, reporterAccountId: null,
    priority: null, updated: NOW, sets: ["assigned"], ...p
  };
}
function snap(issues: Issue[], last: string | null): Snapshot {
  return { issues: Object.fromEntries(issues.map(i => [i.key, i])), lastSuccessfulPollAt: last };
}

describe("diff", () => {
  it("首次运行只建基线、不发事件", () => {
    const r = diff({ previous: snap([], null), current: [issue({ key: "A-1" })], myAccountId: ME, notify: ALL_ON, now: NOW });
    expect(r.events).toEqual([]);
    expect(r.nextSnapshot.issues["A-1"]).toBeDefined();
    expect(r.nextSnapshot.lastSuccessfulPollAt).toBe(NOW);
  });

  it("新分配给我 → NEW_ASSIGNED", () => {
    const r = diff({ previous: snap([], NOW), current: [issue({ key: "A-1" })], myAccountId: ME, notify: ALL_ON, now: NOW });
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ type: "NEW_ASSIGNED", issueKey: "A-1" });
  });

  it("新出现但只是 watch/reporter → 静默入快照", () => {
    const cur = issue({ key: "A-2", assigneeAccountId: "other", sets: ["watching"] });
    const r = diff({ previous: snap([], NOW), current: [cur], myAccountId: ME, notify: ALL_ON, now: NOW });
    expect(r.events).toEqual([]);
    expect(r.nextSnapshot.issues["A-2"]).toBeDefined();
  });

  it("状态变更 → STATUS_CHANGED 带 from→to", () => {
    const prev = issue({ key: "A-1", status: "To Do" });
    const cur = issue({ key: "A-1", status: "In Progress" });
    const r = diff({ previous: snap([prev], NOW), current: [cur], myAccountId: ME, notify: ALL_ON, now: NOW });
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ type: "STATUS_CHANGED", issueKey: "A-1", from: "To Do", to: "In Progress" });
  });

  it("分配从我变走（仍在结果集，因 watch）→ REASSIGNED_AWAY", () => {
    const prev = issue({ key: "A-1", assigneeAccountId: ME, sets: ["assigned"] });
    const cur = issue({ key: "A-1", assigneeAccountId: "other", sets: ["watching"] });
    const r = diff({ previous: snap([prev], NOW), current: [cur], myAccountId: ME, notify: ALL_ON, now: NOW });
    expect(r.events.map(e => e.type)).toContain("REASSIGNED_AWAY");
  });

  it("分配走且掉出结果集（不再 watch/reporter）→ REASSIGNED_AWAY 且移除", () => {
    const prev = issue({ key: "A-1", assigneeAccountId: ME, sets: ["assigned"] });
    const r = diff({ previous: snap([prev], NOW), current: [], myAccountId: ME, notify: ALL_ON, now: NOW });
    expect(r.events).toHaveLength(1);
    expect(r.events[0].type).toBe("REASSIGNED_AWAY");
    expect(r.nextSnapshot.issues["A-1"]).toBeUndefined();
  });

  it("掉出结果集但原本非我分配 → 静默移除", () => {
    const prev = issue({ key: "A-1", assigneeAccountId: "other", sets: ["watching"] });
    const r = diff({ previous: snap([prev], NOW), current: [], myAccountId: ME, notify: ALL_ON, now: NOW });
    expect(r.events).toEqual([]);
    expect(r.nextSnapshot.issues["A-1"]).toBeUndefined();
  });

  it("通知开关关闭时不发对应事件", () => {
    const prev = issue({ key: "A-1", status: "To Do" });
    const cur = issue({ key: "A-1", status: "Done" });
    const r = diff({ previous: snap([prev], NOW), current: [cur], myAccountId: ME, notify: { ...ALL_ON, statusChanged: false }, now: NOW });
    expect(r.events).toEqual([]);
  });
});
