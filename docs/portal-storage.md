# Hub 沙盒浏览器状态持久化

关联：rawkintrevo/Keel-Cloud#7。审计基线：upstream main `4021a6a8f21436874706436c2aa3a1f84abdc0b5`（0.130.1）；线上问题来自 0.128.0，两版都有主题键不一致。

## 契约和恢复顺序

`shared/portal-storage.ts` 是键、版本、校验与容量的单源。只传 localStorage 白名单；sessionStorage 永远不桥接。wrapper 使用既有认证产生的 account/device scope 的 SHA-256，保存到 `pi-web-ui:device-storage:v1:<hash>`，不使用访问票据。项目/会话/图的标识保留在各子键或记录里。同浏览器同源下注销不会清掉这些记录；其他账号/设备读不到。换浏览器或 Hub 源不做迁移/云同步。

`main.tsx` 先装内存存储并等待恢复，再动态导入 `main-app.tsx`，包括模块顶层读偏好。父端只接收当前 iframe Window 的 opaque origin (`null`) 消息；子端只接收直接父窗口和自己的 URL origin。读请求 ID 绑定随后写请求。保留 sandbox，不加 allow-same-origin。

每键最多 1024 字符，每值最多 512 Ki 字符；每个 scope 最多 512 条，JSON 内容最多 2 Mi 字符（按 JS UTF-16 code units）。键必须在白名单内，值只能是字符串或删除标记 null；主题另限合法主题 ID，包含 none。消费方继续校验各自 JSON 内容。父端写入前重新读取最新记录，避免覆盖其他键。容量不足、配额耗尽、禁用存储保留旧记录；内存中仍可操作，但新编辑不保证重开恢复。大画布应使用导出/服务端保存。

1500ms 超时后允许启动，但该 frame 不再写持久存储；迟到响应被忽略，避免默认值覆盖已保存偏好。损坏/未知版本记录同样只读降级，不自动清空。重新打开可重试。首次无记录返回空对象并启用写入。兼容旧 `device-theme` 值（含 none）；一旦存在新版记录，旧主题不再回填，删除不会复活。旧版 UI 仍可用旧主题协议，但完整修复需要 wrapper 和设备 UI 同时更新。

## localStorage 清单

以下精确键均为账号/设备范围，跨刷新、重开、注销/登录保留，直到用户删除或清理该源站点数据；浏览器不能作为唯一备份。历史/排序数据中的项目与会话标识继续限制其适用范围。

