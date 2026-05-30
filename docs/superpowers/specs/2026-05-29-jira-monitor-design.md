# JIRA Monitor — 设计文档

日期：2026-05-29
状态：已通过 brainstorm 评审，待落实现计划

## 1. 目标

一个常驻 macOS 菜单栏的轻量工具，盯住当前用户在 JIRA Cloud 上的相关单子，在以下情况弹桌面通知，并允许直接在菜单里流转单子状态：

- 有新单子分配给我
- 我 watch 的单子状态变更
- 我名下单子状态变更
- 我创建（reporter）的单子状态变更

## 2. 非目标（YAGNI）

- 不做秒级实时推送（见 §4 决策）
- 不做多账号 / 多 JIRA 站点（先支持单站点单账号）
- 不做评论/附件/字段的全量编辑，只做工作流状态流转
- 不做 Windows/Linux 打包（架构上保留跨平台余地，但首版只交付 macOS）

## 3. 技术栈

- Electron（Node + Web）
- 主进程：托盘/菜单栏、轮询调度、JIRA 客户端、检测内核、通知、keychain
- 渲染进程：下拉面板 UI（单子列表、状态切换、设置）
- 认证：Atlassian 个人 API Token（邮箱 + token 做 Basic Auth）

## 4. 关键决策与取舍

### 4.1 检测机制：轮询 + 快照对比

API Token 模式下 JIRA 不会主动推送。webhook 需要公网 HTTPS 回调 + 管理员/Connect app 权限，对自用桌面工具是重架构，明确排除。

采用**轮询 + 本地快照 diff**：每轮拉取相关单子的关键字段，与上次快照逐条比对。由于快照同时保存「旧状态」、本轮拿到「新状态」，状态变更的 `X→Y` 直接可得，**不需要调 changelog**。

### 4.2 时效性：自适应轮询

现实可达时效是亚分钟级。JIRA Cloud 按成本限流，单用户每 30s 跑一条轻量 JQL 开销可忽略。

| 状态 | 轮询间隔 | 通知延迟 |
|---|---|---|
| 菜单打开 / app 前台 | 15s | ≤15s |
| 后台常驻 | 30s（默认） | ≤30s |
| 系统 idle / 电池供电 | 2–5min | 退避省电 |

间隔全部可配置。

## 5. 架构

```
主进程 (main)                         渲染进程 (renderer)
├─ tray (菜单栏图标 + 角标)            └─ 下拉面板 UI
├─ core/poller (自适应调度)               ├─ 单子列表（按来源分组）
├─ jira/client (REST 封装)                ├─ 状态流转控件
├─ jira/queries (JQL 构造)                └─ 设置页
├─ core/differ (纯函数·检测内核)
├─ core/snapshot (本地持久化)
├─ notify (桌面通知)
└─ secrets (keychain 读写)
        ↕ IPC ↕
```

模块刻意切小，单一职责。`differ` 是纯函数，不碰网络/UI，是测试覆盖的重点。

## 6. 模块职责与接口

| 模块 | 职责 | 关键依赖 |
|---|---|---|
| `jira/client` | Basic Auth、REST 调用、错误归类（401/429/网络） | 配置、secrets |
| `jira/queries` | 构造监控范围的 JQL；解析返回为内部 issue 模型 | — |
| `core/differ` | 纯函数：`(旧快照, 新结果) → 事件列表` | 无 |
| `core/poller` | 自适应调度，触发拉取→diff→通知→落盘 | client, differ, snapshot, notify |
| `core/snapshot` | 快照读写（electron-store） | electron-store |
| `notify` | 把事件转成桌面通知，点击打开对应单 | Electron Notification |
| `secrets` | token 的 keychain 加密存取（safeStorage） | Electron safeStorage |
| `tray` | 菜单栏图标、未读角标、挂下拉窗 | — |
| renderer UI | 列表渲染、状态流转交互、设置 | IPC |

## 7. 数据模型

### Issue（内部模型）
```
{ key, summary, status, assigneeAccountId, reporterAccountId,
  priority, updated, sets: ["assigned"|"watching"|"reported"] }
```

### Snapshot
按 key 索引的 Issue 映射 + `lastSuccessfulPollAt`。

### Config
```
{ siteUrl, email,
  pollIntervalActiveMs, pollIntervalBackgroundMs, pollIntervalIdleMs,
  notify: { newAssigned, statusChanged, reassignedAway },
  startAtLogin, lastPollAt }
```
三类通知开关默认全部开启（含 `reassignedAway`）。

### Event
```
{ type: "NEW_ASSIGNED"|"STATUS_CHANGED"|"REASSIGNED_AWAY",
  issueKey, summary, from?, to?, set, timestamp }
```

## 8. JQL

单条组合查询，减少 API 调用：

```
(assignee = currentUser() OR watcher = currentUser() OR reporter = currentUser())
ORDER BY updated DESC
```

请求字段含 `summary, status, assignee, reporter, priority, updated, watches`。
`watches.isWatching` 用于判定 watching 归属；assignee/reporter 字段判定另两类归属。

## 9. 检测算法（differ）

对本轮每个 issue 与快照比对：

1. **新 key 且分配给我** → `NEW_ASSIGNED`（通知）
2. **新 key 但仅 watch/reporter（未分配给我）** → 静默入快照，不通知（仅作为后续状态 diff 的基线）
3. **已知 key，status 变化** → `STATUS_CHANGED`，带 `from→to`（通知；适用于全部三类来源）
4. **已知 key，assignee 由我变为他人 / 单子从结果集消失（原本分配给我）** → `REASSIGNED_AWAY`（通知，可配置开关）
5. **消失且非「原本分配给我」** → 静默移除

### 抑制规则（防假通知）
- **首次运行**（快照为空）：只建基线，全部静默
- **本轮拉取失败**：不与残缺数据 diff，保留上轮快照，不发任何通知
- 每类事件受 `config.notify.*` 开关控制

## 10. 状态流转

点单子 → `GET /issue/{key}/transitions` 拿可用流转 → 用户选 → `POST /issue/{key}/transitions` → 立即刷新该单。只走 JIRA 工作流合法流转。

## 11. UI

- 菜单栏图标带角标（未读变更数）
- 下拉面板：按来源分组（分配给我 / 我 watch / 我创建），每行：状态色块 · KEY · 摘要；点击在浏览器打开；行内下拉切状态
- 设置页：站点 URL、邮箱、API Token、轮询间隔、各类通知开关、开机自启
- 首次无 token：引导窗填写连接信息并验证

## 12. 错误处理

| 情况 | 处理 |
|---|---|
| 网络失败 | 保留上轮快照，菜单显示「离线·重试中」，指数退避，不误报 |
| 401 鉴权 | 菜单标红，引导重填 token |
| 429 限流 | 尊重 `Retry-After` 退避 |
| 流转提交失败 | 提示错误，不改本地状态，等下轮拉取纠正 |

## 13. 安全与存储

- API Token：Electron `safeStorage` 加密后存盘（无原生依赖）
- 快照/配置：`electron-store`（userData 下 JSON），不含明文 token

## 14. 测试策略

- `core/differ` 纯函数单测：新分配 / 状态变更 / 转出 / 首次基线静默 / 拉取失败不误报 / 通知开关
- `jira/client`：mock HTTP，覆盖 401/429/网络错误归类
- 通知与 UI：手动 QA

## 15. 未来（不在本期）

- oncall 抢单等真·实时场景 → webhook + 公网中继 + OAuth app
- 多账号 / 多站点
- Windows/Linux 打包
