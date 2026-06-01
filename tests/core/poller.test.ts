import { describe, it, expect, vi } from "vitest";
import { intervalForMode, Poller } from "../../src/core/poller";
import { Config, DEFAULT_CONFIG, Snapshot } from "../../src/core/types";

const CONFIG: Config = { siteUrl: "https://x", email: "e", ...DEFAULT_CONFIG };
const ME = "acc-me";

describe("intervalForMode", () => {
  it("active/background/idle 选不同间隔", () => {
    expect(intervalForMode("active", CONFIG, 0)).toBe(15000);
    expect(intervalForMode("background", CONFIG, 0)).toBe(30000);
    expect(intervalForMode("idle", CONFIG, 0)).toBe(180000);
  });
  it("backoff 优先于 mode 间隔", () => {
    expect(intervalForMode("active", CONFIG, 60000)).toBe(60000);
  });
});

describe("Poller.pollOnce", () => {
  function makeDeps(over: any = {}) {
    let snapshot: Snapshot = { issues: {}, lastSuccessfulPollAt: "seed" };
    return {
      client: { searchIssues: vi.fn().mockResolvedValue([]) },
      getConfig: () => CONFIG,
      myAccountId: ME,
      loadSnapshot: () => snapshot,
      saveSnapshot: vi.fn((s: Snapshot) => { snapshot = s; }),
      emit: vi.fn(),
      onState: vi.fn(),
      now: () => "2026-05-29T00:00:00.000Z",
      ...over
    };
  }

  it("成功轮询 → 解析 diff 发事件并落盘", async () => {
    const deps = makeDeps({
      client: { searchIssues: vi.fn().mockResolvedValue([{ key: "A-1", fields: { summary: "s", status: { name: "To Do" }, assignee: { accountId: ME }, reporter: {}, updated: "u", watches: { isWatching: false } } }]) }
    });
    const p = new Poller(deps as any);
    const r = await p.pollOnce();
    expect(r.ok).toBe(true);
    expect(deps.emit).toHaveBeenCalled();
    expect(deps.saveSnapshot).toHaveBeenCalled();
    expect(deps.onState).toHaveBeenCalledWith({ kind: "ok" });
  });

  it("client 抛 network 错 → 不落盘不发事件、上报 offline", async () => {
    const err = Object.assign(new Error("net"), { kind: "network" });
    const deps = makeDeps({ client: { searchIssues: vi.fn().mockRejectedValue(err) } });
    const p = new Poller(deps as any);
    const r = await p.pollOnce();
    expect(r.ok).toBe(false);
    expect(deps.emit).not.toHaveBeenCalled();
    expect(deps.saveSnapshot).not.toHaveBeenCalled();
    expect(deps.onState).toHaveBeenCalledWith(expect.objectContaining({ kind: "offline" }));
  });

  it("429 错 → 返回 retryAfterMs 作为 backoff", async () => {
    const err = Object.assign(new Error("rl"), { kind: "rateLimit", retryAfterMs: 30000 });
    const deps = makeDeps({ client: { searchIssues: vi.fn().mockRejectedValue(err) } });
    const p = new Poller(deps as any);
    const r = await p.pollOnce();
    expect(r.backoffMs).toBe(30000);
  });
});
