import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedPortalKey, validPortalEntries } from "../../shared/portal-storage";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { wrapperHtml } from "../../server/device-center/path-portal.js";
import { relayBase, resolveBase, withAppBase } from "../../web/src/base-url.js";
import {
	createMemoryStorage,
	installPortalEnvironment,
	restorePortalStorage,
} from "../../web/src/portal-environment.js";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function frame(path = "/device/dev/__relay/cap/index.html?token=auth", blocked = true) {
	const fetch = vi.fn().mockResolvedValue({ ok: true });
	const location = new URL(path, "http://hub:50001");
	const navigator = {};
	Object.defineProperty(navigator, "serviceWorker", {
		configurable: true,
		get: blocked
			? () => {
					throw new DOMException("Sandboxed context", "SecurityError");
				}
			: () => undefined,
	});
	const target = { location, document: { baseURI: location.href }, fetch, parent: { postMessage: vi.fn() }, navigator };
	for (const name of ["localStorage", "sessionStorage"]) {
		Object.defineProperty(target, name, {
			configurable: true,
			get: blocked
				? () => {
						throw new DOMException("Opaque origin", "SecurityError");
					}
				: () => storage[name],
		});
	}
	const storage: Record<string, ReturnType<typeof createMemoryStorage>> = {
		localStorage: createMemoryStorage(),
		sessionStorage: createMemoryStorage(),
	};
	return { target: target as unknown as Parameters<typeof installPortalEnvironment>[0], fetch, storage };
}

describe("opaque portal environment", () => {
	it.each(["/device-lan/dev/__relay/cap/", "/pi/device-lan/dev/__relay/cap/index.html"])(
		"boots a LAN device portal with safe storage and scoped fetch: %s",
		async (path) => {
			const { target, fetch } = frame(path);
			const base = path.replace(/index\.html$/, "");
			expect(relayBase(path)).toBe(base);
			expect(installPortalEnvironment(target)).toBe(true);
			target.localStorage.setItem("draft", "hello");
			expect(target.localStorage.getItem("draft")).toBe("hello");
			await target.fetch(base + "api/conversations", { credentials: "same-origin" });
			expect(fetch).toHaveBeenLastCalledWith(base + "api/conversations", { credentials: "omit" });
			expect(resolveBase(target.location.pathname)).toBe(base);
		},
	);
	it("implements the Storage API with string coercion and insertion order", () => {
		const storage = createMemoryStorage();
		expect(storage.length).toBe(0);
		expect(storage.getItem("missing")).toBeNull();
		expect(storage.key(0)).toBeNull();
		storage.setItem("a", "1");
		storage.setItem("b", "2");
		storage.setItem("a", "3");
		storage.setItem(42 as any, false as any);
		expect(storage.length).toBe(3);
		expect(storage.key(0)).toBe("a");
		expect(storage.key(1)).toBe("b");
		expect(storage.key(-1)).toBeNull();
		expect(storage.getItem("a")).toBe("3");
		expect(storage.getItem("42")).toBe("false");
		storage.removeItem("a");
		storage.removeItem("missing");
		expect(storage.key(0)).toBe("b");
		storage.clear();
		expect(storage.length).toBe(0);
	});

	it("degrades a throwing serviceWorker getter instead of failing the portal boot", () => {
		const { target } = frame();
		expect(() => target.navigator.serviceWorker).toThrow();
		expect(installPortalEnvironment(target)).toBe(true);
		expect(() => target.navigator.serviceWorker).not.toThrow();
		expect(target.navigator.serviceWorker).toBeUndefined();
	});

	it("replaces throwing getters before existing storage consumers run, with isolated stores", () => {
		const { target } = frame();
		expect(installPortalEnvironment(target)).toBe(true);
		target.localStorage.setItem("theme", "dark");
		expect(target.localStorage.getItem("theme")).toBe("dark");
		expect(target.sessionStorage.getItem("theme")).toBeNull();
		const another = frame();
		installPortalEnvironment(another.target);
		expect(another.target.localStorage.getItem("theme")).toBeNull();
		const fetch = target.fetch;
		expect(installPortalEnvironment(target)).toBe(false);
		expect(target.fetch).toBe(fetch);
	});

	it("preserves available storage and fetch in a normal relay document", () => {
		const { target, fetch, storage } = frame(undefined, false);
		expect(installPortalEnvironment(target)).toBe(false);
		expect(target.localStorage).toBe(storage.localStorage);
		expect(target.sessionStorage).toBe(storage.sessionStorage);
		expect(target.fetch).toBe(fetch);
	});

	it("preserves an accessible store when only the other getter is blocked", () => {
		const { target, storage } = frame();
		Object.defineProperty(target, "sessionStorage", { value: storage.sessionStorage });
		expect(installPortalEnvironment(target)).toBe(true);
		expect(target.sessionStorage).toBe(storage.sessionStorage);
		expect(target.localStorage.length).toBe(0);
	});

	it.each(["/", "/pi/", "/device/dev/", "/device/dev/__relay/", "/other/device/dev/__relay/cap/"])(
		"does not access blocked storage outside the exact relay route: %s",
		(path) => {
			const { target, fetch } = frame(path);
			expect(installPortalEnvironment(target)).toBe(false);
			expect(() => target.localStorage).toThrow("Opaque origin");
			expect(target.fetch).toBe(fetch);
		},
	);

	it("omits credentials only for this capability, preserving request options", async () => {
		const { target, fetch } = frame();
		installPortalEnvironment(target);
		const options = { method: "POST", body: "payload", credentials: "include" as const };
		await target.fetch("/device/dev/__relay/cap/api/save", options);
		expect(fetch).toHaveBeenLastCalledWith("/device/dev/__relay/cap/api/save", {
			...options,
			credentials: "omit",
		});
		expect(options.credentials).toBe("include");
		await target.fetch(new URL("./api/health?x=1", target.location.href));
		expect(fetch.mock.lastCall?.[1]).toEqual({ credentials: "omit" });
		const request = new Request("http://hub:50001/device/dev/__relay/cap/api/save", options);
		await target.fetch(request);
		expect(fetch).toHaveBeenLastCalledWith(request, { credentials: "omit" });
		for (const url of [
			"/api/health",
			"/device/dev/__relay/other/api/health",
			"/device/dev/__relay/cap-extra/api/health",
			"http://elsewhere/device/dev/__relay/cap/api/health",
		]) {
			await target.fetch(url, options);
			expect(fetch).toHaveBeenLastCalledWith(url, options);
		}
	});

	it("resolves relative fetch against document base metadata", async () => {
		const { target, fetch } = frame();
		Object.defineProperty(target.document, "baseURI", { value: "http://hub:50001/" });
		installPortalEnvironment(target);
		await target.fetch("api/health");
		expect(fetch).toHaveBeenLastCalledWith("api/health", undefined);
	});

	it("evaluates the environment before application imports in the entry point", () => {
		const main = readFileSync(new URL("../../web/src/main.tsx", import.meta.url), "utf8");
		expect(main.match(/^import .*$/m)?.[0]).toContain('from "./portal-environment"');
	});
});

