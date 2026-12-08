import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "../integration/support";

for (const scenario of [
  { command: "dev", reportOnly: false },
  { command: "preview", reportOnly: false },
  { command: "preview", reportOnly: true },
] as const) {
  test(`CSP allows configured resources and reports violations (${scenario.command}, reportOnly=${scenario.reportOnly})`, async () => {
    const hits: string[] = [];
    const resources = () =>
      Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
          const url = new URL(request.url);
          hits.push(url.href);
          return url.pathname.endsWith(".js")
            ? new Response(
                "document.documentElement.dataset.external = 'loaded';",
                { headers: { "content-type": "text/javascript" } },
              )
            : new Response(
                '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
                { headers: { "content-type": "image/svg+xml" } },
              );
        },
      });
    const allowed = resources();
    const denied = resources();
    const allowedOrigin = `http://127.0.0.1:${allowed.port}`;
    const deniedOrigin = `http://127.0.0.1:${denied.port}`;
    const project = await fixture(
      `export default {
      app: { scope: "test", name: "csp" }, federation: false,
      basePath: "/app", dev: { host: "127.0.0.1", port: 31950 }, server: { host: "127.0.0.1", port: 31950 },
      security: { csp: { reportOnly: ${scenario.reportOnly}, directives: {
        imgSrc: ["'self'", "${allowedOrigin}"], scriptSrc: ["'self'", "${allowedOrigin}"]
      } } }
    };`,
      `
      (async () => {
      const load = (tag, url) => new Promise(resolve => {
        const element = document.createElement(tag);
        element.onload = () => resolve('loaded');
        element.onerror = () => resolve('blocked');
        element.src = url;
        document.body.append(element);
      });
      const results = await Promise.all([
        load('img', '${allowedOrigin}/allowed.svg'), load('script', '${allowedOrigin}/allowed.js'),
        load('img', '${deniedOrigin}/denied.svg'), load('script', '${deniedOrigin}/denied.js'),
      ]);
      const inline = document.createElement('script');
      inline.textContent = "document.documentElement.dataset.inline = 'executed'";
      document.body.append(inline);
      try { globalThis.eval("document.documentElement.dataset.evaluated = 'executed'"); } catch {}
      document.documentElement.dataset.worker = await new Promise(resolve => {
        try {
          const worker = new Worker('/app/worker.js');
          worker.onmessage = () => { worker.terminate(); resolve('loaded'); };
          worker.onerror = () => { worker.terminate(); resolve('blocked'); };
        } catch { resolve('blocked'); }
      });
      const lazy = await import('./lazy');
      document.documentElement.dataset.lazy = lazy.value;
      document.documentElement.dataset.results = JSON.stringify(results);
      })();
    `,
    );
    let server: ReturnType<typeof start> | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

    try {
      await writeFile(
        join(project.root, "src/lazy.ts"),
        'export const value = "dynamic chunk";',
      );
      await mkdir(join(project.root, "public"));
      await writeFile(
        join(project.root, "public/worker.js"),
        'postMessage("worker executed");',
      );
      if (scenario.command === "preview") {
        const build = await start(project.root, ["build"]).result();
        expect(build.code, build.err).toBe(0);
      }
      server = start(project.root, [scenario.command]);
      await ready(31950, server, "/app");
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          document.documentElement.dataset.violations = `${document.documentElement.dataset.violations ?? ""}|${event.effectiveDirective}:${event.disposition}`;
        });
      });
      const response = await page.goto(
        "http://127.0.0.1:31950/app/nested/page",
      );
      const header = scenario.reportOnly
        ? "content-security-policy-report-only"
        : "content-security-policy";
      expect(response?.headers()[header]).toContain("default-src 'none'");
      await page.waitForFunction(
        () => document.documentElement.dataset.results,
        null,
        { timeout: 15000 },
      );
      const observed = await page.evaluate(() => ({
        ...document.documentElement.dataset,
      }));
      expect(JSON.parse(observed.results ?? "[]")).toEqual([
        "loaded",
        "loaded",
        scenario.reportOnly ? "loaded" : "blocked",
        scenario.reportOnly ? "loaded" : "blocked",
      ]);
      expect(observed.inline).toBe(
        scenario.reportOnly ? "executed" : undefined,
      );
      expect(observed.evaluated).toBe(
        scenario.reportOnly ? "executed" : undefined,
      );
      expect(observed.lazy).toBe("dynamic chunk");
      expect(observed.worker).toBe(scenario.reportOnly ? "loaded" : "blocked");
      expect(observed.violations).toContain(
        `img-src:${scenario.reportOnly ? "report" : "enforce"}`,
      );
      expect(hits.filter((url) => url.startsWith(deniedOrigin)).length).toBe(
        scenario.reportOnly ? 2 : 0,
      );
      expect(errors).toEqual([]);
    } finally {
      await browser?.close();
      if (server) {
        await stop(server);
      }
      allowed.stop(true);
      denied.stop(true);
      await project.close();
    }
  }, 60000);
}

