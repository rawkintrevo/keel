// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useComposerDraft, type UseComposerDraftOptions } from "../../web/src/features/composer/use-composer-draft";
import { appSend } from "../../web/src/app-globals";
vi.mock("../../web/src/app-globals", () => ({ appSend: vi.fn() }));
vi.mock("../../web/src/composer-bridge", () => ({ getLastSessionSwitchTime: () => 0 }));
let root: Root;
let host: HTMLDivElement;
let actions: ReturnType<typeof useComposerDraft>;
let text: string;
const now = Date.now();
function Harness(props: Partial<UseComposerDraftOptions>) {
	const [value, setText] = useState("");
	text = value;
	actions = useComposerDraft({
		sessionId: "s",
		conversationId: "c",
		connected: true,
		ready: true,
		isTouch: true,
		messagesLength: 0,
		lastUserMessageTs: 0,
		hasGroupDevices: false,
		preserveDraftAcrossConversations: false,
		taRef: { current: null },
		historyIndexRef: { current: -1 },
		setText,
		clearMenu: () => {},
		refreshMenus: () => {},
		...props,
	});
	return null;
}
async function render(props: Partial<UseComposerDraftOptions> = {}) {
	await act(async () => root.render(createElement(Harness, props)));
}
beforeEach(() => {
	(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
	localStorage.clear();
	vi.mocked(appSend).mockClear();
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});
afterEach(async () => {
	await act(async () => root.unmount());
	host.remove();
});
function draft(value: string, ts = now) {
	localStorage.setItem("pi-web-ui:composer-draft:s", JSON.stringify({ text: value, ts }));
}
describe("portal draft reconciliation", () => {
	it("recovers a local fallback then accepts newer server text", async () => {
		draft("offline");
		await render();
		expect(text).toBe("offline");
		await render({ sessionDraft: { text: "server", ts: now + 1 } });
		expect(text).toBe("server");
	});
	it("server deletion and sent-message watermarks suppress stale local text", async () => {
		draft("stale");
		await render({ sessionDraft: { text: "", ts: now + 1 } });
		expect(text).toBe("");
		expect(JSON.parse(localStorage.getItem("pi-web-ui:composer-draft:s")!).text).toBe("");
		draft("stale");
		await render({ lastUserMessageTs: now + 2 });
		expect(text).toBe("");
	});
	it("local deletion wins over an older server draft", async () => {
		draft("", now + 1);
		await render({ sessionDraft: { text: "old", ts: now } });
		expect(text).toBe("");
	});
	it.each([false, true])("clears consumed drafts durably; group=%s", async (hasGroupDevices) => {
		draft("unsent");
		await render({ hasGroupDevices });
		expect(text).toBe("unsent");
		await act(async () => actions.clearDraftAfterConsume());
		expect(JSON.parse(localStorage.getItem("pi-web-ui:composer-draft:s")!).text).toBe("");
		expect(vi.mocked(appSend).mock.calls.some(([m]) => m.type === "draft_update")).toBe(!hasGroupDevices);
	});
	it("does not restore before the session is ready, or after the recovery lifetime", async () => {
		draft("local");
		await render({ ready: false });
		expect(text).toBe("");
		draft("expired", now - 31 * 86400000);
		await render();
		expect(text).toBe("");
	});
});
