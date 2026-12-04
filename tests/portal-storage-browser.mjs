// Run: node --import tsx tests/portal-storage-browser.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { wrapperHtml } from "../server/device-center/path-portal.ts";
const bundle = await build({
	write: false,
	bundle: true,
	format: "esm",
	platform: "browser",
	stdin: {
		resolveDir: process.cwd(),
		contents: `
import { opaquePortalEnvironment, restorePortalStorage } from './web/src/portal-environment';
if(opaquePortalEnvironment) await restorePortalStorage(window);
const {useTheme}=await import('./web/src/theme');
const {createElement}=await import('react');
const {createRoot}=await import('react-dom/client');
function Theme(){ window.theme=useTheme(); window.ready=true; return null; }
createRoot(document.getElementById('root')).render(createElement(Theme));
`,
	},
});
const server = createServer((req, res) => {
	const url = new URL(req.url, "http://localhost");
	if (url.pathname === "/logout") {
		res.end("<p>Logged out fixture</p>");
		return;
	}
	if (url.pathname === "/open") {
		const scope = JSON.stringify([
			url.searchParams.get("account") || "account",
			url.searchParams.get("device") || "dev",
		]);
		const { html } = wrapperHtml(
			"/device/dev/__relay/" + (url.searchParams.get("ticket") || "first") + "/",
			"",
			undefined,
			"Test",
			scope,
		);
		res.setHeader("content-type", "text/html");
		res.end(html);
		return;
	}
	res.setHeader("Access-Control-Allow-Origin", "null");
	if (url.pathname.endsWith("/client.js")) {
		res.setHeader("content-type", "text/javascript");
		res.end(bundle.outputFiles[0].text);
		return;
	}
	if (url.pathname.endsWith(".css")) {
		res.setHeader("content-type", "text/css");
		res.end("");
		return;
	}
	if (url.pathname.includes("/api/")) {
		res.setHeader("content-type", "application/json");
		res.end("[]");
		return;
	}
	res.setHeader("content-type", "text/html");
	res.end('<div id="root"></div><script type="module" src="client.js"></script>');
});
await new Promise((resolve) => server.listen(18997, "127.0.0.1", resolve));
const browser = await chromium.launch({
	executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
	headless: true,
	args: ["--no-sandbox"],
});
try {
	const context = await browser.newContext();
	const page = await context.newPage();
	async function open(query = "") {
		await page.goto("http://127.0.0.1:18997/open" + query);
		const frame = page.frames().find((f) => f !== page.mainFrame());
		await frame.waitForFunction(() => window.ready === true);
		return frame;
	}
	let frame = await open();
	assert.equal(await frame.evaluate(() => window.theme.theme), "flow-zurich");
	const values = {
		"pi-web-ui:wide-chat": "true",
		"pi-web-ui:left-panel-width": "333",
		"pi-web-send-key": "mod-enter",
		"pi-web-sounds": '{"enabled":false}',
		"pi-web-notify": "{}",
		"pi-web-tts": "{}",
		"pi-web-ui:cost-currency": "EUR",
		"pi-web-ui:prompt-history": '["remember me"]',
		"pi-web-ui:composer-draft:s": '{"text":"unsent","ts":1}',
		"pi-web-recent-projects": '["/work"]',
		"pi-web-ui.canvas.draft.graph": '{"id":"graph"}',
	};
	for (const theme of ["nord", null]) {
		await frame.evaluate(
			({ theme, values }) => {
				window.theme.switchTheme(theme);
				for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v);
			},
			{ theme, values },
		);
		await page.waitForFunction(
			(expected) =>
				Object.keys(localStorage).some(
					(k) =>
						k.includes(":device-storage:") &&
						JSON.parse(localStorage.getItem(k)).entries["pi-web-ui:theme"] === (expected || "none"),
				),
			theme,
		);
		await page.reload();
		frame = page.frames().find((f) => f !== page.mainFrame());
		await frame.waitForFunction(() => window.ready === true);
		assert.equal(await frame.evaluate(() => window.theme.theme), theme);
		await page.goto("http://127.0.0.1:18997/logout");
		frame = await open("?ticket=renewed");
		assert.equal(await frame.evaluate(() => window.theme.theme), theme);
		assert.deepEqual(
			await frame.evaluate(
				(keys) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])),
				Object.keys(values),
			),
			values,
		);
	}
	for (const query of ["?account=other", "?device=other"]) {
		frame = await open(query);
		assert.equal(await frame.evaluate(() => window.theme.theme), "flow-zurich");
		assert.equal(await frame.evaluate(() => localStorage.getItem("pi-web-ui:prompt-history")), null);
	}
	assert.equal(await page.locator("iframe").getAttribute("sandbox"), "allow-scripts allow-forms allow-downloads");
	await page.goto("http://127.0.0.1:18997/direct/");
	await page.waitForFunction(() => window.ready === true);
	await page.evaluate(() => window.theme.switchTheme("nord"));
	await page.waitForFunction(() => localStorage.getItem("pi-web-ui:theme") === "nord");
	await page.reload();
	await page.waitForFunction(() => window.ready === true);
	assert.equal(await page.evaluate(() => window.theme.theme), "nord");
	console.log(
		"PASS: actual theme hook, opaque iframe reload/reopen/logout fixture, renewed ticket, account/device isolation, preference/recovery records, direct access",
	);
	await context.close();
} finally {
	await browser.close();
	await new Promise((resolve) => server.close(resolve));
}
