import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { join, resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import { startDevelopment } from "../../packages/plugin-elysia/src/dev";
import { fixture, ready, start, stop } from "../integration/support";

for (const [appPrefix, nativePath] of [
  ["", false],
  ["/shell", false],
  ["/shell", true],
] as const) {
  test(`HMR updates CSS through deployment and application prefixes (${appPrefix}, native=${nativePath})`, async () => {
    const project = await fixture(
      `export default {
    app: { scope: "demo", name: "hmr" }, basePath: "/demo", federation: false,
    runtimeConfig: { label: "CHEF_HMR_CONFIG" },
    dev: { host: "127.0.0.1", port: 32405 }, server: { host: "127.0.0.1", port: 32405 }, security: { csp: true },
    rsbuild: { configure(config) { config.dev = { ...config.dev, client: { port: 32406 } }; ${nativePath ? `config.plugins.push({name:'native-hmr',setup(api){api.modifyRsbuildConfig({order:'post',handler(config){config.dev.client.path='/updates';}});}});` : ""} } }
  };`,
      `import "./style.css"; import { getRuntimeConfig } from ${JSON.stringify(resolve("packages/runtime/dist/index.js"))};
       import { value } from './value';
       const config = getRuntimeConfig();
       document.body.textContent = value + ':' + config.label;
       import.meta.webpackHot.accept('./value', () => { if (config !== getRuntimeConfig()) throw new Error('config changed'); document.body.textContent = value + ':' + getRuntimeConfig().label; });`,
    );
    const stylesheet = join(project.root, "src/style.css");
    let process: ReturnType<typeof start> | undefined;
    let gateway: Awaited<ReturnType<typeof startDevelopment>> | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

    try {
      await writeFile(stylesheet, "body { --version: before; }");
      await writeFile(
        join(project.root, "src/value.ts"),
        'export const value = "before";',
      );
      process = start(project.root, ["dev"], {
        CHEF_DEPLOYMENT_PREFIX: "/feature-42",
        CHEF_APP_PREFIX: appPrefix,
        CHEF_HMR_CONFIG: "snapshot",
      });
      await ready(32405, process, "/demo/");
      gateway = await startDevelopment(
        { host: "127.0.0.1", port: 32406 },
        {
          command: "dev",
          mode: "development",
          options: {},
          logger: { info() {}, warn() {}, error() {} },
        },
        {
          middlewares(_request, response) {
            response.writeHead(404);
            response.end();
          },
          connectWebSocket() {},
          async afterListen() {},
        },
        "/gateway-hmr",
        [{ from: `/feature-42${appPrefix}`, to: "http://127.0.0.1:32405" }],
      );
      const redirect = await fetch(
        `http://127.0.0.1:32406/feature-42${appPrefix}/`,
        {
          redirect: "manual",
        },
      );
      expect(redirect.status).toBe(302);
      expect(redirect.headers.get("location")).toBe(
        `/feature-42${appPrefix}/demo/`,
      );
      browser = await chromium.launch();
      const page = await browser.newPage();
      const sockets: string[] = [];
      page.on("websocket", (socket) =>
        sockets.push(
          new URL(socket.url()).origin + new URL(socket.url()).pathname,
        ),
      );
      await page.goto(
        `http://127.0.0.1:32406/feature-42${appPrefix}/demo/deep/route`,
      );
      await page.waitForFunction(
        () =>
          getComputedStyle(document.body)
            .getPropertyValue("--version")
            .trim() === "before",
      );
      await page.evaluate(() => {
        document.documentElement.dataset.persistent = "same-document";
      });
      await writeFile(stylesheet, "body { --version: after; }");
      await page.waitForFunction(
        () =>
          getComputedStyle(document.body)
            .getPropertyValue("--version")
            .trim() === "after",
        null,
        { timeout: 10000 },
      );
      expect(
        await page.evaluate(() => document.documentElement.dataset.persistent),
      ).toBe("same-document");
      await writeFile(
        join(project.root, "src/value.ts"),
        'export const value = "after";',
      );
      await page.waitForFunction(
        () => document.body.textContent === "after:snapshot",
        undefined,
        { timeout: 10000 },
      );
      expect(
        await page.evaluate(() => document.documentElement.dataset.persistent),
      ).toBe("same-document");
      expect(sockets).toContain(
        `ws://127.0.0.1:32406/feature-42${appPrefix}${nativePath ? "/updates" : "/demo/rsbuild-hmr"}`,
      );
    } finally {
      await browser?.close();
      await gateway?.close();
      if (process) {
        await stop(process);
      }
      await project.close();
    }
  }, 30000);
}
