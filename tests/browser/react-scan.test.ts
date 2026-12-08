import { expect, test } from "bun:test";
import { symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { fixture, ready, start, stop } from "../integration/support";

for (const scenario of ["dev-enabled", "dev-disabled", "preview"] as const) {
  test(`React Scan is opt-in and dev-only: ${scenario}`, async () => {
    const enabled = scenario === "dev-enabled";
    const project = await fixture(
      `export default {
        app: { scope: 'demo', name: 'scan' },
        basePath: '/demo/scan',
        dev: { host: '127.0.0.1', port: 32621 }, server: { host: '127.0.0.1', port: 32621 },
        security: { csp: true },
        federation: false,
      };`,
      `import { createElement, useState } from 'react';
       import { createRoot } from 'react-dom/client';
       document.documentElement.dataset.scanAtStartup = String('reactScan' in globalThis);
       if ('reactScan' in globalThis) {
         globalThis.reactScan({ onRender() { document.documentElement.dataset.scanned = 'true'; } });
       }
       const root = document.createElement('div');
       document.body.append(root);
       function Counter() {
         const [count, setCount] = useState(0);
         return createElement('button', { onClick: () => setCount(count + 1) }, 'Count: ' + count);
       }
       createRoot(root).render(createElement(Counter));`,
    );
    let server: ReturnType<typeof start> | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

    try {
      await symlink(
        resolve("examples/remote/node_modules"),
        join(project.root, "node_modules"),
        process.platform === "win32" ? "junction" : "dir",
      );
      await writeFile(
        join(project.root, ".env.development"),
        `CHEF_REACT_SCAN=${enabled ? "1" : "0"}\n`,
      );

      if (scenario === "preview") {
        const build = await start(project.root, ["build"], {
          CHEF_REACT_SCAN: "1",
        }).result();

        expect(build.code, build.out + build.err).toBe(0);

        for await (const asset of new Bun.Glob("**/*.{js,html}").scan({
          cwd: join(project.root, "dist"),
          absolute: true,
        })) {
          expect(await Bun.file(asset).text()).not.toContain("react-scan");
        }
      }

      server = start(
        project.root,
        [scenario === "preview" ? "preview" : "dev"],
        scenario === "preview" ? { CHEF_REACT_SCAN: "1" } : {},
      );
      await ready(32621, server, "/demo/scan/");
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      const scanRequests: string[] = [];

      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => {
        if (request.url().includes("react-scan")) {
          scanRequests.push(request.url());
        }
      });
      await page.goto("http://127.0.0.1:32621/demo/scan/");
      await page.getByRole("button", { name: "Count: 0", exact: true }).click();
      await page
        .getByRole("button", { name: "Count: 1", exact: true })
        .waitFor();
      expect(
        await page.evaluate(
          () => document.documentElement.dataset.scanAtStartup,
        ),
      ).toBe(String(enabled));

      if (enabled) {
        await page.waitForFunction(
          () => document.documentElement.dataset.scanned === "true",
        );
        await page
          .locator("#react-scan-toolbar-root")
          .waitFor({ state: "attached" });
        expect(scanRequests).toEqual([
          "http://127.0.0.1:32621/demo/scan/static/js/react-scan.js",
        ]);
      } else {
        expect(scanRequests).toEqual([]);
        expect(await page.locator("#react-scan-toolbar-root").count()).toBe(0);
      }

      expect(errors).toEqual([]);
    } finally {
      await browser?.close();

      if (server) {
        await stop(server);
      }

      await project.close();
    }
  }, 45000);
}
