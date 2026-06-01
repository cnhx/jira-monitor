import { app, BrowserWindow, powerMonitor, shell } from "electron";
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

function openInBrowser(key: string): void {
  shell.openExternal(`${loadConfig().siteUrl.replace(/\/+$/, "")}/browse/${key}`);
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
    startPolling: () => poller.start(),
    getConnState: () => connState
  };
  registerIpc(ctx);

  app.setLoginItemSettings({ openAtLogin: loadConfig().startAtLogin });

  // 前台/后台/idle 自适应
  win.on("show", () => poller.setMode("active"));
  win.on("hide", () => poller.setMode("background"));
  setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime() > 300;
    if (!win.isVisible()) poller.setMode(idle ? "idle" : "background");
  }, 30_000);

  if (isConfigured()) poller.start();
});

// 托盘常驻应用：窗口全部关闭时不退出（订阅事件即可抑制默认退出）
app.on("window-all-closed", () => {});
