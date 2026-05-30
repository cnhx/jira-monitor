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

// 托盘常驻应用：窗口全部关闭时不退出（覆盖默认行为，保持进程存活）
app.on("window-all-closed", () => {});
if (process.platform === "darwin") app.dock?.hide();