for (const command of ["dev", "preview"] as const) {
  test(`CSP host loads federation remote and its dynamic chunk (${command})`, async () => {
    const remote = await fixture(`export default {
      app: { scope: "test", name: "remote" }, dev: { host: "127.0.0.1", port: 31952 }, server: { host: "127.0.0.1", port: 31952 },
      security: { csp: true }, federation: { exposes: { "./value": "./src/value.ts" } },
      rsbuild: { configure(config) { config.server.cors = { origin: ["http://127.0.0.1:31951"] }; } }
    };`);
    const host = await fixture(
      `export default {
      app: { scope: "test", name: "host" }, dev: { host: "127.0.0.1", port: 31951 }, server: { host: "127.0.0.1", port: 31951 },
      security: { csp: { directives: {
        scriptSrc: ["'self'", "http://127.0.0.1:31952"], connectSrc: ["'self'", "http://127.0.0.1:31952"]
      } } }, federation: { remotes: [{ name: "@test/remote", entry: "http://127.0.0.1:31952/mf-manifest.json" }] }
    };`,
      `import('@test/remote/value').then(async (remote) => { document.body.textContent = await remote.value(); });`,
    );
    const processes: ReturnType<typeof start>[] = [];
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      await writeFile(
        join(remote.root, "src/value.ts"),
        'export async function value() { return (await import("./lazy")).value; }',
      );
      await writeFile(
        join(remote.root, "src/lazy.ts"),
        'export const value = "remote dynamic chunk";',
      );
      if (command === "preview") {
        for (const project of [remote, host]) {
          const build = await start(project.root, ["build"]).result();
          expect(build.code, build.err).toBe(0);
        }
      }
      const remoteProcess = start(remote.root, [command]);
      processes.push(remoteProcess);
      const hostProcess = start(host.root, [command]);
      processes.push(hostProcess);
      await ready(31952, remoteProcess);
      await ready(31951, hostProcess);
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("http://127.0.0.1:31951/");
      await page.waitForFunction(
        () => document.body.textContent === "remote dynamic chunk",
      );
      expect(errors).toEqual([]);
    } finally {
      await browser?.close();
      for (const process of processes) {
        await stop(process);
      }
      await host.close();
      await remote.close();
    }
  }, 60000);
}

for (const command of ["dev", "preview"] as const) {
  test(`custom Elysia HTML enforces the shared CSP in the browser (${command})`, async () => {
    const project = await fixture(
      `export default {
      app: { scope: "test", name: "csp" }, federation: false,
      dev: { host: "127.0.0.1", port: 31955 }, server: { host: "127.0.0.1", port: 31955 }, basePath: "/app", security: { csp: true }
    };`,
      undefined,
      `export default { routes(app) { return app.get('/custom', () => new Response(
      '<!doctype html><html><body><script>document.body.dataset.inline = "executed"</script><script src="/app/runtime.js"></script></body></html>',
      {headers:{'content-type':'text/html'}}
    )); } };`,
    );
    let server: ReturnType<typeof start> | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      await mkdir(join(project.root, "public"));
      await writeFile(
        join(project.root, "public/runtime.js"),
        'document.body.dataset.external = "executed";',
      );
      if (command === "preview") {
        const build = await start(project.root, ["build"]).result();
        expect(build.code, build.err).toBe(0);
      }
      server = start(project.root, [command]);
      await ready(31955, server, "/app/custom");
      browser = await chromium.launch();
      const page = await browser.newPage();
      await page.goto("http://127.0.0.1:31955/app/custom");
      await page.waitForFunction(
        () => document.body.dataset.external === "executed",
      );
      expect(
        await page.evaluate(() => document.body.dataset.inline),
      ).toBeUndefined();
    } finally {
      await browser?.close();
      if (server) {
        await stop(server);
      }
      await project.close();
    }
  }, 30000);
}
