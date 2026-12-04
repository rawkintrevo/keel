import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { ComposerDraftsStore } from "../../packages/keel/src/composer-drafts";
const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function path() {
	const dir = mkdtempSync(join(tmpdir(), "portal-draft-"));
	dirs.push(dir);
	return join(dir, "drafts.json");
}
it("persists deletion watermarks across process state loss", async () => {
	const file = path();
	const first = new ComposerDraftsStore(file);
	await first.save("s", "old", 100);
	await first.save("s", "", 101);
	const freshFile = path();
	writeFileSync(freshFile, readFileSync(file));
	const restarted = new ComposerDraftsStore(freshFile);
	await restarted.save("s", "stale", 100);
	expect(await restarted.get("s")).toBeUndefined();
	expect(restarted.peek("s")).toEqual({ text: "", ts: 101 });
});
it("serializes concurrent saves and clear across shared store instances", async () => {
	const file = path();
	const a = new ComposerDraftsStore(file),
		b = new ComposerDraftsStore(file);
	await Promise.all([a.save("a", "one", 1), b.save("b", "two", 1), a.clear("a"), b.save("a", "late", 1)]);
	expect(await a.get("a")).toBeUndefined();
	expect(await a.get("b")).toEqual({ text: "two", ts: 1 });
	expect(a.peek("a")?.text).toBe("");
});
