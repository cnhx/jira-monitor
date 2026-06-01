import type { Config } from "../core/types";

export function renderSettings(app: HTMLElement, config: Config, onBack: () => void): void {
  app.innerHTML = `
    <form id="set">
      <div>通知</div>
      <label><input type="checkbox" name="newAssigned" ${config.notify.newAssigned ? "checked" : ""}/> 新分配给我</label>
      <label><input type="checkbox" name="statusChanged" ${config.notify.statusChanged ? "checked" : ""}/> 状态变更</label>
      <label><input type="checkbox" name="reassignedAway" ${config.notify.reassignedAway ? "checked" : ""}/> 单子转出</label>
      <label><input type="checkbox" name="startAtLogin" ${config.startAtLogin ? "checked" : ""}/> 开机自启</label>
      <button class="primary" type="submit">保存</button>
    </form>`;
  const form = app.querySelector<HTMLFormElement>("#set")!;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    await window.api.saveConfig({
      notify: {
        newAssigned: fd.has("newAssigned"),
        statusChanged: fd.has("statusChanged"),
        reassignedAway: fd.has("reassignedAway")
      },
      startAtLogin: fd.has("startAtLogin")
    });
    onBack();
  });
}
