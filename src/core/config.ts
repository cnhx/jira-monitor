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
