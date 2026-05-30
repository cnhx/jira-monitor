# JIRA Monitor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 常驻 macOS 菜单栏，轮询检测 JIRA Cloud 上与当前用户相关的单子，状态/分配变化时弹桌面通知，并支持在菜单内流转单子状态。

**Architecture:** Electron 双进程。主进程跑自适应轮询调度 + JIRA REST 客户端 + 纯函数检测内核（differ）+ 本地快照持久化 + 桌面通知 + keychain；渲染进程是菜单栏下拉面板（单子列表、状态流转、设置）。检测核心是无副作用纯函数，单测全覆盖。

**Tech Stack:** Electron, TypeScript, electron-vite（构建）, vitest（测试）, electron-store（持久化）, electron-builder（打包）。HTTP 用 Node 内置 fetch；keychain/通知/托盘/idle/开机自启用 Electron 内置 API。JIRA 用新版 `/rest/api/3/search/jql` 搜索端点。

参考设计：`docs/superpowers/specs/2026-05-29-jira-monitor-design.md`

---

## 文件结构

```
package.json                  # 脚本与依赖
tsconfig.json                 # TS 配置
electron.vite.config.ts       # electron-vite 构建配置（main/preload/renderer）
vitest.config.ts              # 单测配置
src/
  main/
    index.ts                  # 主进程入口：tray + window + IPC + poller 接线
    tray.ts                   # 托盘图标、角标、下拉窗定位
    ipc.ts                    # ipcMain handler 注册
  core/
    types.ts                  # 全局类型
    differ.ts                 # 纯函数检测内核
    poller.ts                 # 自适应轮询调度 + 单轮编排
    snapshot.ts               # 快照持久化（electron-store）
    config.ts                 # 配置持久化（electron-store）
  jira/
    client.ts                 # REST 封装 + 鉴权 + 错误归类
    queries.ts                # JQL + 返回解析为内部模型
  services/
    secrets.ts                # token 的 safeStorage 加密存取
    notify.ts                 # 事件 → 桌面通知
  preload/
    index.ts                  # contextBridge 暴露 IPC API
    api.d.ts                  # 渲染进程可见的 window.api 类型
  renderer/
    index.html
    main.ts                   # UI 入口：路由 onboarding/列表/设置
    list.ts                   # 单子列表渲染 + 状态流转交互
    settings.ts               # 设置页
    onboarding.ts             # 首次连接引导
    styles.css
tests/
  core/differ.test.ts
  jira/queries.test.ts
  jira/client.test.ts
  core/poller.test.ts
  services/notify.test.ts
resources/
  trayTemplate.png            # 托盘图标（占位由 Task 1 生成）
```

---

## Task 1: 项目脚手架与最小可启动 Electron

**Files:**
- Create: `package.json`, `tsconfig.json`, `electron.vite.config.ts`, `vitest.config.ts`
- Create: `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/main.ts`
- Create: `resources/trayTemplate.png`

> ⚠️ 本任务需要 `npm install`。执行前向用户确认依赖清单：
> 生产依赖：`electron-store`
> 开发依赖：`electron`, `typescript`, `electron-vite`, `vite`, `vitest`, `electron-builder`, `@types/node`

- [ ] **Step 1: 写 package.json**

```json
{
  "name": "jira-monitor",
  "version": "0.1.0",
  "description": "macOS 菜单栏 JIRA 单子监控",
  "main": "out/main/index.js",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "start": "electron-vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit",
    "package": "electron-vite build && electron-builder --mac"
  },
  "build": {
    "appId": "com.bhua.jira-monitor",
    "files": ["out/**/*", "resources/**/*"],
    "mac": { "category": "public.app-category.developer-tools" }
  }
}
```

- [ ] **Step 2: 写 tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "noUnusedLocals": true,
    "outDir": "out",
    "types": ["node"]
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 3: 写 electron.vite.config.ts**

```ts
import { defineConfig } from "electron-vite";
import { resolve } from "path";

export default defineConfig({
  main: { build: { rollupOptions: { input: resolve(__dirname, "src/main/index.ts") } } },
  preload: { build: { rollupOptions: { input: resolve(__dirname, "src/preload/index.ts") } } },
  renderer: {
    root: "src/renderer",
    build: { rollupOptions: { input: resolve(__dirname, "src/renderer/index.html") } }
  }
});
```

- [ ] **Step 4: 写 vitest.config.ts**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["tests/**/*.test.ts"] }
});
```

- [ ] **Step 5: 生成托盘图标占位**

Run:
```bash
mkdir -p resources && printf '\x89PNG\r\n\x1a\n' > /dev/null; node -e "const z=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAHElEQVR42mNkYPhfz0BHwDiqgQGsgYGBgQEAFooD/0bp2HwAAAAASUVORK5CYII=','base64');require('fs').writeFileSync('resources/trayTemplate.png',z)"
```
Expected: 生成 16x16 的 `resources/trayTemplate.png`（macOS template 图标，文件名以 Template 结尾时系统自动适配明暗）。注意文件实际命名为 `trayTemplate.png`，`Template` 后缀触发 macOS 自动反色。

- [ ] **Step 6: 写最小主进程 src/main/index.ts**

```ts
import { app, Tray, BrowserWindow, nativeImage } from "electron";
import { join } from "path";

let tray: Tray | null = null;

