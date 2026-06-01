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
  openExternalUrl(url: string): Promise<void>;
  refreshNow(): Promise<void>;
  onUpdate(cb: () => void): void;
}

declare global {
  interface Window { api: RendererApi }
}
