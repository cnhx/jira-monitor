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