app.whenReady().then(() => {
  const icon = nativeImage.createFromPath(join(__dirname, "../../resources/trayTemplate.png"));
  tray = new Tray(icon);
  tray.setToolTip("JIRA Monitor");

  const win = new BrowserWindow({
    width: 380, height: 480, show: false, frame: false, resizable: false,
    webPreferences: { preload: join(__dirname, "../preload/index.js") }
  });
  if (process.env["ELECTRON_RENDERER_URL"]) win.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  else win.loadFile(join(__dirname, "../renderer/index.html"));

  tray.on("click", () => (win.isVisible() ? win.hide() : win.show()));
});

// 菜单栏 app 不在 dock，关闭所有窗口不退出
app.on("window-all-closed", (e: Electron.Event) => e.preventDefault());
if (process.platform === "darwin") app.dock?.hide();
```

- [ ] **Step 7: 写 preload 占位 src/preload/index.ts**

```ts
import { contextBridge } from "electron";
contextBridge.exposeInMainWorld("api", {});
```

- [ ] **Step 8: 写 renderer 占位**

`src/renderer/index.html`:
```html
<!doctype html>
<html><head><meta charset="utf-8" /><title>JIRA Monitor</title></head>
<body><div id="app">JIRA Monitor</div><script type="module" src="./main.ts"></script></body></html>
```

`src/renderer/main.ts`:
```ts
document.getElementById("app")!.textContent = "JIRA Monitor 启动中…";
```

- [ ] **Step 9: 安装依赖并验证启动**（需用户先确认依赖清单）

Run:
```bash
npm install
npm install -D electron typescript electron-vite vite vitest electron-builder @types/node
npm install electron-store
npm run dev
```
Expected: 菜单栏出现图标，点击弹出 380x480 小窗显示「JIRA Monitor 启动中…」，dock 无图标。

- [ ] **Step 10: 提交**

```bash
git add -A && git commit -m "feat: Electron 菜单栏脚手架与最小可启动 app"
```

---

## Task 2: 核心类型定义

**Files:**
- Create: `src/core/types.ts`

- [ ] **Step 1: 写 types.ts**

```ts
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
```

- [ ] **Step 2: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 3: 提交**

```bash
git add -A && git commit -m "feat: 核心类型定义"
```

---

## Task 3: 检测内核 differ（纯函数·TDD）

**Files:**
- Create: `src/core/differ.ts`
- Test: `tests/core/differ.test.ts`

- [ ] **Step 1: 写失败测试 tests/core/differ.test.ts**

```ts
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
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npx vitest run tests/core/differ.test.ts`
Expected: FAIL，提示 `diff` 未定义。

- [ ] **Step 3: 实现 src/core/differ.ts**

```ts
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
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `npx vitest run tests/core/differ.test.ts`
Expected: 8 passed。

- [ ] **Step 5: 提交**

```bash
git add -A && git commit -m "feat: 检测内核 differ 纯函数 + 单测"
```

---

## Task 4: JQL 与返回解析（TDD）

**Files:**
- Create: `src/jira/queries.ts`
- Test: `tests/jira/queries.test.ts`

- [ ] **Step 1: 写失败测试 tests/jira/queries.test.ts**

```ts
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
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npx vitest run tests/jira/queries.test.ts`
Expected: FAIL，`parseIssue` 未定义。

- [ ] **Step 3: 实现 src/jira/queries.ts**

```ts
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
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `npx vitest run tests/jira/queries.test.ts`
Expected: 6 passed。

- [ ] **Step 5: 提交**

```bash
git add -A && git commit -m "feat: JQL 构造与返回解析 + 单测"
```

---

## Task 5: JIRA REST 客户端（TDD，含错误归类）

**Files:**
- Create: `src/jira/client.ts`
- Test: `tests/jira/client.test.ts`

注意：搜索用新版端点 `POST /rest/api/3/search/jql`，分页用 `nextPageToken`，旧 `/search` 已下线。

- [ ] **Step 1: 写失败测试 tests/jira/client.test.ts**

```ts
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
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npx vitest run tests/jira/client.test.ts`
Expected: FAIL，`JiraClient` 未定义。

- [ ] **Step 3: 实现 src/jira/client.ts**

```ts
export type JiraErrorKind = "auth" | "rateLimit" | "network" | "http";

