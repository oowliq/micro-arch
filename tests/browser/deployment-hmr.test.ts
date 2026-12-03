import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { startDevelopment } from "../../packages/plugin-elysia/src/dev";
import { fixture, ready, start, stop } from "../integration/support";

test("HMR updates CSS through a gateway that strips the deployment prefix", async () => {
  const project = await fixture(
    `export default {
    app: { scope: "demo", name: "hmr" }, basePath: "/demo", federation: false,
    server: { host: "127.0.0.1", port: 32405 }, security: { csp: true },
    rsbuild: { configure(config) { config.dev = { ...config.dev, client: { port: 32406 } }; } }
  };`,
    'import "./style.css"; document.body.textContent = "ready";',
  );
  const stylesheet = join(project.root, "src/style.css");
  let process: ReturnType<typeof start> | undefined;
  let gateway: Awaited<ReturnType<typeof startDevelopment>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

  try {
    await writeFile(stylesheet, "body { --version: before; }");
    process = start(project.root, ["dev"], {
      CHEF_DEPLOYMENT_PREFIX: "/feature-42",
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
      [{ from: "/feature-42", to: "http://127.0.0.1:32405" }],
    );
    const redirect = await fetch("http://127.0.0.1:32406/feature-42/", {
      redirect: "manual",
    });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get("location")).toBe("/feature-42/demo/");
    browser = await chromium.launch();
    const page = await browser.newPage();
    const sockets: string[] = [];
    page.on("websocket", (socket) =>
      sockets.push(
        new URL(socket.url()).origin + new URL(socket.url()).pathname,
      ),
    );
    await page.goto("http://127.0.0.1:32406/feature-42/demo/deep/route");
    await page.waitForFunction(
      () =>
        getComputedStyle(document.body).getPropertyValue("--version").trim() ===
        "before",
    );
    await page.evaluate(() => {
      document.documentElement.dataset.persistent = "same-document";
    });
    await writeFile(stylesheet, "body { --version: after; }");
    await page.waitForFunction(
      () =>
        getComputedStyle(document.body).getPropertyValue("--version").trim() ===
        "after",
      null,
      { timeout: 10000 },
    );
    expect(
      await page.evaluate(() => document.documentElement.dataset.persistent),
    ).toBe("same-document");
    expect(sockets).toContain("ws://127.0.0.1:32406/feature-42/rsbuild-hmr");
  } finally {
    await browser?.close();
    await gateway?.close();
    if (process) {
      await stop(process);
    }
    await project.close();
  }
}, 30000);
