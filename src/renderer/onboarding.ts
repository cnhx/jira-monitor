export function renderOnboarding(app: HTMLElement, onDone: () => void): void {
  app.innerHTML = `
    <form id="onb">
      <div>连接到 JIRA Cloud</div>
      <input name="siteUrl" placeholder="https://your.atlassian.net" />
      <input name="email" placeholder="邮箱" />
      <input name="token" type="password" placeholder="API Token" />
      <a href="#" id="tokenLink">如何获取 API Token？</a>
      <button class="primary" type="submit">连接</button>
      <div class="err" id="err"></div>
    </form>`;
  const form = app.querySelector<HTMLFormElement>("#onb")!;
  app.querySelector("#tokenLink")!.addEventListener("click", (e) => {
    e.preventDefault();
    window.api.openExternalUrl("https://id.atlassian.com/manage-profile/security/api-tokens");
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const r = await window.api.saveCredentials({
      siteUrl: String(fd.get("siteUrl")).trim(),
      email: String(fd.get("email")).trim(),
      token: String(fd.get("token")).trim()
    });
    if (r.ok) onDone();
    else app.querySelector("#err")!.textContent = r.error ?? "连接失败";
  });
}