export class JiraError extends Error {
  kind: JiraErrorKind;
  status?: number;
  retryAfterMs?: number;
  constructor(kind: JiraErrorKind, message: string, status?: number, retryAfterMs?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

type FetchFn = (url: string, init: any) => Promise<any>;

export interface JiraClientOptions {
  siteUrl: string;
  email: string;
  token: string;
  fetchFn?: FetchFn;
}

export class JiraClient {
  private base: string;
  private authHeader: string;
  private fetchFn: FetchFn;

  constructor(o: JiraClientOptions) {
    this.base = o.siteUrl.replace(/\/+$/, "");
    this.authHeader = "Basic " + Buffer.from(`${o.email}:${o.token}`).toString("base64");
    this.fetchFn = o.fetchFn ?? ((globalThis as any).fetch as FetchFn);
  }

  private async request(path: string, init: any = {}): Promise<any> {
    let resp: any;
    try {
      resp = await this.fetchFn(this.base + path, {
        ...init,
        headers: {
          Authorization: this.authHeader,
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(init.headers ?? {})
        }
      });
    } catch (e: any) {
      throw new JiraError("network", e?.message ?? "network error");
    }
    if (resp.ok) {
      if (resp.status === 204) return null;
      return resp.json();
    }
    if (resp.status === 401 || resp.status === 403)
      throw new JiraError("auth", "鉴权失败", resp.status);
    if (resp.status === 429) {
      const ra = Number(resp.headers.get("Retry-After") ?? "60");
      throw new JiraError("rateLimit", "限流", 429, ra * 1000);
    }
    throw new JiraError("http", `HTTP ${resp.status}`, resp.status);
  }

  async myself(): Promise<{ accountId: string }> {
    const d = await this.request("/rest/api/3/myself");
    return { accountId: d.accountId };
  }

  async searchIssues(jql: string, fields: string[]): Promise<any[]> {
    const all: any[] = [];
    let nextPageToken: string | undefined;
    do {
      const body: any = { jql, fields, maxResults: 100 };
      if (nextPageToken) body.nextPageToken = nextPageToken;
      const d = await this.request("/rest/api/3/search/jql", { method: "POST", body: JSON.stringify(body) });
      all.push(...(d.issues ?? []));
      nextPageToken = d.isLast ? undefined : d.nextPageToken;
    } while (nextPageToken);
    return all;
  }

  async getTransitions(key: string): Promise<{ id: string; name: string; toStatus: string }[]> {
    const d = await this.request(`/rest/api/3/issue/${key}/transitions`);
    return (d.transitions ?? []).map((t: any) => ({ id: t.id, name: t.name, toStatus: t.to?.name ?? "" }));
  }

  async transition(key: string, transitionId: string): Promise<void> {
    await this.request(`/rest/api/3/issue/${key}/transitions`, {
      method: "POST",
      body: JSON.stringify({ transition: { id: transitionId } })
    });
  }
}
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `npx vitest run tests/jira/client.test.ts`
Expected: 8 passed。

- [ ] **Step 5: 提交**

```bash
git add -A && git commit -m "feat: JIRA REST 客户端 + 错误归类 + 单测"
```

---

## Task 6: token 的 keychain 存取（safeStorage）

**Files:**
- Create: `src/services/secrets.ts`

说明：`safeStorage` 把明文加密为 buffer，密文 base64 存进 electron-store；不依赖原生模块。无法在纯 vitest（无 Electron）下单测，靠 Task 13 手动验证。

- [ ] **Step 1: 实现 src/services/secrets.ts**

```ts
import { safeStorage } from "electron";
import Store from "electron-store";

const store = new Store<{ tokenCipher?: string }>({ name: "secrets" });

export function saveToken(plain: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("系统加密不可用，无法安全存储 token");
  store.set("tokenCipher", safeStorage.encryptString(plain).toString("base64"));
}

export function loadToken(): string | null {
  const c = store.get("tokenCipher");
  if (!c) return null;
  return safeStorage.decryptString(Buffer.from(c, "base64"));
}

export function clearToken(): void {
  store.delete("tokenCipher");
}
```

- [ ] **Step 2: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 3: 提交**

```bash
git add -A && git commit -m "feat: token 的 safeStorage 加密存取"
```

---

## Task 7: 快照与配置持久化

**Files:**
- Create: `src/core/snapshot.ts`, `src/core/config.ts`

- [ ] **Step 1: 实现 src/core/snapshot.ts**

```ts
import Store from "electron-store";
import { Snapshot } from "./types";

const store = new Store<{ snapshot: Snapshot }>({ name: "snapshot" });
const EMPTY: Snapshot = { issues: {}, lastSuccessfulPollAt: null };

export function loadSnapshot(): Snapshot {
  return store.get("snapshot", EMPTY);
}
export function saveSnapshot(s: Snapshot): void {
  store.set("snapshot", s);
}
```

- [ ] **Step 2: 实现 src/core/config.ts**

```ts
import Store from "electron-store";
import { Config, DEFAULT_CONFIG } from "./types";

const store = new Store<{ config: Partial<Config> }>({ name: "config" });

export function loadConfig(): Config {
  const saved = store.get("config", {});
  return { siteUrl: "", email: "", ...DEFAULT_CONFIG, ...saved } as Config;
}
export function saveConfig(patch: Partial<Config>): Config {
  const next = { ...loadConfig(), ...patch };
  store.set("config", next);
  return next;
}
export function isConfigured(): boolean {
  const c = loadConfig();
  return Boolean(c.siteUrl && c.email);
}
```

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 4: 提交**

```bash
git add -A && git commit -m "feat: 快照与配置持久化"
```

---

## Task 8: 桌面通知（事件 → 文案，TDD 文案映射）

**Files:**
- Create: `src/services/notify.ts`
- Test: `tests/services/notify.test.ts`

- [ ] **Step 1: 写失败测试 tests/services/notify.test.ts**

```ts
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
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npx vitest run tests/services/notify.test.ts`
Expected: FAIL，`notificationText` 未定义。

- [ ] **Step 3: 实现 src/services/notify.ts**

```ts
import { Notification } from "electron";
import { ChangeEvent } from "../core/types";

export function notificationText(e: ChangeEvent): { title: string; body: string } {
  switch (e.type) {
    case "NEW_ASSIGNED":
      return { title: "新分配给你的单", body: `${e.issueKey} ${e.summary}` };
    case "STATUS_CHANGED":
      return { title: `${e.issueKey} 状态变更`, body: `${e.summary}\n${e.from} → ${e.to}` };
    case "REASSIGNED_AWAY":
      return { title: `${e.issueKey} 已转出`, body: e.summary };
  }
}

export function notify(e: ChangeEvent, onClick: (key: string) => void): void {
  const { title, body } = notificationText(e);
  const n = new Notification({ title, body });
  n.on("click", () => onClick(e.issueKey));
  n.show();
}
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `npx vitest run tests/services/notify.test.ts`
Expected: 3 passed。

- [ ] **Step 5: 提交**

```bash
git add -A && git commit -m "feat: 桌面通知文案映射 + 单测"
```

---

## Task 9: 轮询调度 poller（间隔选择纯函数 + 单轮编排，TDD）

**Files:**
- Create: `src/core/poller.ts`
- Test: `tests/core/poller.test.ts`

- [ ] **Step 1: 写失败测试 tests/core/poller.test.ts**

```ts
import { describe, it, expect, vi } from "vitest";
import { intervalForMode, Poller } from "../../src/core/poller";
import { Config, DEFAULT_CONFIG, Issue, Snapshot } from "../../src/core/types";

const CONFIG: Config = { siteUrl: "https://x", email: "e", ...DEFAULT_CONFIG };
const ME = "acc-me";

function issue(key: string, status: string): Issue {
  return { key, summary: "s", status, assigneeAccountId: ME, reporterAccountId: null, priority: null, updated: "u", sets: ["assigned"] };
}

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
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npx vitest run tests/core/poller.test.ts`
Expected: FAIL，`Poller`/`intervalForMode` 未定义。

- [ ] **Step 3: 实现 src/core/poller.ts**

```ts
import { Config, ChangeEvent, Snapshot } from "./types";
import { diff } from "./differ";
import { MONITOR_JQL, ISSUE_FIELDS, parseIssue } from "../jira/queries";

export type PollMode = "active" | "background" | "idle";
export type PollState =
  | { kind: "ok" }
  | { kind: "offline"; message: string }
  | { kind: "auth" }
  | { kind: "rateLimit" };

export function intervalForMode(mode: PollMode, config: Config, backoffMs: number): number {
  if (backoffMs > 0) return backoffMs;
  if (mode === "active") return config.pollIntervalActiveMs;
  if (mode === "idle") return config.pollIntervalIdleMs;
  return config.pollIntervalBackgroundMs;
}

export interface PollerDeps {
  client: { searchIssues(jql: string, fields: string[]): Promise<any[]> };
  getConfig(): Config;
  myAccountId: string;
  loadSnapshot(): Snapshot;
  saveSnapshot(s: Snapshot): void;
  emit(events: ChangeEvent[]): void;
  onState(s: PollState): void;
  now(): string;
}

export interface PollResult { ok: boolean; events: ChangeEvent[]; backoffMs?: number }

export class Poller {
  private mode: PollMode = "background";
  private backoffMs = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;

  constructor(private deps: PollerDeps) {}

  setMode(mode: PollMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (!this.stopped) this.reschedule(0);
  }

  start(): void {
    this.stopped = false;
    this.reschedule(0);
  }
  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private reschedule(delay: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), delay);
  }

