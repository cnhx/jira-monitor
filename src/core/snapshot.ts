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
