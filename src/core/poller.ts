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