  private async tick(): Promise<void> {
    if (this.stopped) return;
    const r = await this.pollOnce();
    this.backoffMs = r.backoffMs ?? 0;
    const next = intervalForMode(this.mode, this.deps.getConfig(), this.backoffMs);
    this.reschedule(next);
  }

  async pollOnce(): Promise<PollResult> {
    const { client, getConfig, myAccountId, loadSnapshot, saveSnapshot, emit, onState, now } = this.deps;
    try {
      const raw = await client.searchIssues(MONITOR_JQL, ISSUE_FIELDS);
      const current = raw.map(r => parseIssue(r, myAccountId));
      const { events, nextSnapshot } = diff({
        previous: loadSnapshot(), current, myAccountId,
        notify: getConfig().notify, now: now()
      });
      saveSnapshot(nextSnapshot);
      if (events.length) emit(events);
      onState({ kind: "ok" });
      return { ok: true, events };
    } catch (e: any) {
      const kind = e?.kind;
      if (kind === "auth") onState({ kind: "auth" });
      else if (kind === "rateLimit") onState({ kind: "rateLimit" });
      else onState({ kind: "offline", message: e?.message ?? "网络错误" });
      const backoffMs = kind === "rateLimit" ? (e.retryAfterMs ?? 60000) : 0;
      return { ok: false, events: [], backoffMs };
    }
  }
}
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `npx vitest run tests/core/poller.test.ts`
Expected: 6 passed。

- [ ] **Step 5: 全量测试 + 类型检查**

Run: `npm test && npm run typecheck`
Expected: 全部 passed，类型无报错。

- [ ] **Step 6: 提交**

```bash
git add -A && git commit -m "feat: 自适应轮询调度 poller + 单测"
```

---

## Task 10: IPC 契约（preload + 类型）

**Files:**
- Create: `src/preload/api.d.ts`
- Modify: `src/preload/index.ts`

- [ ] **Step 1: 写 src/preload/api.d.ts**

