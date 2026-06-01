import { describe, it, expect } from "vitest";
import { notificationText } from "../../src/services/notify";
import { ChangeEvent } from "../../src/core/types";

const base = { issueKey: "A-1", summary: "修复登录", set: "assigned" as const, timestamp: "t" };

describe("notificationText", () => {
  it("NEW_ASSIGNED", () => {
    const t = notificationText({ ...base, type: "NEW_ASSIGNED" } as ChangeEvent);
    expect(t.title).toContain("新分配");
    expect(t.body).toContain("A-1");
    expect(t.body).toContain("修复登录");
  });
  it("STATUS_CHANGED 含 from→to", () => {
    const t = notificationText({ ...base, type: "STATUS_CHANGED", from: "To Do", to: "Done" } as ChangeEvent);
    expect(t.title).toContain("A-1");
    expect(t.body).toContain("To Do");
    expect(t.body).toContain("Done");
  });
  it("REASSIGNED_AWAY", () => {
    const t = notificationText({ ...base, type: "REASSIGNED_AWAY" } as ChangeEvent);
    expect(t.title).toContain("转出");
  });
});
