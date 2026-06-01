import { contextBridge, ipcRenderer } from "electron";
import type { RendererApi } from "./api";

const api: RendererApi = {
  getState: () => ipcRenderer.invoke("getState"),
  saveCredentials: (p) => ipcRenderer.invoke("saveCredentials", p),
  saveConfig: (patch) => ipcRenderer.invoke("saveConfig", patch),
  getTransitions: (key) => ipcRenderer.invoke("getTransitions", key),
  applyTransition: (key, id) => ipcRenderer.invoke("applyTransition", key, id),
  openIssue: (key) => ipcRenderer.invoke("openIssue", key),
  openExternalUrl: (url) => ipcRenderer.invoke("openExternalUrl", url),
  refreshNow: () => ipcRenderer.invoke("refreshNow"),
  onUpdate: (cb) => ipcRenderer.on("update", () => cb())
};

contextBridge.exposeInMainWorld("api", api);