```ts
import { Issue, Config } from "../core/types";

export interface Transition { id: string; name: string; toStatus: string }
export type ConnState = "ok" | "offline" | "auth" | "rateLimit" | "unconfigured";

export interface RendererApi {
  getState(): Promise<{ conn: ConnState; issues: Issue[]; config: Config }>;
  saveCredentials(p: { siteUrl: string; email: string; token: string }): Promise<{ ok: boolean; error?: string }>;
  saveConfig(patch: Partial<Config>): Promise<Config>;
  getTransitions(key: string): Promise<Transition[]>;
  applyTransition(key: string, transitionId: string): Promise<{ ok: boolean; error?: string }>;
  openIssue(key: string): Promise<void>;
  refreshNow(): Promise<void>;
  onUpdate(cb: () => void): void;
}

declare global {
  interface Window { api: RendererApi }
}
```

- [ ] **Step 2: 写 src/preload/index.ts**

```ts
import { contextBridge, ipcRenderer } from "electron";
import type { RendererApi } from "./api";

const api: RendererApi = {
  getState: () => ipcRenderer.invoke("getState"),
  saveCredentials: (p) => ipcRenderer.invoke("saveCredentials", p),
  saveConfig: (patch) => ipcRenderer.invoke("saveConfig", patch),
  getTransitions: (key) => ipcRenderer.invoke("getTransitions", key),
  applyTransition: (key, id) => ipcRenderer.invoke("applyTransition", key, id),
  openIssue: (key) => ipcRenderer.invoke("openIssue", key),
  refreshNow: () => ipcRenderer.invoke("refreshNow"),
  onUpdate: (cb) => ipcRenderer.on("update", () => cb())
};

contextBridge.exposeInMainWorld("api", api);
```

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 4: 提交**

```bash
git add -A && git commit -m "feat: IPC 契约与 preload 暴露"
```

---

## Task 11: 主进程接线（tray + window + IPC handler + poller 集成）

**Files:**
- Create: `src/main/tray.ts`, `src/main/ipc.ts`
- Modify: `src/main/index.ts`

- [ ] **Step 1: 写 src/main/tray.ts（托盘 + 下拉窗定位 + 角标）**

```ts
import { Tray, BrowserWindow, nativeImage, screen } from "electron";
import { join } from "path";

export function createTray(win: BrowserWindow): Tray {
  const icon = nativeImage.createFromPath(join(__dirname, "../../resources/trayTemplate.png"));
  const tray = new Tray(icon);
  tray.setToolTip("JIRA Monitor");
  tray.on("click", (_e, bounds) => {
    if (win.isVisible()) { win.hide(); return; }
    const { width } = win.getBounds();
    const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
    let x = Math.round(bounds.x + bounds.width / 2 - width / 2);
    x = Math.max(display.workArea.x, Math.min(x, display.workArea.x + display.workArea.width - width));
    const y = Math.round(bounds.y + bounds.height);
    win.setPosition(x, y, false);
    win.show();
    win.focus();
  });
  return tray;
}

export function setBadge(tray: Tray, count: number): void {
  tray.setTitle(count > 0 ? ` ${count}` : "");
}
```

- [ ] **Step 2: 写 src/main/ipc.ts（IPC handler）**

```ts
import { ipcMain, shell } from "electron";
import { JiraClient } from "../jira/client";
import { loadConfig, saveConfig, isConfigured } from "../core/config";
import { loadSnapshot } from "../core/snapshot";
import { saveToken } from "../services/secrets";
import { Issue } from "../core/types";

export interface IpcContext {
  getClient(): JiraClient | null;
  rebuildClient(): void;
  refreshNow(): Promise<void>;
  getConnState(): string;
}

export function registerIpc(ctx: IpcContext): void {
  ipcMain.handle("getState", () => {
    const snap = loadSnapshot();
    const issues: Issue[] = Object.values(snap.issues);
    return { conn: isConfigured() ? ctx.getConnState() : "unconfigured", issues, config: loadConfig() };
  });

  ipcMain.handle("saveCredentials", async (_e, p: { siteUrl: string; email: string; token: string }) => {
    try {
      const client = new JiraClient({ siteUrl: p.siteUrl, email: p.email, token: p.token });
      await client.myself();
      saveToken(p.token);
      saveConfig({ siteUrl: p.siteUrl, email: p.email });
      ctx.rebuildClient();
      await ctx.refreshNow();
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.kind === "auth" ? "邮箱或 token 无效" : (e?.message ?? "连接失败") };
    }
  });

  ipcMain.handle("saveConfig", (_e, patch) => saveConfig(patch));

  ipcMain.handle("getTransitions", async (_e, key: string) => {
    const c = ctx.getClient();
    return c ? c.getTransitions(key) : [];
  });

  ipcMain.handle("applyTransition", async (_e, key: string, id: string) => {
    const c = ctx.getClient();
    if (!c) return { ok: false, error: "未连接" };
    try { await c.transition(key, id); await ctx.refreshNow(); return { ok: true }; }
    catch (e: any) { return { ok: false, error: e?.message ?? "流转失败" }; }
  });

  ipcMain.handle("openIssue", (_e, key: string) => {
    const { siteUrl } = loadConfig();
    shell.openExternal(`${siteUrl.replace(/\/+$/, "")}/browse/${key}`);
  });

  ipcMain.handle("refreshNow", () => ctx.refreshNow());
}
```

