import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "../integration/support";

for (const parentMode of ["build", "dev", "nested-dev"] as const) {
  test(`dev loads an undeclared transitive chain through a ${parentMode} parent`, async () => {
    const projects: Awaited<ReturnType<typeof fixture>>[] = [];
    const roots = new Map<string, string>();
    const upstreamRequests: string[] = [];
    let running: ReturnType<typeof start> | undefined;
    const remoteServers: ReturnType<typeof start>[] = [];
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    const gateway = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const { pathname } = new URL(request.url);
        upstreamRequests.push(pathname);
        if (parentMode !== "build" && pathname.startsWith("/demo-a/")) {
          return fetch(
            `http://127.0.0.1:32545${pathname}${new URL(request.url).search}`,
            { decompress: false },
          );
        }
        if (parentMode === "nested-dev" && pathname.startsWith("/demo-b/")) {
          return fetch(
            `http://127.0.0.1:32546${pathname}${new URL(request.url).search}`,
            { decompress: false },
          );
        }
        if (pathname === "/demo-d/api") {
          return new Response("api");
        }
        for (const [prefix, root] of roots) {
          if (pathname.startsWith(`${prefix}/`)) {
            return new Response(
              Bun.file(join(root, "dist", pathname.slice(prefix.length))),
            );
          }
        }
        return new Response("missing", { status: 404 });
      },
    });
    try {
      for (const [name, dependency] of [
        ["d", ""],
        ["c", "d"],
        ["b", "c"],
        ["a", "b"],
      ]) {
        const source = dependency
          ? `export async function value() { const child = await import('@demo/${dependency}/value'); return '${name}:' + await child.value(); }`
          : `import './style.css'; export async function value() { const { suffix } = await import('./lazy'); return 'd:' + suffix + ':' + await (await fetch('/demo-d/api')).text(); }`;
        const project = await fixture(
          `export default {
        app:{scope:'demo',name:'${name}'},basePath:'/demo-${name}',dev:{host:'127.0.0.1',port:${name === "b" ? 32546 : 32545}},
        federation:{devOrigin:${JSON.stringify(gateway.url.origin)},exposes:{'./value':'./src/index.ts'},remotes:${JSON.stringify(dependency ? [`@demo/${dependency}`] : [])}}
      };`,
          source,
        );
        projects.push(project);
        await writeFile(
          join(project.root, "src/style.css"),
          "#result { color: rgb(12, 34, 56); }",
        );
        await writeFile(
          join(project.root, "src/lazy.ts"),
          "export const suffix = 'lazy';",
        );
        const built = await start(project.root, ["build"], {
          CHEF_TYPES_DISABLED: "true",
        }).result();
        expect(built.code, built.err).toBe(0);
        roots.set(`/demo-${name}`, project.root);
        if (
          (name === "a" && parentMode !== "build") ||
          (name === "b" && parentMode === "nested-dev")
        ) {
          const remoteServer = start(project.root, ["dev"], {
            CHEF_TYPES_DISABLED: "true",
          });
          remoteServers.push(remoteServer);
          await ready(
            name === "b" ? 32546 : 32545,
            remoteServer,
            `/demo-${name}/`,
          );
        }
      }
      const host = await fixture(
        `export default {
      app:{scope:'demo',name:'host'},basePath:'/demo-host',dev:{host:'127.0.0.1',port:32544},
      federation:{devOrigin:${JSON.stringify(gateway.url.origin)},remotes:['@demo/a']}
    };`,
        `import('@demo/a/value').then(async ({value}) => { document.body.innerHTML = '<p id="result">' + await value() + '</p>'; });`,
      );
      projects.push(host);
      running = start(host.root, ["dev"], { CHEF_TYPES_DISABLED: "true" });
      await ready(32544, running, "/demo-host/");
      expect(upstreamRequests).toEqual([]);
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      const browserRequests: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("requestfailed", (request) => errors.push(request.url()));
      page.on("response", (response) => {
        browserRequests.push(response.url());
        if (response.status() >= 400) {
          errors.push(`${response.status()} ${response.url()}`);
        }
      });
      await page.goto("http://127.0.0.1:32544/demo-host/");
      await page
        .waitForSelector("#result", { timeout: 15000 })
        .catch((cause) => {
          throw new Error(errors.join("\n"), { cause });
        });
      expect(await page.locator("#result").textContent()).toBe(
        "a:b:c:d:lazy:api",
      );
      expect(
        await page
          .locator("#result")
          .evaluate((element) => getComputedStyle(element).color),
      ).toBe("rgb(12, 34, 56)");
      expect(errors).toEqual([]);
      expect(
        browserRequests.every(
          (url) => new URL(url).origin === "http://127.0.0.1:32544",
        ),
      ).toBe(true);
      expect(upstreamRequests).toContain("/demo-b/mf-manifest.json");
      expect(upstreamRequests).toContain("/demo-c/mf-manifest.json");
      expect(upstreamRequests).toContain("/demo-d/api");
    } finally {
      await browser?.close();
      if (running) {
        await stop(running);
      }
      for (const remoteServer of remoteServers.reverse()) {
        await stop(remoteServer);
      }
      gateway.stop(true);
      for (const project of projects.reverse()) {
        await project.close();
      }
    }
  }, 60000);
}