function portal(storage: Storage, scope = ["account", "dev"], capability = "cap") {
	const base = `/device/${scope[1]}/__relay/${capability}/`;
	const { target } = frame(`${base}index.html`);
	const listeners = new Set<(event: MessageEvent) => void>();
	const wrapperMessages = new Set<(event: Partial<MessageEvent>) => void>();
	const receiveWrapper = (event: Partial<MessageEvent>) => {
		for (const listener of wrapperMessages) listener(event);
	};
	const addWrapperListener = (type: string, listener: (event: Partial<MessageEvent>) => void) => {
		if (type === "message") wrapperMessages.add(listener);
	};
	const removeWrapperListener = (type: string, listener: (event: Partial<MessageEvent>) => void) => {
		if (type === "message") wrapperMessages.delete(listener);
	};
	const sendToChild = (data: unknown, source = target.parent, origin = target.location.origin) => {
		for (const listener of listeners) listener({ data, source, origin } as MessageEvent);
	};
	const child = {
		postMessage: (data: unknown) => queueMicrotask(() => sendToChild(data)),
	};
	const sendToWrapper = (data: unknown, source: unknown = child, origin = "null") => {
		receiveWrapper({ data, source: source as MessageEventSource, origin });
	};
	Object.assign(target, {
		parent: { postMessage: (data: unknown) => queueMicrotask(() => sendToWrapper(data)) },
		addEventListener: (_type: string, listener: (event: MessageEvent) => void) => listeners.add(listener),
		removeEventListener: (_type: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
	});
	const iframe = { contentWindow: child, addEventListener: vi.fn(), src: "" };
	const { html } = wrapperHtml(base, "", undefined, "Device", JSON.stringify(scope));
	const wrapperWindow = {
		crypto: webcrypto,
		addEventListener: addWrapperListener,
		removeEventListener: removeWrapperListener,
	};
	runInNewContext(html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)![1], {
		window: wrapperWindow,
		parent: wrapperWindow,
		navigator: { language: "en" },
		document: { querySelector: () => iframe, getElementById: () => ({}) },
		addEventListener: addWrapperListener,
		removeEventListener: removeWrapperListener,
		localStorage: storage,
		location: target.location,
		setTimeout: vi.fn(() => 1),
		clearTimeout: vi.fn(),
		URL,
	});
	installPortalEnvironment(target);
	return { target, sendToWrapper, sendToChild };
}

