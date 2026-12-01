import { test, expect } from "bun:test";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { start, ready, stop } from "../integration/support";
for (const mode of ["dev", "preview"] as const) {
  test(`host loads remote in browser (${mode})`, async () => {
    const host = resolve("examples/host"),
      remote = resolve("examples/remote");
    if (mode === "preview") {
      for (const root of [remote, host]) {
        const r = await start(root, ["build"]).result();
        expect(r.code).toBe(0);
      }
    }
    const processes = [start(remote, [mode]), start(host, [mode])] as const;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      await ready(3001, processes[0]);
      await ready(3000, processes[1]);
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      const requests: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("requestfailed", (r) => errors.push(r.url()));
      page.on("response", (r) => {
        requests.push(r.url());
        if (r.status() >= 400) {
          errors.push(`${r.status()} ${r.url()}`);
        }
      });
      await page.goto("http://127.0.0.1:3000");
      await page.waitForSelector('[data-testid="remote-loaded"]', {
        timeout: 15000,
      });
      expect(
        await page.locator('[data-testid="remote-loaded"]').textContent(),
      ).toBe("Hello from the remote");
      expect(
        requests.some((url) => url.includes(":3001/mf-manifest.json")),
      ).toBe(true);
      expect(
        requests.some((url) => url.includes(":3001/") && url.endsWith(".js")),
      ).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await browser?.close();
      for (const p of processes) {
        await stop(p);
      }
    }
  }, 60000);
}