| 键 | 消费方（所有者） |
| --- | --- |
| `pi-web-ui:theme` | `web/src/theme.ts` |
| `pi-web-ui:wallpaper` | `web/src/wallpaper.ts` |
| `pi-web-ui:project-title` | `web/src/title-settings.ts` |
| `pi-web-ui:favicon-settings` | `web/src/favicon-settings.ts` |
| `pi-web-ui:wide-chat` | `web/src/chat-width-settings.ts` |
| `pi-web-ui:hide-model-row` | `web/src/chat-width-settings.ts` |
| `pi-web-ui:hide-question-nav` | `web/src/chat-width-settings.ts` |
| `pi-web-ui:quiet-mode` | `web/src/quiet-mode.ts` |
| `pi-web-ui:present-auto-open` | `web/src/present-settings.ts` |
| `pi_zen_mode` | `web/src/app/use-workspace-navigation.tsx` |
| `pi-web-ui:lang` | `web/src/ui-locale.ts`, `web/src/i18n.tsx` |
| `pi-web-send-key` | `web/src/composer-keys.ts` |
| `pi-web-sounds` | `web/src/sounds.ts` |
| `pi-web-notify` | `web/src/notify.ts` |
| `pi-web-tts` | `web/src/tts.ts` |
| `pi-web-ui:cost-currency` | `web/src/cost-format.ts` |
| `pi-web-ui:prompt-history` | `web/src/prompt-history.ts` |
| `pi-web-ui:prompt-history-settings` | `web/src/prompt-history.ts` |
| `pi-web-ui:composer-height` | `web/src/features/composer/use-composer-resize.ts` |
| `pi-web-ui:terminal-dock:v1` | `web/src/terminal-dock.ts` |
| `pi-web-ui:bottom-dock-h` | `web/src/terminal-dock.ts` |
| `pi-web-ui:term-drawer-h` | `web/src/terminal-dock.ts` |
| `pi-web-ui:term-cmd-rail-open` | `web/src/components/TerminalPanel.tsx` |
| `pi-web-ui:term-cmd-rail-w` | `web/src/components/TerminalPanel.tsx` |
| `pi-web-ui:left-panel-width` | `web/src/app/panel-utils.ts` |
| `pi-web-ui:right-panel-width` | `web/src/app/panel-utils.ts` |
| `pi-web-ui:left-panel-collapsed` | `web/src/app/panel-utils.ts` |
| `pi-web-ui:right-panel-collapsed` | `web/src/app/panel-utils.ts` |
| `pi.leftpanel.conv_tab` | `web/src/features/sidebar/model.ts` |
| `pi-web-ui:lp-sizes` | `web/src/features/sidebar/model.ts` |
| `pi-web-ui:rp-sizes` | `web/src/components/RightPanel.tsx` |
| `pi-web-ui:files-show-hidden` | `web/src/components/RightPanel.tsx` |
| `pi-web-ui:preview-toc` | `web/src/components/FilePreview.tsx` |
| `pi-web-ui:scm-sidebar-width` | `web/src/scm-sidebar.ts` |
| `pi-web-ui:project-picker-tab` | `web/src/features/directory-browser/directory-path-utils.ts` |
| `pi-web-ui:lp-expanded-projects` | `web/src/features/sidebar/hooks/use-project-tree.ts` |
| `pi-web-ui:lp-collapse-projects` | `web/src/features/sidebar/hooks/use-collapsed-state.ts` |
| `pi-web-ui:lp-collapse-convs` | `web/src/features/sidebar/hooks/use-collapsed-state.ts` |
| `pi-web-ui:lp-collapse-sessions` | `web/src/features/sidebar/hooks/use-collapsed-state.ts` |
| `pi-web-ui:lp-collapse-subagents` | `web/src/features/sidebar/hooks/use-collapsed-state.ts` |
| `pi-web-ui:lp-collapse-plugin-sections` | `web/src/features/sidebar/hooks/use-collapsed-state.ts` |
| `pi-web-ui:project-order-manual` | `web/src/project-order-settings.ts` |
| `pi-web-ui:lp-project-order` | `web/src/project-order-settings.ts` |
| `pi-web-ui:project-click-switch` | `web/src/project-click-settings.ts` |
| `pi-web-ui:goal-refine` | `web/src/goal-compose.ts` |
| `pi-web-ui:goal-plan` | `web/src/goal-compose.ts` |
| `pi-web-recent-projects` | `web/src/state/chat/project-removal.ts` |
| `pi-web-removed-projects` | `web/src/state/chat/project-removal.ts` |
| `pi-web-recent-conversations:v1` | `web/src/state/chat/session-cache.ts` |
| `pi-web-last-cwd` | `web/src/state/chat/client-id.ts` |
| `pi-web-model-usage` | `web/src/model-usage.ts` |
| `scm-commit-history` | `web/src/scm-commit-history.ts`, `web/src/features/scm/use-scm-controller.ts`, `web/src/components/SCMPanel.tsx` |
| `pi-web-ui:prompt-templates` | `web/src/components/PromptTemplates.tsx` |
| `pi_web_ui_thinking_custom_presets` | `web/src/features/models/model-config-presets.ts` |
| `pi-web-ui.canvas.lastGraphId` | `web/src/components/canvas/canvas-client.ts` |
| `pi_web_setup_dismissed` | `web/src/App.tsx` |
| `pi-web:question-auto-submit-last` | `web/src/components/QuestionDialog.tsx` |

| 动态键族 | 所有者 | 范围/生命周期/决定 |
| --- | --- | --- |
| `pi-web-ui:rightpanel:tab`（契约预留 leftpanel、bottomdock） | `components/SlotTabs.tsx` | 账号/设备/面板，持久偏好 |
| `pi-web-ui:composer-draft:<sessionId>` | `features/composer/use-composer-draft.ts` | 账号/设备/会话，30 天恢复窗口，空文本是删除水位；不盲目替代服务端 |
| `pi-web-ui:bg-tasks-cleared:<conversationId>` | `bg-task-state.ts` | 账号/设备/对话，已关闭条目偏好；不存任务运行真值 |
| `pi-web-ui.canvas.draft.<graphId>` | `components/canvas/canvas-state.ts` | 账号/设备/图，待保存用户内容；保留现有 revision 冲突检查与导出路径，成功保存时清理 |