describe("remote browser persistence", () => {
	it("round-trips every explicit allowed preference and rejects capacity overflow", async () => {
		const contract = readFileSync(new URL("../../shared/portal-storage.ts", import.meta.url), "utf8");
		const keys = [...new Set([...contract.matchAll(/"([^"\n]+)"/g)].map((m) => m[1]).filter(allowedPortalKey))];
		const storage = createMemoryStorage(),
			first = portal(storage);
		await restorePortalStorage(first.target);
		for (const key of keys) first.target.localStorage.setItem(key, key === "pi-web-ui:theme" ? "nord" : "sample");
		await Promise.resolve();
		const next = portal(storage);
		await restorePortalStorage(next.target);
		for (const key of keys)
			expect(next.target.localStorage.getItem(key)).toBe(key === "pi-web-ui:theme" ? "nord" : "sample");
		expect(
			validPortalEntries(
				Object.fromEntries(Array.from({ length: 513 }, (_, i) => [`pi-web-ui:composer-draft:${i}`, "x"])),
			),
		).toBe(false);
		expect(validPortalEntries({ "pi-web-ui:wallpaper": "x".repeat(512 * 1024 + 1) })).toBe(false);
	});

	it.each(["nord", "none"])("migrates compatible legacy parent theme %s", async (value) => {
		const storage = createMemoryStorage();
		const first = portal(storage);
		first.sendToWrapper({ type: "device-portal-theme-write", value });
		await restorePortalStorage(first.target);
		expect(first.target.localStorage.getItem("pi-web-ui:theme")).toBe(value);
		first.target.localStorage.setItem("pi-web-ui:theme", value);
		await Promise.resolve();
		first.target.localStorage.removeItem("pi-web-ui:theme");
		await Promise.resolve();
		const next = portal(storage);
		await restorePortalStorage(next.target);
		expect(next.target.localStorage.getItem("pi-web-ui:theme")).toBeNull();
	});

	it("restores actual themes and all categories after reopen/ticket renewal, isolating accounts/devices", async () => {
		const storage = createMemoryStorage();
		const first = portal(storage);
		await restorePortalStorage(first.target);
		const values = {
			"pi-web-ui:theme": "none",
			"pi-web-ui:wallpaper": '{"enabled":true}',
			"pi-web-ui:left-panel-width": "320",
			"pi-web-send-key": "mod-enter",
			"pi-web-sounds": '{"enabled":false}',
			"pi-web-notify": "{}",
			"pi-web-tts": "{}",
			"pi-web-ui:cost-currency": "EUR",
			"pi-web-ui:prompt-history": '["recover me"]',
			"pi-web-ui:composer-draft:session": '{"text":"unsent","ts":10}',
			"pi-web-recent-projects": '["/work"]',
			"pi-web-ui.canvas.draft.graph": '{"id":"graph"}',
		};
		for (const [key, value] of Object.entries(values)) first.target.localStorage.setItem(key, value);
		first.target.localStorage.setItem("pi-web-ui:token", "secret");
		first.target.localStorage.setItem("pi-web-ui:plugin-path-grants", "security");
		first.target.sessionStorage.setItem("pi_web_qdraft_q", "session only");
		await Promise.resolve();
		const reopened = portal(storage, undefined, "rotated-capability");
		await restorePortalStorage(reopened.target);
		for (const [key, value] of Object.entries(values)) expect(reopened.target.localStorage.getItem(key)).toBe(value);
		expect(reopened.target.localStorage.getItem("pi-web-ui:token")).toBeNull();
		expect(reopened.target.localStorage.getItem("pi-web-ui:plugin-path-grants")).toBeNull();
		expect(reopened.target.sessionStorage.length).toBe(0);
		for (const scope of [
			["another-account", "dev"],
			["account", "another-device"],
		]) {
			const other = portal(storage, scope);
			await restorePortalStorage(other.target);
			expect(other.target.localStorage.length).toBe(0);
		}
	});

	it("persists deletes and clear without resurrecting a legacy theme", async () => {
		const storage = createMemoryStorage();
		const first = portal(storage);
		await restorePortalStorage(first.target);
		for (const remove of [
			() => first.target.localStorage.removeItem("pi-web-ui:theme"),
			() => first.target.localStorage.clear(),
		]) {
			first.target.localStorage.setItem("pi-web-ui:theme", "nord");
			await Promise.resolve();
			remove();
			await Promise.resolve();
			const reopened = portal(storage);
			await restorePortalStorage(reopened.target);
			expect(reopened.target.localStorage.getItem("pi-web-ui:theme")).toBeNull();
		}
	});

	it("rejects forged sources/origins, unknown keys, malformed and oversized writes", async () => {
		const storage = createMemoryStorage();
		const first = portal(storage);
		await restorePortalStorage(first.target);
		first.target.localStorage.setItem("pi-web-ui:theme", "nord");
		await Promise.resolve();
		const before = storage.getItem(storage.key(0)!);
		const data = { type: "device-portal-storage-write", id: "forged", key: "pi-web-ui:theme", value: "dracula" };
		first.sendToWrapper(data, {});
		first.sendToWrapper(data, undefined, first.target.location.origin);
		first.sendToWrapper(data);
		first.target.localStorage.setItem("pi-web-ui:theme", "../../secret");
		first.target.localStorage.setItem("pi-web-ui:prompt-history", "x".repeat(512 * 1024 + 1));
		first.target.localStorage.setItem("hub-secret", "stolen");
		await Promise.resolve();
		expect(storage.getItem(storage.key(0)!)).toBe(before);
	});

	it("keeps durable data intact after quota failures", async () => {
		const storage = createMemoryStorage();
		const first = portal(storage);
		await restorePortalStorage(first.target);
		first.target.localStorage.setItem("pi-web-ui:theme", "nord");
		await Promise.resolve();
		const before = storage.getItem(storage.key(0)!);
		storage.setItem = () => {
			throw new Error("quota");
		};
		first.target.localStorage.setItem("pi-web-ui:theme", "dracula");
		await Promise.resolve();
		expect(storage.getItem(storage.key(0)!)).toBe(before);
	});

	it("does not overwrite malformed records or disabled storage", async () => {
		const storage = createMemoryStorage();
		const first = portal(storage);
		await restorePortalStorage(first.target);
		first.target.localStorage.setItem("pi-web-ui:theme", "nord");
		await Promise.resolve();
		const key = storage.key(0)!;
		storage.setItem(key, "broken");
		const reopened = portal(storage);
		await restorePortalStorage(reopened.target);
		reopened.target.localStorage.setItem("pi-web-ui:theme", "flow-zurich");
		await Promise.resolve();
		expect(storage.getItem(key)).toBe("broken");
		storage.getItem = () => {
			throw new Error("disabled");
		};
		await restorePortalStorage(portal(storage).target);
	});

	it("continues on timeout without persisting defaults or applying a late response", async () => {
		vi.useFakeTimers();
		const { target } = frame();
		const listeners = new Set();
		Object.assign(target, {
			addEventListener: (_type: string, listener: unknown) => listeners.add(listener),
			removeEventListener: (_type: string, listener: unknown) => listeners.delete(listener),
		});
		installPortalEnvironment(target);
		const ready = restorePortalStorage(target);
		await vi.advanceTimersByTimeAsync(1500);
		await ready;
		expect(listeners.size).toBe(0);
		target.localStorage.setItem("pi-web-ui:theme", "flow-zurich");
		expect(target.parent.postMessage).toHaveBeenCalledTimes(1);
	});
});

describe("relay base URLs", () => {
	it("keeps the capability root for index, nested paths, query and base metadata", () => {
		const path = "/device/dev/__relay/cap/";
		expect(relayBase(`${path}index.html`)).toBe(path);
		expect(resolveBase(`${path}nested/view`)).toBe(path);
		vi.stubGlobal("location", new URL(`http://hub:50001${path}?token=auth&base=/wrong/`));
		vi.stubGlobal("document", { baseURI: "http://hub:50001/wrong/" });
		expect(resolveBase()).toBe(path);
		const ws = new URL(withAppBase("/ws", resolveBase()), "http://hub:50001");
		expect(ws.href).toBe(`http://hub:50001${path}ws`);
	});

	it("retains document base behavior for regular deployments", () => {
		vi.stubGlobal("location", new URL("http://hub:50001/pi/"));
		vi.stubGlobal("document", { baseURI: "http://hub:50001/custom/index.html?x=1" });
		expect(resolveBase()).toBe("/custom/");
	});
});
