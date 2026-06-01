import { describe, it, expect, vi } from "vitest";
import { JiraClient, JiraError } from "../../src/jira/client";

function res(status: number, body: any, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
    text: async () => JSON.stringify(body)
  } as any;
}

function client(fetchFn: any) {
  return new JiraClient({ siteUrl: "https://x.atlassian.net", email: "e@x.com", token: "t", fetchFn });
}

describe("JiraClient", () => {
  it("myself 返回 accountId", async () => {
    const c = client(vi.fn().mockResolvedValue(res(200, { accountId: "acc-1" })));
    expect((await c.myself()).accountId).toBe("acc-1");
  });

  it("Basic Auth 头正确", async () => {
    const fetchFn = vi.fn().mockResolvedValue(res(200, { accountId: "a" }));
    await client(fetchFn).myself();
    const headers = fetchFn.mock.calls[0][1].headers;
    expect(headers["Authorization"]).toBe("Basic " + Buffer.from("e@x.com:t").toString("base64"));
  });

  it("searchIssues 跨 nextPageToken 翻页聚合", async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(res(200, { issues: [{ key: "A-1" }], nextPageToken: "p2", isLast: false }))
      .mockResolvedValueOnce(res(200, { issues: [{ key: "A-2" }], isLast: true }));
    const issues = await client(fetchFn).searchIssues("jql", ["summary"]);
    expect(issues.map((i: any) => i.key)).toEqual(["A-1", "A-2"]);
  });

  it("401 归类为 auth 错误", async () => {
    const c = client(vi.fn().mockResolvedValue(res(401, {})));
    await expect(c.myself()).rejects.toBeInstanceOf(JiraError);
    await expect(c.myself()).rejects.toMatchObject({ kind: "auth" });
  });

  it("429 归类为 rateLimit 并解析 Retry-After", async () => {
    const c = client(vi.fn().mockResolvedValue(res(429, {}, { "retry-after": "30" })));
    await expect(c.myself()).rejects.toMatchObject({ kind: "rateLimit", retryAfterMs: 30000 });
  });

  it("fetch 抛错归类为 network", async () => {
    const c = client(vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    await expect(c.myself()).rejects.toMatchObject({ kind: "network" });
  });

  it("getTransitions 解析 id/name/toStatus", async () => {
    const c = client(vi.fn().mockResolvedValue(res(200, {
      transitions: [{ id: "11", name: "开始", to: { name: "In Progress" } }]
    })));
    expect(await c.getTransitions("A-1")).toEqual([{ id: "11", name: "开始", toStatus: "In Progress" }]);
  });

  it("transition 发 POST 到正确路径", async () => {
    const fetchFn = vi.fn().mockResolvedValue(res(204, {}));
    await client(fetchFn).transition("A-1", "11");
    const [url, opts] = fetchFn.mock.calls[0];
    expect(url).toContain("/rest/api/3/issue/A-1/transitions");
    expect(opts.method).toBe("POST");
    expect(JSON.parse(opts.body)).toEqual({ transition: { id: "11" } });
  });
});