- [ ] **Step 3: 写 src/main/index.ts（总接线）**

```ts
import { app, BrowserWindow, powerMonitor } from "electron";
import { join } from "path";
import { createTray, setBadge } from "./tray";
import { registerIpc, IpcContext } from "./ipc";
import { Poller, PollState } from "../core/poller";
import { JiraClient } from "../jira/client";
import { loadConfig, isConfigured } from "../core/config";
import { loadSnapshot, saveSnapshot } from "../core/snapshot";
import { loadToken } from "../services/secrets";
import { notify } from "../services/notify";
import { ChangeEvent } from "../core/types";

let win: BrowserWindow;
let client: JiraClient | null = null;
let myAccountId = "";
let connState = "offline";
let unread = 0;

function buildClient(): void {
  const cfg = loadConfig();
  const token = loadToken();
  client = token && cfg.siteUrl ? new JiraClient({ siteUrl: cfg.siteUrl, email: cfg.email, token }) : null;
}

app.whenReady().then(async () => {
  if (process.platform === "darwin") app.dock?.hide();

  win = new BrowserWindow({
    width: 380, height: 480, show: false, frame: false, resizable: false, fullscreenable: false,
    webPreferences: { preload: join(__dirname, "../preload/index.js") }
  });
  if (process.env["ELECTRON_RENDERER_URL"]) win.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  else win.loadFile(join(__dirname, "../renderer/index.html"));
  win.on("blur", () => win.hide());

  const tray = createTray(win);
  buildClient();

  if (client) myAccountId = (await client.myself().catch(() => ({ accountId: "" }))).accountId;

  const poller = new Poller({
    client: { searchIssues: (j, f) => (client ? client.searchIssues(j, f) : Promise.reject(Object.assign(new Error("未配置"), { kind: "network" }))) },
    getConfig: loadConfig,
    get myAccountId() { return myAccountId; },
    loadSnapshot, saveSnapshot,
    emit: (events: ChangeEvent[]) => {
      unread += events.length;
      setBadge(tray, unread);
      for (const e of events) notify(e, openInBrowser);
      win.webContents.send("update");
    },
    onState: (s: PollState) => {
      connState = s.kind === "ok" ? "ok" : s.kind;
      win.webContents.send("update");
    },
    now: () => new Date().toISOString()
  });

  win.on("show", () => { unread = 0; setBadge(tray, 0); });

  const ctx: IpcContext = {
    getClient: () => client,
    rebuildClient: async () => { buildClient(); if (client) myAccountId = (await client.myself().catch(() => ({ accountId: "" }))).accountId; },
    refreshNow: () => poller.pollOnce().then(() => { win.webContents.send("update"); }),
    getConnState: () => connState
  };
  registerIpc(ctx);

  // 前台/后台/idle 自适应
  win.on("show", () => poller.setMode("active"));
  win.on("hide", () => poller.setMode("background"));
  setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime() > 300;
    if (!win.isVisible()) poller.setMode(idle ? "idle" : "background");
  }, 30_000);

  if (isConfigured()) poller.start();
});

function openInBrowser(key: string): void {
  const { shell } = require("electron");
  shell.openExternal(`${loadConfig().siteUrl.replace(/\/+$/, "")}/browse/${key}`);
}

app.on("window-all-closed", (e: Electron.Event) => e.preventDefault());
```

- [ ] **Step 4: 类型检查 + 构建**

Run: `npm run typecheck && npm run build`
Expected: 类型无报错，构建产出 `out/`。

- [ ] **Step 5: 手动验证**

Run: `npm run dev`
Expected: 点击托盘图标在图标正下方弹出窗口；窗口失焦自动隐藏；未配置时不报错。

- [ ] **Step 6: 提交**

```bash
git add -A && git commit -m "feat: 主进程接线 tray/window/IPC/poller 集成"
```

---

## Task 12: 渲染进程 UI（onboarding + 列表 + 状态流转 + 设置）

**Files:**
- Create: `src/renderer/onboarding.ts`, `src/renderer/list.ts`, `src/renderer/settings.ts`, `src/renderer/styles.css`
- Modify: `src/renderer/index.html`, `src/renderer/main.ts`

- [ ] **Step 1: 写 src/renderer/index.html**

```html
<!doctype html>
<html lang="zh">
<head>
  <meta charset="utf-8" />
  <title>JIRA Monitor</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <header id="bar"><span id="status"></span><button id="settingsBtn">⚙</button><button id="refreshBtn">↻</button></header>
  <main id="app"></main>
  <script type="module" src="./main.ts"></script>
</body>
</html>
```

- [ ] **Step 2: 写 src/renderer/styles.css**

```css
* { box-sizing: border-box; font-family: -apple-system, system-ui, sans-serif; }
body { margin: 0; font-size: 13px; color: #1f2329; }
#bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #eee; }
#status { flex: 1; font-size: 12px; color: #888; }
#bar button { border: none; background: none; cursor: pointer; font-size: 14px; }
#app { max-height: 420px; overflow-y: auto; }
.group-title { padding: 6px 12px; font-size: 11px; color: #999; background: #fafafa; }
.row { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #f5f5f5; cursor: pointer; }
.row:hover { background: #f7f8fa; }
.pill { font-size: 11px; padding: 1px 6px; border-radius: 8px; background: #eef; white-space: nowrap; }
.key { color: #5b7; font-weight: 600; }
.summary { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.transition { font-size: 11px; color: #36c; }
form { padding: 12px; display: flex; flex-direction: column; gap: 8px; }
input, select { padding: 6px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; }
button.primary { padding: 7px; background: #2d7; color: #fff; border: none; border-radius: 4px; cursor: pointer; }
.err { color: #c33; font-size: 12px; }
```

