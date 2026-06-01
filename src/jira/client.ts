export type JiraErrorKind = "auth" | "rateLimit" | "network" | "http";

export class JiraError extends Error {
  kind: JiraErrorKind;
  status?: number;
  retryAfterMs?: number;
  constructor(kind: JiraErrorKind, message: string, status?: number, retryAfterMs?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

type FetchFn = (url: string, init: any) => Promise<any>;

export interface JiraClientOptions {
  siteUrl: string;
  email: string;
  token: string;
  fetchFn?: FetchFn;
}

export class JiraClient {
  private base: string;
  private authHeader: string;
  private fetchFn: FetchFn;

  constructor(o: JiraClientOptions) {
    this.base = o.siteUrl.replace(/\/+$/, "");
    this.authHeader = "Basic " + Buffer.from(`${o.email}:${o.token}`).toString("base64");
    this.fetchFn = o.fetchFn ?? ((globalThis as any).fetch as FetchFn);
  }

  private async request(path: string, init: any = {}): Promise<any> {
    let resp: any;
    try {
      resp = await this.fetchFn(this.base + path, {
        ...init,
        headers: {
          Authorization: this.authHeader,
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(init.headers ?? {})
        }
      });
    } catch (e: any) {
      throw new JiraError("network", e?.message ?? "network error");
    }
    if (resp.ok) {
      if (resp.status === 204) return null;
      return resp.json();
    }
    if (resp.status === 401 || resp.status === 403)
      throw new JiraError("auth", "鉴权失败", resp.status);
    if (resp.status === 429) {
      const ra = Number(resp.headers.get("Retry-After") ?? "60");
      throw new JiraError("rateLimit", "限流", 429, ra * 1000);
    }
    throw new JiraError("http", `HTTP ${resp.status}`, resp.status);
  }

  async myself(): Promise<{ accountId: string }> {
    const d = await this.request("/rest/api/3/myself");
    return { accountId: d.accountId };
  }

  async searchIssues(jql: string, fields: string[]): Promise<any[]> {
    const all: any[] = [];
    let nextPageToken: string | undefined;
    do {
      const body: any = { jql, fields, maxResults: 100 };
      if (nextPageToken) body.nextPageToken = nextPageToken;
      const d = await this.request("/rest/api/3/search/jql", { method: "POST", body: JSON.stringify(body) });
      all.push(...(d.issues ?? []));
      nextPageToken = d.isLast ? undefined : d.nextPageToken;
    } while (nextPageToken);
    return all;
  }

  async getTransitions(key: string): Promise<{ id: string; name: string; toStatus: string }[]> {
    const d = await this.request(`/rest/api/3/issue/${key}/transitions`);
    return (d.transitions ?? []).map((t: any) => ({ id: t.id, name: t.name, toStatus: t.to?.name ?? "" }));
  }

  async transition(key: string, transitionId: string): Promise<void> {
    await this.request(`/rest/api/3/issue/${key}/transitions`, {
      method: "POST",
      body: JSON.stringify({ transition: { id: transitionId } })
    });
  }
}
