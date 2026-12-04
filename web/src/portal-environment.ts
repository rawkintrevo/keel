import { validPortalValue, validPortalEntries, PORTAL_STORAGE_VERSION } from "../../shared/portal-storage";
import { relayBase } from "./base-url";

export function createMemoryStorage(onChange?: (key: string, value: string | null) => void): Storage {
	const entries = new Map<string, string>();
	return {
		get length() {
			return entries.size;
		},
		clear() {
			const keys = [...entries.keys()];
			entries.clear();
			for (const key of keys) onChange?.(key, null);
		},
		getItem(key) {
			return entries.get(String(key)) ?? null;
		},
		key(index) {
			return [...entries.keys()][Number(index) >>> 0] ?? null;
		},
		removeItem(key) {
			key = String(key);
			if (entries.delete(key)) onChange?.(key, null);
		},
		setItem(key, value) {
			key = String(key);
			value = String(value);
			entries.set(key, value);
			onChange?.(key, value);
		},
	};
}

const bridges = new WeakMap<Window, { id: string; writable: boolean; restoring: boolean }>();

export function installPortalEnvironment(target: Window): boolean {
	const base = relayBase(target.location.pathname);
	if (!base) return false;
	let opaque = false;
	const bridge = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, writable: false, restoring: false };
	bridges.set(target, bridge);
	for (const name of ["localStorage", "sessionStorage"] as const) {
		try {
			void target[name];
		} catch {
			opaque = true;
			Object.defineProperty(target, name, {
				configurable: true,
				enumerable: true,
				value: createMemoryStorage(
					name === "localStorage"
						? (key, value) => {
								if (bridge.writable && !bridge.restoring && validPortalValue(key, value)) {
									target.parent.postMessage(
										{ type: "device-portal-storage-write", id: bridge.id, key, value },
										target.location.origin,
									);
								}
							}
						: undefined,
				),
			});
		}
	}
	if (!opaque) return false;

	// Sandboxed portals (CSP `sandbox` without `allow-same-origin`) throw a SecurityError
	// on any read of navigator.serviceWorker. Notification code reads it while mounting,
	// so an unguarded read rejects the render and trips the root error boundary instead of
	// degrading to in-page notifications. Expose it as undefined so optional chaining works.
	try {
		void target.navigator.serviceWorker;
	} catch {
		try {
			Object.defineProperty(target.navigator, "serviceWorker", {
				configurable: true,
				get: () => undefined,
			});
		} catch {}
	}

	const originalFetch = target.fetch;
	target.fetch = (input, init) => {
		const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		const url = new URL(href, target.document.baseURI || target.location.href);
		if (url.origin === target.location.origin && url.pathname.startsWith(base)) {
			return originalFetch.call(target, input, { ...init, credentials: "omit" });
		}
		return originalFetch.call(target, input, init);
	};
	return true;
}

/** Fail closed on timeout: startup may continue, but defaults must never replace saved data. */
export function restorePortalStorage(target: Window, timeoutMs = 1500): Promise<void> {
	const bridge = bridges.get(target);
	if (!bridge) return Promise.resolve();
	return new Promise((resolve) => {
		const finish = () => {
			clearTimeout(timer);
			target.removeEventListener("message", receive);
			resolve();
		};
		const receive = (event: MessageEvent) => {
			if (
				event.source !== target.parent ||
				event.origin !== target.location.origin ||
				event.data?.type !== "device-portal-storage" ||
				event.data.id !== bridge.id ||
				event.data.version !== PORTAL_STORAGE_VERSION
			)
				return;
			const entries: unknown = event.data.entries;
			if (validPortalEntries(entries)) {
				bridge.restoring = true;
				try {
					for (const [key, value] of Object.entries(entries)) target.localStorage.setItem(key, value);
					bridge.writable = true;
				} finally {
					bridge.restoring = false;
				}
			}
			finish();
		};
		const timer = setTimeout(finish, timeoutMs);
		target.addEventListener("message", receive);
		target.parent.postMessage({ type: "device-portal-storage-read", id: bridge.id }, target.location.origin);
	});
}

export const opaquePortalEnvironment = typeof window !== "undefined" && installPortalEnvironment(window);
