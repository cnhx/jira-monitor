import type { Issue } from "../core/types";

const GROUPS: { set: Issue["sets"][number]; title: string }[] = [
  { set: "assigned", title: "分配给我" },
  { set: "watching", title: "我 watch" },
  { set: "reported", title: "我创建" }
];

export function renderList(app: HTMLElement, issues: Issue[]): void {
  app.innerHTML = "";
  const placed = new Set<string>();
  for (const g of GROUPS) {
    const rows = issues.filter(i => i.sets.includes(g.set) && !placed.has(i.key));
    if (!rows.length) continue;
    const title = document.createElement("div");
    title.className = "group-title";
    title.textContent = g.title;
    app.appendChild(title);
    for (const i of rows) {
      placed.add(i.key);
      app.appendChild(rowEl(i));
    }
  }
  if (!app.children.length) app.innerHTML = `<div class="group-title">暂无相关单子</div>`;
}

function rowEl(i: Issue): HTMLElement {
  const row = document.createElement("div");
  row.className = "row";
  row.innerHTML = `<span class="pill">${i.status}</span><span class="key">${i.key}</span><span class="summary">${i.summary}</span><span class="transition">切换</span>`;
  row.querySelector(".summary")!.addEventListener("click", () => window.api.openIssue(i.key));
  row.querySelector(".key")!.addEventListener("click", () => window.api.openIssue(i.key));
  row.querySelector(".transition")!.addEventListener("click", async (e) => {
    e.stopPropagation();
    const ts = await window.api.getTransitions(i.key);
    showTransitionMenu(row, i.key, ts);
  });
  return row;
}

function showTransitionMenu(row: HTMLElement, key: string, ts: { id: string; name: string }[]): void {
  const sel = document.createElement("select");
  sel.innerHTML = `<option value="">选择目标状态…</option>` + ts.map(t => `<option value="${t.id}">${t.name}</option>`).join("");
  sel.addEventListener("change", async () => {
    if (!sel.value) return;
    const r = await window.api.applyTransition(key, sel.value);
    if (!r.ok) alert(r.error ?? "流转失败");
  });
  row.querySelector(".transition")!.replaceWith(sel);
}