- [ ] **Step 3: 写 src/renderer/onboarding.ts**

```ts
export function renderOnboarding(app: HTMLElement, onDone: () => void): void {
  app.innerHTML = `
    <form id="onb">
      <div>连接到 JIRA Cloud</div>
      <input name="siteUrl" placeholder="https://your.atlassian.net" />
      <input name="email" placeholder="邮箱" />
      <input name="token" type="password" placeholder="API Token" />
      <a href="#" id="tokenLink">如何获取 API Token？</a>
      <button class="primary" type="submit">连接</button>
      <div class="err" id="err"></div>
    </form>`;
  const form = app.querySelector<HTMLFormElement>("#onb")!;
  app.querySelector("#tokenLink")!.addEventListener("click", (e) => {
    e.preventDefault();
    window.api.openExternalUrl?.("https://id.atlassian.com/manage-profile/security/api-tokens");
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const r = await window.api.saveCredentials({
      siteUrl: String(fd.get("siteUrl")).trim(),
      email: String(fd.get("email")).trim(),
      token: String(fd.get("token")).trim()
    });
    if (r.ok) onDone();
    else app.querySelector("#err")!.textContent = r.error ?? "连接失败";
  });
}
```

> 注：`openExternalUrl` 为可选辅助 IPC。在 Task 10 的 `RendererApi` 增加 `openExternalUrl?(url: string): Promise<void>`，在 Task 11 ipc.ts 增加 `ipcMain.handle("openExternalUrl", (_e, url) => shell.openExternal(url))`，preload 增加 `openExternalUrl: (url) => ipcRenderer.invoke("openExternalUrl", url)`。

- [ ] **Step 4: 写 src/renderer/list.ts**

```ts
import type { Issue } from "../core/types";

const GROUPS: { set: Issue["sets"][number]; title: string }[] = [
  { set: "assigned", title: "分配给我" },
  { set: "watching", title: "我 watch" },
  { set: "reported", title: "我创建" }
];

export function renderList(app: HTMLElement, issues: Issue[]): void {
  app.innerHTML = "";
  const placed = new Set<string>();
  for (const g of GROUPS) {
    const rows = issues.filter(i => i.sets.includes(g.set) && !placed.has(i.key));
    if (!rows.length) continue;
    const title = document.createElement("div");
    title.className = "group-title";
    title.textContent = g.title;
    app.appendChild(title);
    for (const i of rows) {
      placed.add(i.key);
      app.appendChild(rowEl(i));
    }
  }
  if (!app.children.length) app.innerHTML = `<div class="group-title">暂无相关单子</div>`;
}

function rowEl(i: Issue): HTMLElement {
  const row = document.createElement("div");
  row.className = "row";
  row.innerHTML = `<span class="pill">${i.status}</span><span class="key">${i.key}</span><span class="summary">${i.summary}</span><span class="transition">切换</span>`;
  row.querySelector(".summary")!.addEventListener("click", () => window.api.openIssue(i.key));
  row.querySelector(".key")!.addEventListener("click", () => window.api.openIssue(i.key));
  row.querySelector(".transition")!.addEventListener("click", async (e) => {
    e.stopPropagation();
    const ts = await window.api.getTransitions(i.key);
    showTransitionMenu(row, i.key, ts);
  });
  return row;
}

function showTransitionMenu(row: HTMLElement, key: string, ts: { id: string; name: string }[]): void {
  const sel = document.createElement("select");
  sel.innerHTML = `<option value="">选择目标状态…</option>` + ts.map(t => `<option value="${t.id}">${t.name}</option>`).join("");
  sel.addEventListener("change", async () => {
    if (!sel.value) return;
    const r = await window.api.applyTransition(key, sel.value);
    if (!r.ok) alert(r.error ?? "流转失败");
  });
  row.querySelector(".transition")!.replaceWith(sel);
}
```

- [ ] **Step 5: 写 src/renderer/settings.ts**

```ts
import type { Config } from "../core/types";

export function renderSettings(app: HTMLElement, config: Config, onBack: () => void): void {
  app.innerHTML = `
    <form id="set">
      <div>通知</div>
      <label><input type="checkbox" name="newAssigned" ${config.notify.newAssigned ? "checked" : ""}/> 新分配给我</label>
      <label><input type="checkbox" name="statusChanged" ${config.notify.statusChanged ? "checked" : ""}/> 状态变更</label>
      <label><input type="checkbox" name="reassignedAway" ${config.notify.reassignedAway ? "checked" : ""}/> 单子转出</label>
      <label><input type="checkbox" name="startAtLogin" ${config.startAtLogin ? "checked" : ""}/> 开机自启</label>
      <button class="primary" type="submit">保存</button>
    </form>`;
  const form = app.querySelector<HTMLFormElement>("#set")!;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    await window.api.saveConfig({
      notify: {
        newAssigned: fd.has("newAssigned"),
        statusChanged: fd.has("statusChanged"),
        reassignedAway: fd.has("reassignedAway")
      },
      startAtLogin: fd.has("startAtLogin")
    });
    onBack();
  });
}
```

