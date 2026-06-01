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
