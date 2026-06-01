import { ipcMain, shell, app } from "electron";
import { JiraClient } from "../jira/client";
import { loadConfig, saveConfig, isConfigured } from "../core/config";
import { loadSnapshot } from "../core/snapshot";
import { saveToken } from "../services/secrets";
import { Issue } from "../core/types";

export interface IpcContext {
  getClient(): JiraClient | null;
  rebuildClient(): Promise<void>;
  refreshNow(): Promise<void>;
  startPolling(): void;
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
      await ctx.rebuildClient();
      ctx.startPolling();
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.kind === "auth" ? "邮箱或 token 无效" : (e?.message ?? "连接失败") };
    }
  });

  ipcMain.handle("saveConfig", (_e, patch) => {
    const cfg = saveConfig(patch);
    app.setLoginItemSettings({ openAtLogin: cfg.startAtLogin });
    return cfg;
  });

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

  ipcMain.handle("openExternalUrl", (_e, url: string) => shell.openExternal(url));

  ipcMain.handle("refreshNow", () => ctx.refreshNow());
}
