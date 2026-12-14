import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { join, resolve } from "node:path";
import { fixture, start } from "../integration/support";
import { startProduction } from "../../packages/plugin-elysia/src/production";

const rsbuildUrl = new URL(
  "../../packages/plugin-rsbuild/node_modules/@rsbuild/core/dist/index.js",
  import.meta.url,
).href;
const federationUrl = new URL(
  "../../packages/plugin-module-federation/node_modules/@module-federation/rsbuild-plugin/dist/index.js",
  import.meta.url,
).href;
const runtime = JSON.stringify(resolve("packages/runtime/dist/index.js"));

test("a Chef remote uses a legacy local host proxy for HTTP and WebSocket cookies", async () => {
  const remote = await fixture(
    `export default {
      app: { scope: 'demo', name: 'layout' }, basePath: '/demo-layout',
      federation: { exposes: { './probe': './src/index.ts' } }
    };`,
    `import { appUrl } from ${runtime};
    export async function probe() {
      const httpUrl = appUrl('/api/session?probe=http');
      const response = await fetch(httpUrl);
      const httpCookie = await response.text();
      const address = new URL(appUrl('/api/events?probe=websocket'));
      address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = address.href;
      const wsCookie = await new Promise((resolve, reject) => {
        const socket = new WebSocket(wsUrl);
        const timeout = setTimeout(() => { socket.close(); reject(new Error('WebSocket timeout')); }, 5000);
        socket.onmessage = event => { clearTimeout(timeout); socket.close(); resolve(event.data); };
        socket.onerror = () => { clearTimeout(timeout); socket.close(); reject(new Error('WebSocket failed')); };
      });
      return { httpUrl, httpCookie, wsUrl, wsCookie };
    }`,
  );
  const host = await fixture(
    "export default {};",
    `if (!location.search.includes('plain')) {
      window.__MAIN_MFE_BASE_PATH = '/demo-shell';
    }
    import('@demo/layout/probe').then(remote => remote.probe()).then(result => {
      document.body.textContent = JSON.stringify(result);
      document.body.id = 'result';
    }).catch(error => { document.body.textContent = error.message; document.body.id = 'error'; });`,
  );
  const upstreamRequests: Array<{ path: string; cookie: string | null }> = [];
  const upstream = Bun.serve<{ cookie: string }>({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/demo-layout/api/")) {
        const cookie = request.headers.get("cookie");
        upstreamRequests.push({ path: `${url.pathname}${url.search}`, cookie });
        if (url.pathname === "/demo-layout/api/events") {
          if (
            server.upgrade(request, { data: { cookie: cookie ?? "anonymous" } })
          ) {
            return;
          }
          return new Response("Upgrade required", { status: 400 });
        }
        return new Response(cookie ?? "anonymous", {
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      }
      return new Response(
        Bun.file(
          join(remote.root, "dist", url.pathname.slice("/demo-layout/".length)),
        ),
        { headers: { "Access-Control-Allow-Origin": "*" } },
      );
    },
    websocket: {
      open(socket) {
        socket.send(socket.data.cookie);
      },
      message() {},
    },
  });
  let local: Awaited<ReturnType<typeof startProduction>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

  try {
    const built = await start(remote.root, ["build"], {
      CHEF_TYPES_DISABLED: "1",
    }).result();
    expect(built.code, built.err).toBe(0);
    const { createRsbuild } = await import(rsbuildUrl);
    const { pluginModuleFederation } = await import(federationUrl);
    const rsbuild = await createRsbuild({
      cwd: host.root,
      config: {
        mode: "production",
        logLevel: "error",
        source: { entry: { index: "./src/index.ts" } },
        output: { assetPrefix: "/host-assets/" },
        plugins: [
          pluginModuleFederation({
            name: "demo_shell",
            dts: false,
            dev: false,
            remotes: {
              "@demo/layout": `demo_layout@${upstream.url.origin}/demo-layout/mf-manifest.json`,
            },
          }),
        ],
      },
    });
    await rsbuild.build();
    const html = await Bun.file(join(host.root, "dist/index.html")).text();
    local = await startProduction(
      {
        routes(app) {
          return app
            .get("/demo-shell/nested/page", ({ query }) => {
              let marker = "";
              if (query.host === "meta") {
                marker = '<meta name="chef-deployment-prefix" content="">';
              } else if (query.host === "bootstrap") {
                marker = '<script data-chef-main-mfe-base-path="/"></script>';
              }
              return new Response(html.replace("<head>", `<head>${marker}`), {
                headers: { "Content-Type": "text/html" },
              });
            })
            .get(
              "/host-assets/*",
              ({ request }) =>
                new Response(
                  Bun.file(
                    join(
                      host.root,
                      "dist",
                      new URL(request.url).pathname.slice(
                        "/host-assets/".length,
                      ),
                    ),
                  ),
                ),
            );
        },
      },
      {
        base: "/",
        host: "localhost",
        port: 32558,
        mode: "production",
        origins: [],
        headers: {},
        silent: true,
        files: [],
        backends: [
          {
            from: "/demo-shell/demo-layout",
            to: `${upstream.url.origin}/demo-layout`,
          },
        ],
      },
      host.root,
    );
    browser = await chromium.launch();
    for (const kind of ["legacy", "meta", "bootstrap", "plain"]) {
      const page = await browser.newPage();
      try {
        await page.context().addCookies([
          {
            name: "Authorization",
            value: "test-session",
            domain: "localhost",
            path: "/",
            httpOnly: true,
            sameSite: "Lax",
          },
        ]);
        upstreamRequests.length = 0;
        await page.goto(
          `http://localhost:32558/demo-shell/nested/page?host=${kind}`,
        );
        await page.waitForSelector("#result, #error");
        expect(await page.locator("#error").count()).toBe(0);
        const result = JSON.parse(
          (await page.locator("#result").textContent()) ?? "null",
        );
        const proxied = kind === "legacy";
        const base = proxied
          ? "http://localhost:32558/demo-shell/demo-layout"
          : `${upstream.url.origin}/demo-layout`;
        const cookie = proxied ? "Authorization=test-session" : "anonymous";
        expect(result).toEqual({
          httpUrl: `${base}/api/session?probe=http`,
          httpCookie: cookie,
          wsUrl: `${base.replace(/^http:/, "ws:")}/api/events?probe=websocket`,
          wsCookie: cookie,
        });
        expect(upstreamRequests).toEqual([
          {
            path: "/demo-layout/api/session?probe=http",
            cookie: proxied ? cookie : null,
          },
          {
            path: "/demo-layout/api/events?probe=websocket",
            cookie: proxied ? cookie : null,
          },
        ]);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await local?.close();
    upstream.stop(true);
    await host.close();
    await remote.close();
  }
}, 60000);
