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