## 排除项（不是任意 storage 镜像）

| 键/族 | 所有者 | 决定 |
| --- | --- | --- |
| `pi-web-ui:token` | `auth-token.ts` | 凭据，不桥接；原票据/认证语义不变 |
| `pi-web-ui:plugin-path-grants[:pluginId]` | `app/panel-utils.ts` | 安全授权，不桥接；每个新沙盒重新取得授权，不复用浏览器持久权限 |
| `pi-web-recent-sessions:*` | `state/chat/session-cache.ts` | 可重建历史缓存，重连后服务端 list_sessions/list_projects 重建；recent-conversations、recent-projects、last-cwd 单独保留导航 |
| `pi-web-ui:usage-history:v1` | `usage-history.ts` | 本地会话统计图缓存，不是恢复真值；新 frame 重新累计 |
| `pi-web-ui:catalog-sync-urls` | `components/settings/PluginsTab.tsx` | 插件源输入可能带私有 URL/令牌，不做通用偏好复制 |
| `pi-web-ui:desktop-display:*` | `desktop-display.ts` | 远程桌面有独立显示选择桥接；本补丁不扩大其存储权限 |
| `pi-web-ui:projects-order`、localStorage 的 `lp-visible-counts` | sidebar model | 已废弃清理键，不持久 |
| `pi-theme` | 旧 portal bridge | 错误的设备 UI 键，不作为新协议键；仅兼容父侧 device-theme 记录 |
| 其余未知键、插件自行存储、密码/权限状态 | 各插件/宿主 | 默认拒绝，新增必须审计后加入精确族 |

所有 sessionStorage 消费者保持 frame 会话生命周期：`pi_web_qdraft_*`（question-draft 临时问卷）、`pi-web-ui:present-auto-opened`（已自动打开去重）、`pi-web-ui:conv-order-promoted:v1`（临时置顶）、`pi.unread_conversations`（未读投影）、`pi-web-ui:lp-visible-counts`（分页展开数量）、`pi-web-client-id`（连接身份）、`pi-web-ui-reloaded-*`/`pi-web:chunk-recovery`（重载循环保护）。不把连接身份、临时问卷或临时去重升级为持久用户偏好。

## 草稿协调

普通 composer 每次编辑仍通过 draft_update 同步；localStorage 是丢线恢复副本。仅在会话 ready 后恢复，比较时间戳，新服务端文本/删除水位胜出；已恢复但未编辑的文本可由更新服务端状态替换。用户已在当前框输入时保留现有冲突处理，不静默替换正在编辑的文本。发送/清空记录空文本水位，旧本地值不能再次恢复。最新用户消息时间也是发送水位，覆盖群组/设备路径。群组路径仍不发送普通 draft_update，独立保留本地恢复副本。

服务端 composer-drafts.json 的原格式支持空字符串，无数据库迁移；删除水位随原 30 天 TTL 保留。get() 继续把空文本看作无草稿，snapshot 的 peek() 包含水位。共享文件实例的读改写串行，失败不会毒化队列。universal 引擎保留原内存草稿机制，同时保留删除水位并拒绝迟到旧写；不引入跨浏览器同步。

## 验证与边界

- 单测运行真实 wrapper script 与客户端内存桥，涵盖全部精确键、主题兼容、删除、scope、无存储、超时、配额、无效消息与容量。
- React hook 测试涵盖普通/群组草稿、较新服务端文本、空文本、发送水位、ready 与 TTL。
- `node --import tsx tests/portal-storage-browser.mjs`：Chrome 中运行真实 useTheme 与 wrapper 的 opaque iframe，验证 named/none、重载、重开、模拟注销再登录/票据续期、账号/设备隔离与直接访问控制。默认 Chrome `/usr/bin/google-chrome`，可用 CHROME_BIN 指定。夹具端口 18997，不连接生产资源。
- 此浏览器夹具不等于真实 Hub 认证/配对验收。部署到明确批准的测试 Hub 和设备后，还需按 Keel Cloud issue #7 的浏览器步骤做一次真实登录和草稿/画布操作；生产部署不属于本变更。
