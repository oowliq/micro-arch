import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fixture, ready, start, stop } from "../integration/support";

const runtime = JSON.stringify(resolve("packages/runtime/dist/index.js"));

test("host and cross-origin remote load their own config without Chef HTML bootstrap", async () => {
  const remote = await fixture(
    `export default {
    app: { scope: "demo", name: "runtime" }, basePath: "/demo-runtime",
    server: { host: "127.0.0.1", port: 32523 }, runtimeConfig: { label: "CHEF_BROWSER_CONFIG" },
    federation: { exposes: { "./load": "./src/index.ts" } },
    rsbuild: { configure(config) { config.server.cors = { origin: ["http://127.0.0.1:32522"] }; } }
  };`,
    `import { getRuntimeConfig } from ${runtime}; const own = getRuntimeConfig(); export const load = () => { if (own !== getRuntimeConfig() || !Object.isFrozen(own)) throw new Error("unstable config"); return own; }; export const lazy = async () => (await import("./lazy")).load();`,
  );
  const host = await fixture(
    `export default {
    app: { scope: "demo", name: "host" }, basePath: "/host",
    server: { host: "127.0.0.1", port: 32522 }, runtimeConfig: { label: "CHEF_BROWSER_CONFIG" },
    federation: { remotes: [{ name: "@demo/runtime", entry: "http://127.0.0.1:32523/demo-runtime/mf-manifest.json" }] }
  };`,
    `import { getRuntimeConfig } from ${runtime};
    Promise.all([getRuntimeConfig(), import("@demo/runtime/load").then(({load}) => load()), import("@demo/runtime/load").then(({lazy}) => lazy())])
    .then((configs) => { document.body.textContent = configs.map((config) => config.label).join(":"); })
    .catch((error) => { document.body.textContent = error.message; });`,
  );
  const processes: ReturnType<typeof start>[] = [];
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await writeFile(
      join(remote.root, "src/lazy.ts"),
      `import { getRuntimeConfig } from ${runtime}; export const load = () => getRuntimeConfig();`,
    );
    for (const project of [host, remote]) {
      const built = await start(project.root, ["build"]).result();
      expect(built.code, built.err).toBe(0);
    }
    await rm(join(remote.root, "dist/index.html"));
    const hostHtml = join(host.root, "dist/index.html");
    const html = (await readFile(hostHtml, "utf8")).replace(
      /<meta[^>]*name="chef-deployment-prefix"[^>]*>/,
      "",
    );
    await writeFile(hostHtml, html);

    processes.push(
      start(remote.root, ["preview"], { CHEF_BROWSER_CONFIG: "remote" }),
    );
    processes.push(
      start(host.root, ["preview"], { CHEF_BROWSER_CONFIG: "host" }),
    );
    await ready(32523, processes[0], "/demo-runtime/mf-manifest.json");
    await ready(32522, processes[1], "/host/");
    for (const resource of ["mf-manifest.json"]) {
      const response = await fetch(
        `http://127.0.0.1:32523/demo-runtime/${resource}`,
        { headers: { origin: "http://127.0.0.1:32522" } },
      );
      expect(response.headers.get("access-control-allow-origin")).toBe(
        "http://127.0.0.1:32522",
      );
    }
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors: string[] = [];
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text());
      }
    });
    page.on("requestfailed", (request) =>
      errors.push(`${request.url()}: ${request.failure()?.errorText}`),
    );
    page.on("response", (response) => {
      if (response.status() >= 400) {
        errors.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.goto("http://127.0.0.1:32522/host/");
    await page
      .waitForFunction(
        () => document.body.textContent === "host:remote:remote",
        undefined,
        { timeout: 10000 },
      )
      .catch(async (error) => {
        throw new Error(
          `${error}\n${errors.join("\n")}\n${await page.locator("body").textContent()}`,
        );
      });
    expect(
      await page.locator('meta[name="chef-deployment-prefix"]').count(),
    ).toBe(0);
    expect(await page.locator("body").textContent()).toBe("host:remote:remote");
    expect(
      requests.filter(
        (url) => url.includes("chef-runtime") || url.includes("config.js"),
      ),
    ).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
    for (const running of processes) {
      await stop(running);
    }
    await remote.close();
    await host.close();
  }
}, 45000);

test("empty runtime config is frozen and a missing declaration fails without requesting a config", async () => {
  const browser = await chromium.launch();
  try {
    for (const declared of [false, true]) {
      const project = await fixture(
        `export default { app: { scope: 'demo', name: 'empty' }, federation: false, server: { host: '127.0.0.1', port: 32524 }, ${declared ? "runtimeConfig: {}," : ""} };`,
        `import { getRuntimeConfig } from ${runtime}; try { const config = getRuntimeConfig(); document.body.textContent = JSON.stringify(config) + ':' + Object.isFrozen(config); } catch (error) { document.body.textContent = error.message; } document.body.dataset.ready = 'true';`,
      );
      let running: ReturnType<typeof start> | undefined;
      const page = await browser.newPage();
      try {
        const built = await start(project.root, ["build"]).result();
        expect(built.code, built.err).toBe(0);
        running = start(project.root, ["preview"]);
        await ready(32524, running);
        const requests: string[] = [];
        page.on("request", (request) => requests.push(request.url()));
        await page.goto("http://127.0.0.1:32524");
        await page.waitForFunction(
          () => document.body.dataset.ready === "true",
        );
        const text = await page.locator("body").textContent();
        if (declared) {
          expect(text).toBe("{}:true");
        } else {
          expect(text).toContain("Не задана runtime-конфигурация");
        }
        expect(requests.some((url) => url.includes("chef-runtime"))).toBe(
          false,
        );
      } finally {
        await page.close();
        if (running) {
          await stop(running);
        }
        await project.close();
      }
    }
  } finally {
    await browser.close();
  }
}, 30000);