- [ ] **Step 6: 写 src/renderer/main.ts（路由）**

```ts
import { renderOnboarding } from "./onboarding";
import { renderList } from "./list";
import { renderSettings } from "./settings";

const app = document.getElementById("app")!;
const statusEl = document.getElementById("status")!;
const STATE_TEXT: Record<string, string> = { ok: "已连接", offline: "离线·重试中", auth: "鉴权失败·请重连", rateLimit: "限流中", unconfigured: "未连接" };

async function refresh(view: "list" | "settings" = "list"): Promise<void> {
  const s = await window.api.getState();
  statusEl.textContent = STATE_TEXT[s.conn] ?? s.conn;
  if (s.conn === "unconfigured") { renderOnboarding(app, () => refresh("list")); return; }
  if (view === "settings") renderSettings(app, s.config, () => refresh("list"));
  else renderList(app, s.issues);
}

document.getElementById("settingsBtn")!.addEventListener("click", () => refresh("settings"));
document.getElementById("refreshBtn")!.addEventListener("click", () => window.api.refreshNow());
window.api.onUpdate(() => refresh("list"));
refresh("list");
```

- [ ] **Step 7: 类型检查 + 构建**

Run: `npm run typecheck && npm run build`
Expected: 无报错，构建成功。

- [ ] **Step 8: 提交**

```bash
git add -A && git commit -m "feat: 渲染进程 UI onboarding/列表/流转/设置"
```

---

## Task 13: 开机自启接入 + 端到端手动验证

**Files:**
- Modify: `src/main/index.ts`（监听 startAtLogin 变化）

- [ ] **Step 1: 在 src/main/index.ts 的 ipc 保存配置后应用 loginItem**

在 `registerIpc(ctx)` 之后，新增对配置的应用逻辑（main 进程内监听）。修改 ipc.ts 的 `saveConfig` handler 为：

```ts
import { app } from "electron";
// ...
ipcMain.handle("saveConfig", (_e, patch) => {
  const cfg = saveConfig(patch);
  app.setLoginItemSettings({ openAtLogin: cfg.startAtLogin });
  return cfg;
});
```

并在 `app.whenReady` 启动时同步一次：`app.setLoginItemSettings({ openAtLogin: loadConfig().startAtLogin });`

- [ ] **Step 2: 类型检查 + 构建 + 全量测试**

Run: `npm run typecheck && npm test && npm run build`
Expected: 全部通过。

- [ ] **Step 3: 端到端手动验证（真实 JIRA 账号）**

走查清单（以新用户视角）：
1. 首次启动 → 弹 onboarding，填错 token → 显示「邮箱或 token 无效」
2. 填正确 site/email/token → 进入列表，状态栏「已连接」
3. 列表按「分配给我 / 我 watch / 我创建」分组，点摘要在浏览器打开对应单
4. 点「切换」→ 出现可用流转下拉 → 选一个 → JIRA 上状态确实变更，列表刷新
5. 在 JIRA 网页改一个单的状态，≤30s 内收到桌面通知，文案含 `旧→to`
6. 把一个单分配给自己 → 收到「新分配给你的单」通知
7. 设置页关掉「状态变更」→ 再改状态不再通知
8. 断网 → 状态栏「离线·重试中」，恢复网络后自动恢复，无重复/虚假通知
9. 开机自启勾选后，`app.getLoginItemSettings().openAtLogin` 为 true

- [ ] **Step 4: 提交**

```bash
git add -A && git commit -m "feat: 开机自启接入 + E2E 验证"
```

---

## Task 14: macOS 打包

**Files:**
- Modify: `package.json`（build 配置已在 Task 1，必要时补充图标）

- [ ] **Step 1: 打包**

Run: `npm run package`
Expected: `dist/` 下产出 `.app` / `.dmg`，appId 为 `com.bhua.jira-monitor`。

- [ ] **Step 2: 安装并冷启动验证**

将 `.app` 拖入 /Applications 启动，重复 Task 13 走查清单第 2/4/5 项，确认打包产物行为与 dev 一致。

- [ ] **Step 3: 提交**

```bash
git add -A && git commit -m "build: macOS 打包配置"
```

---

## 自检结论

- **Spec 覆盖**：监控四类（§9 differ + Task 3）、自适应轮询（§4.2 + Task 9）、API Token 认证（§3 + Task 5/6）、状态流转（§10 + Task 5/11/12）、错误处理（§12 + Task 5/9 + Task 13 走查 8）、安全存储（§13 + Task 6）、UI 分组（§11 + Task 12）、首次基线静默与防假通知（§9 抑制规则 + Task 3 测试）、默认通知全开（§7 + Task 2 DEFAULT_CONFIG）均有对应任务。
- **占位符**：核心逻辑均给出完整代码与测试，无 TBD。
- **类型一致性**：`Issue`/`Snapshot`/`ChangeEvent`/`Config` 全局复用 Task 2 定义；`diff`/`parseIssue`/`intervalForMode`/`searchIssues` 等跨任务签名一致。
- **已知补充点**：Task 12 Step 3 标注了 `openExternalUrl` 这一可选 IPC 的补全位置（preload + ipc + 类型三处），执行时一并加上。
```
