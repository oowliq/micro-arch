import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { fixture, ready, start, stop } from "../integration/support";

for (const mode of ["dev", "preview"] as const) {
  test(`configured runtime plugins execute in order with options (${mode})`, async () => {
    const port = 32651;
    const project = await fixture(
      `export default {
        app: { scope: "demo", name: "runtime-plugins" },
        dev: { host: "127.0.0.1", port: ${port} },
        server: { host: "127.0.0.1", port: ${port} },
        federation: { runtimePlugins: [
          "./runtime.ts",
          ["@example/runtime-plugin", { label: "configured", nested: { enabled: true } }]
        ] }
      };`,
      "document.body.textContent = JSON.stringify(globalThis.runtimePluginEvents);",
    );
    let process: ReturnType<typeof start> | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

    try {
      await writeFile(
        join(project.root, "runtime.ts"),
        `
        export default function () {
          return {
            name: "example:first",
            beforeInit(args) {
              globalThis.runtimePluginEvents = [
                args.userOptions.plugins.map(plugin => plugin.name), "first"
              ];
              return args;
            }
          };
        }
      `,
      );
      const packageRoot = join(
        project.root,
        "node_modules/@example/runtime-plugin",
      );
      await mkdir(packageRoot, { recursive: true });
      await writeFile(
        join(packageRoot, "package.json"),
        JSON.stringify({ type: "module", exports: "./index.js" }),
      );
      await writeFile(
        join(packageRoot, "index.js"),
        `
        export default function (options) {
          return {
            name: "example:second",
            beforeInit(args) {
              globalThis.runtimePluginEvents.push(options);
              return args;
            }
          };
        }
      `,
      );

      if (mode === "preview") {
        const result = await start(resolve("."), [
          "build",
          "--root",
          project.root,
        ]).result();
        expect(result.code, result.err).toBe(0);
      }

      process = start(resolve("."), [mode, "--root", project.root]);
      await ready(port, process);
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${port}/`);
      await page.waitForFunction(() =>
        document.body.textContent?.includes("configured"),
      );
      const [pluginNames, ...events] = JSON.parse(
        (await page.locator("body").textContent()) ?? "",
      );
      const expectedPlugins = [
        "chef:deployment",
        ...(mode === "dev" ? ["chef:development-sharing"] : []),
        "example:first",
        "example:second",
      ];
      expect(pluginNames.slice(0, expectedPlugins.length)).toEqual(
        expectedPlugins,
      );
      expect(events).toEqual([
        "first",
        { label: "configured", nested: { enabled: true } },
      ]);
      expect(errors).toEqual([]);
    } finally {
      await browser?.close();
      if (process) {
        await stop(process);
      }
      await project.close();
    }
  }, 60000);
}
