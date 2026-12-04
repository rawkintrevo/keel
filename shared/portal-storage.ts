/** 单源：沙盒只可读写这些偏好/恢复记录，不能访问宿主凭据或授权。 */
export const PORTAL_THEME_KEY = "pi-web-ui:theme";
export const PORTAL_STORAGE_VERSION = 1;
export const PORTAL_STORAGE_MAX = 2 * 1024 * 1024;
export const PORTAL_VALUE_MAX = 512 * 1024;
export const PORTAL_KEY_MAX = 1024;
export const PORTAL_ENTRY_MAX = 512;

// This function is also serialized into the wrapper; keep it closure-free.
export function allowedPortalKey(key: unknown): key is string {
	if (typeof key !== "string" || key.length > 1024) return false;
	const exact = [
		"pi-web-ui:theme",
		"pi-web-ui:wallpaper",
		"pi-web-ui:project-title",
		"pi-web-ui:favicon-settings",
		"pi-web-ui:wide-chat",
		"pi-web-ui:hide-model-row",
		"pi-web-ui:hide-question-nav",
		"pi-web-ui:quiet-mode",
		"pi-web-ui:present-auto-open",
		"pi_zen_mode",
		"pi-web-ui:lang",
		"pi-web-send-key",
		"pi-web-sounds",
		"pi-web-notify",
		"pi-web-tts",
		"pi-web-ui:cost-currency",
		"pi-web-ui:prompt-history",
		"pi-web-ui:prompt-history-settings",
		"pi-web-ui:composer-height",
		"pi-web-ui:terminal-dock:v1",
		"pi-web-ui:bottom-dock-h",
		"pi-web-ui:term-drawer-h",
		"pi-web-ui:term-cmd-rail-open",
		"pi-web-ui:term-cmd-rail-w",
		"pi-web-ui:left-panel-width",
		"pi-web-ui:right-panel-width",
		"pi-web-ui:left-panel-collapsed",
		"pi-web-ui:right-panel-collapsed",
		"pi.leftpanel.conv_tab",
		"pi-web-ui:lp-sizes",
		"pi-web-ui:rp-sizes",
		"pi-web-ui:files-show-hidden",
		"pi-web-ui:preview-toc",
		"pi-web-ui:scm-sidebar-width",
		"pi-web-ui:project-picker-tab",
		"pi-web-ui:lp-expanded-projects",
		"pi-web-ui:lp-collapse-projects",
		"pi-web-ui:lp-collapse-convs",
		"pi-web-ui:lp-collapse-sessions",
		"pi-web-ui:lp-collapse-subagents",
		"pi-web-ui:lp-collapse-plugin-sections",
		"pi-web-ui:project-order-manual",
		"pi-web-ui:lp-project-order",
		"pi-web-ui:project-click-switch",
		"pi-web-ui:goal-refine",
		"pi-web-ui:goal-plan",
		"pi-web-recent-projects",
		"pi-web-removed-projects",
		"pi-web-recent-conversations:v1",
		"pi-web-last-cwd",
		"pi-web-model-usage",
		"scm-commit-history",
		"pi-web-ui:prompt-templates",
		"pi_web_ui_thinking_custom_presets",
		"pi-web-ui.canvas.lastGraphId",
		"pi_web_setup_dismissed",
		"pi-web:question-auto-submit-last",
	];
	return (
		exact.includes(key) ||
		/^(?:pi-web-ui:(?:composer-draft:|bg-tasks-cleared:)|pi-web-ui\.canvas\.draft\.)[^\x00-\x1f]+$/.test(key) ||
		/^pi-web-ui:(?:rightpanel|leftpanel|bottomdock):tab$/.test(key)
	);
}

export function validPortalValue(key: unknown, value: unknown): value is string | null {
	return (
		allowedPortalKey(key) &&
		(value === null ||
			(typeof value === "string" &&
				value.length <= PORTAL_VALUE_MAX &&
				(key !== PORTAL_THEME_KEY || /^[A-Za-z0-9_-]{1,256}$/.test(value))))
	);
}

export function validPortalEntries(value: unknown): value is Record<string, string> {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const entries = Object.entries(value);
	return (
		entries.length <= PORTAL_ENTRY_MAX &&
		entries.every(([key, v]) => typeof v === "string" && validPortalValue(key, v)) &&
		JSON.stringify(value).length <= PORTAL_STORAGE_MAX
	);
}
