import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { join, resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import { fixture, ready, start, stop } from "../integration/support";

const runtime = JSON.stringify(resolve("packages/runtime/dist/index.js"));
const proxyModule = resolve("packages/server-feature-proxy/dist/index.js");
const proxyRuntime = resolve("packages/server-feature-proxy/dist/runtime.js");

test("standalone feature proxy loads nested feature → default → feature MFE, CSS, chunks and API", async () => {
  const projects: Awaited<ReturnType<typeof fixture>>[] = [];
  const processes: ReturnType<typeof start>[] = [];
  const upstreamRequests: string[] = [];
  const ports: Record<string, number> = { a: 32661, b: 32662, c: 32663 };
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      upstreamRequests.push(`${request.method} ${url.pathname}`);
      const cookie = request.headers.get("cookie") ?? "";
      const user = /(?:^|; )session=(Alice|Bob)(?:;|$)/.exec(cookie)?.[1];
      if (!user) {
        return new Response("unauthorized", { status: 401 });
      }
      const match = /^\/(feature-42\/)?demo-([abc])(\/.*)$/.exec(url.pathname);
      if (!match || Boolean(match[1]) !== (match[2] !== "b")) {
        return new Response("not deployed", { status: 404 });
      }
      const name = match[2];
      const cookiePath = `${match[1] ? "/feature-42" : ""}/demo-${name}`;
      if (match[3] === "/api/login" || match[3] === "/api/logout") {
        const value = match[3] === "/api/logout" ? "; Max-Age=0" : user;
        return new Response("ok", {
          headers: {
            "set-cookie": `child_${name}=${value}; Path=${cookiePath}; HttpOnly; SameSite=Lax`,
          },
        });
      }
      if (match[3] === "/api" && !cookie.includes(`child_${name}=${user}`)) {
        return new Response("missing scoped cookie", { status: 401 });
      }
      const response = await fetch(
        new Request(
          `http://127.0.0.1:${ports[match[2]]}${match[3]}${url.search}`,
          request,
        ),
        { redirect: "manual", decompress: false },
      );
      if (match[3] === "/mf-manifest.json") {
        const headers = new Headers(response.headers);
        headers.append(
          "set-cookie",
          `child_${name}=${user}; Path=${cookiePath}; HttpOnly; SameSite=Lax`,
        );
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      }
      return response;
    },
  });
  const gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith("/feature-42/demo-shell/")) {
        return fetch(
          new Request(
            `${upstream.url.origin}${url.pathname}${url.search}`,
            request,
          ),
          { redirect: "manual", decompress: false },
        );
      }
      let path = url.pathname.slice("/feature-42".length);
      if (path.startsWith("/demo-shell/")) {
        path = path.slice("/demo-shell".length);
      }
      const headers = new Headers(request.headers);
      headers.set("x-forwarded-host", url.host);
      headers.set("x-forwarded-proto", "http");
      return fetch(
        new Request(`http://127.0.0.1:32660${path}${url.search}`, {
          method: request.method,
          headers,
          body: request.body,
        }),
        { redirect: "manual", decompress: false },
      );
    },
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    for (const [name, dependency] of [
      ["c", ""],
      ["b", "c"],
      ["a", "b"],
    ]) {
      const project = await fixture(
        `export default {app:{scope:'demo',name:${JSON.stringify(name)}},server:{host:'127.0.0.1',port:${ports[name]}},federation:{exposes:{'./load':'./src/index.ts'},remotes:${JSON.stringify(dependency ? [`@demo/${dependency}`] : [])}}};`,
        `import {appUrl} from ${runtime};
        export async function load() {
          const lazy = await import('./lazy');
          const response = await fetch(appUrl('/api?q=1'), {method:'POST',body:'${name}'});
          if (!response.ok) throw new Error('API ' + response.status);
          const own = {name:'${name}',lazy:lazy.value,api:await response.json()};
          return [own, ...${dependency ? `await (await import('@demo/${dependency}/load')).load()` : "[]"}];
        }`,
        `export default {routes(app){return app.post('/api',({body,query})=>({body,q:query.q,source:${JSON.stringify(name === "b" ? "default" : "feature")}}));}};`,
      );
      projects.push(project);
      await writeFile(
        join(project.root, "src/lazy.ts"),
        `import './lazy.css'; export const value='chunk-${name}';`,
      );
      await writeFile(
        join(project.root, "src/lazy.css"),
        `body { --feature-${name}: loaded; }`,
      );
      const build = await start(project.root, ["build"], {
        CHEF_TYPES_DISABLED: "true",
      }).result();
      expect(build.code, build.err).toBe(0);
      const process = start(project.root, ["preview"], {
        CHEF_DEPLOYMENT_PREFIX: name === "b" ? "" : "/feature-42",
        CHEF_APP_PREFIX: `/demo-${name}`,
      });
      processes.push(process);
      await ready(ports[name], process, "/mf-manifest.json");
    }
    const host = await fixture(
      `import preset from './preset'; export default {preset,app:{scope:'demo',name:'shell'},server:{host:'127.0.0.1',port:32660},federation:{remotes:['@demo/a']}};`,
      `globalThis.__FEDERATION__.__INSTANCES__.find(instance=>instance.name==='demo_shell').preloadRemote([{nameOrAlias:'@demo/a',depsRemote:true}]).then(()=>import('@demo/a/load')).then(m=>m.load()).then(value=>{document.body.textContent=JSON.stringify(value);document.body.dataset.ready='true';}).catch(error=>{document.body.textContent=error.stack;document.body.dataset.error='true';});`,
    );
    projects.push(host);
    await writeFile(
      join(host.root, "preset.ts"),
      `
      import {createDefaultPreset,definePreset} from ${JSON.stringify(resolve("packages/cli/dist/index.js"))};
      export default definePreset({extends:createDefaultPreset(),
        server:{modules:[import.meta.resolve(${JSON.stringify(proxyModule)})]},
        federation:{runtimePlugins:[import.meta.resolve(${JSON.stringify(proxyRuntime)})]},
      });
    `,
    );
    // The only runtime setting is the deployment prefix; origin comes from ingress.
    const build = await start(host.root, ["build"], {
      CHEF_TYPES_DISABLED: "true",
      CHEF_DEPLOYMENT_PREFIX: "",
    }).result();
    expect(build.code, build.err).toBe(0);
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(host.root, "dist/server/index.js"),
      ],
      {
        cwd: host.root,
        env: {
          ...process.env,
          CHEF_DEPLOYMENT_PREFIX: "/feature-42",
          CHEF_APP_PREFIX: "/demo-shell",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const out = new Response(child.stdout).text();
    const err = new Response(child.stderr).text();
    const running = {
      p: child,
      async result() {
        return { code: await child.exited, out: await out, err: await err };
      },
    };
    processes.push(running);
    await ready(32660, running);
    browser = await chromium.launch();
    for (const user of ["Alice", "Bob"]) {
      const context = await browser.newContext();
      await context.addCookies([
        {
          name: "session",
          value: user,
          url: gateway.url.origin,
          httpOnly: true,
        },
      ]);
      const page = await context.newPage();
      const browserRequests: string[] = [];
      page.on("request", (request) =>
        browserRequests.push(new URL(request.url()).pathname),
      );
      await page.goto(`${gateway.url.origin}/feature-42/demo-shell/`);
      await page.waitForFunction(
        () => document.body.dataset.ready || document.body.dataset.error,
        undefined,
        { timeout: 15_000 },
      );
      const body = await page.locator("body").textContent();
      expect(
        await page.locator("body").getAttribute("data-error"),
        body ?? "",
      ).toBeNull();
      const result = JSON.parse(body ?? "");
      expect(result).toEqual(
        ["a", "b", "c"].map((name) => ({
          name,
          lazy: `chunk-${name}`,
          api: {
            body: name,
            q: "1",
            source: name === "b" ? "default" : "feature",
          },
        })),
      );
      for (const name of ["a", "b", "c"]) {
        expect(
          await page.evaluate(
            (name) =>
              getComputedStyle(document.body)
                .getPropertyValue(`--feature-${name}`)
                .trim(),
            name,
          ),
        ).toBe("loaded");
      }
      expect(
        upstreamRequests.filter(
          (path) => path === "GET /feature-42/demo-b/mf-manifest.json",
        ),
      ).toHaveLength(user === "Alice" ? 1 : 2);
      expect(upstreamRequests).toContain("GET /demo-b/mf-manifest.json");
      expect(upstreamRequests).toContain("POST /demo-b/api");
      expect(upstreamRequests).toContain("POST /feature-42/demo-c/api");
      expect(
        upstreamRequests.some((path) => path === "POST /feature-42/demo-b/api"),
      ).toBe(false);
      expect(
        browserRequests.some((path) =>
          /^\/(feature-42\/)?demo-[abc]\//.test(path),
        ),
      ).toBe(false);
      for (const name of ["a", "b", "c"]) {
        const mount = `/feature-42/demo-shell/__chef/feature-proxy/${Buffer.from(`/demo-${name}`).toString("base64url")}`;
        expect(browserRequests).toContain(`${mount}/mf-manifest.json`);
        expect(
          (await context.cookies()).find(
            (cookie) => cookie.name === `child_${name}`,
          ),
        ).toMatchObject({ value: user, path: mount, httpOnly: true });
        const status = await page.evaluate(
          async (mount) => {
            await fetch(`${mount}/api/logout`, { method: "POST" });
            const loggedOut = (await fetch(`${mount}/api`, { method: "POST" }))
              .status;
            await fetch(`${mount}/api/login`, { method: "POST" });
            const loggedIn = (await fetch(`${mount}/api`, { method: "POST" }))
              .status;
            return { loggedOut, loggedIn };
          },
          `${mount}/__chef_source/${name === "b" ? "default" : "feature"}`,
        );
        expect(status).toEqual({ loggedOut: 401, loggedIn: 200 });
      }
      await context.close();
    }
  } finally {
    await browser?.close();
    await gateway.stop(true);
    await upstream.stop(true);
    for (const process of processes.reverse()) {
      await stop(process);
    }
    for (const project of projects) {
      await project.close();
    }
  }
}, 120_000);

test("a fresh browser completes a manifest auth redirect through the gateway", async () => {
  const project = await fixture(
    `export default {app:{scope:'demo',name:'login'},server:{host:'127.0.0.1',port:32665,modules:[${JSON.stringify(proxyModule)}]}};`,
    `document.body.textContent='ready';`,
  );
  let running: ReturnType<typeof start> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let logins = 0;
  let nonce = 0;
  const publicServer = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/feature-42/demo-login/")) {
        const headers = new Headers(request.headers);
        headers.set("x-forwarded-host", url.host);
        headers.set("x-forwarded-proto", "http");
        return fetch(
          `http://127.0.0.1:32665${url.pathname.slice("/feature-42/demo-login".length)}`,
          { headers, redirect: "manual", decompress: false },
        );
      }
      if (url.pathname === "/demo-a/mf-manifest.json") {
        if (!(request.headers.get("cookie") ?? "").includes("session=one")) {
          return new Response(null, {
            status: 302,
            headers: {
              location: "/demo-a/login",
              "set-cookie": `nonce=${++nonce}; Path=/demo-a; HttpOnly`,
            },
          });
        }
        return Response.json({
          shared: [],
          metaData: {
            globalName: "demo_a",
            buildInfo: { buildVersion: "1" },
            publicPath: "auto",
            remoteEntry: { name: "remoteEntry.js" },
          },
        });
      }
      if (url.pathname === "/demo-a/login") {
        if (
          !(request.headers.get("cookie") ?? "").includes(`nonce=${nonce}`) ||
          request.headers.get("cookie")?.includes("__chef_feature_route")
        ) {
          return new Response("invalid nonce", { status: 401 });
        }
        logins++;
        return Response.json(
          { login: true },
          {
            headers: {
              "set-cookie": "session=one; Path=/demo-a; HttpOnly; SameSite=Lax",
            },
          },
        );
      }
      return new Response(null, { status: 404 });
    },
  });
  try {
    const build = await start(project.root, ["build"], {
      CHEF_TYPES_DISABLED: "true",
    }).result();
    expect(build.code, build.err).toBe(0);
    running = start(project.root, ["preview"], {
      CHEF_DEPLOYMENT_PREFIX: "/feature-42",
      CHEF_APP_PREFIX: "/demo-login",
    });
    await ready(32665, running);
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${publicServer.url.origin}/feature-42/demo-login/`);
    const mount = "/feature-42/demo-login/__chef/feature-proxy/L2RlbW8tYQ";
    const first = await page.evaluate(async (path) => {
      const response = await fetch(`${path}/mf-manifest.json`);
      return {
        url: new URL(response.url).pathname,
        body: await response.json(),
      };
    }, mount);
    expect(first).toEqual({
      url: `${mount}/__chef_source/default/login`,
      body: { login: true },
    });
    expect(logins).toBe(1);
    expect(nonce).toBe(1);
    expect(
      (await page.context().cookies()).find(
        (cookie) => cookie.name === "session",
      ),
    ).toMatchObject({ value: "one", path: mount, httpOnly: true });
    const authenticated = await page.evaluate(
      async (path) => (await fetch(`${path}/mf-manifest.json`)).json(),
      mount,
    );
    expect(authenticated.metaData.globalName).toBe("demo_a");
    expect(
      (await page.context().cookies()).some(
        (cookie) => cookie.name === "__chef_feature_route",
      ),
    ).toBe(false);
  } finally {
    await browser?.close();
    if (running) {
      await stop(running);
    }
    await publicServer.stop(true);
    await project.close();
  }
}, 120_000);

test("runtime and server gateway are inactive on the ordinary stand", async () => {
  const project = await fixture(
    `export default {app:{scope:'demo',name:'inactive'},server:{host:'127.0.0.1',port:32664,modules:[${JSON.stringify(proxyModule)}]},federation:{runtimePlugins:[${JSON.stringify(proxyRuntime)}]}};`,
    `document.body.textContent=JSON.stringify(globalThis.__FEDERATION__.__GLOBAL_PLUGIN__.map(plugin=>plugin.name));`,
  );
  let running: ReturnType<typeof start> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    const build = await start(project.root, ["build"], {
      CHEF_TYPES_DISABLED: "true",
    }).result();
    expect(build.code, build.err).toBe(0);
    browser = await chromium.launch();
    for (const prefix of ["", "/"]) {
      running = start(project.root, ["preview"], {
        CHEF_DEPLOYMENT_PREFIX: prefix,
      });
      await ready(32664, running);
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("http://127.0.0.1:32664/");
      await page.waitForFunction(() => document.body.textContent === "[]");
      expect(await page.locator("body").textContent()).toBe("[]");
      expect(errors).toEqual([]);
      await page.close();
      await stop(running);
      running = undefined;
    }
  } finally {
    await browser?.close();
    if (running) {
      await stop(running);
    }
    await project.close();
  }
}, 120_000);

test("a new page discovers feature while an open page keeps default lazy chunks and API", async () => {
  const projects: Awaited<ReturnType<typeof fixture>>[] = [];
  const processes: ReturnType<typeof start>[] = [];
  const ports = { default: 32666, feature: 32667, host: 32668 };
  let featureAvailable = false;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      let prefix: string;
      let port: number;
      if (url.pathname.startsWith("/feature-42/demo-shell/")) {
        prefix = "/feature-42/demo-shell";
        port = ports.host;
      } else if (
        url.pathname.startsWith("/feature-42/demo-layout/") &&
        featureAvailable
      ) {
        prefix = "/feature-42/demo-layout";
        port = ports.feature;
      } else if (url.pathname.startsWith("/demo-layout/")) {
        prefix = "/demo-layout";
        port = ports.default;
      } else {
        return new Response(null, { status: 404 });
      }
      const headers = new Headers(request.headers);
      headers.set("x-forwarded-host", url.host);
      headers.set("x-forwarded-proto", "http");
      return fetch(
        new Request(
          `http://127.0.0.1:${port}${url.pathname.slice(prefix.length)}${url.search}`,
          {
            method: request.method,
            headers,
            body: request.body,
          },
        ),
        { redirect: "manual", decompress: false },
      );
    },
  });
  try {
    for (const source of ["default", "feature"] as const) {
      const project = await fixture(
        `export default {app:{scope:'demo',name:'layout'},server:{host:'127.0.0.1',port:${ports[source]}},federation:{exposes:{'./load':'./src/index.ts'}}};`,
        `import {appUrl} from ${runtime}; export const version=${JSON.stringify(source)};
        export async function load(){const lazy=await import('./lazy');return {lazy:lazy.version,api:await (await fetch(appUrl('/api'))).text()};}`,
        `export default {routes(app){return app.get('/api',()=>${JSON.stringify(source)});}};`,
      );
      projects.push(project);
      await writeFile(
        join(project.root, "src/lazy.ts"),
        `import './lazy.css'; export const version=${JSON.stringify(source)};`,
      );
      await writeFile(
        join(project.root, "src/lazy.css"),
        `body { --loaded-source: ${source}; }`,
      );
      const build = await start(project.root, ["build"], {
        CHEF_TYPES_DISABLED: "true",
      }).result();
      expect(build.code, build.err).toBe(0);
      const process = start(project.root, ["preview"], {
        CHEF_DEPLOYMENT_PREFIX: source === "feature" ? "/feature-42" : "",
        CHEF_APP_PREFIX: "/demo-layout",
      });
      processes.push(process);
      await ready(ports[source], process, "/mf-manifest.json");
    }
    const host = await fixture(
      `export default {app:{scope:'demo',name:'shell'},server:{host:'127.0.0.1',port:${ports.host},modules:[${JSON.stringify(proxyModule)}]},federation:{remotes:['@demo/layout'],runtimePlugins:[${JSON.stringify(proxyRuntime)}]}};`,
      `import('@demo/layout/load').then(m=>{window.loadLater=m.load; document.body.textContent=m.version;});`,
    );
    projects.push(host);
    const build = await start(host.root, ["build"], {
      CHEF_TYPES_DISABLED: "true",
    }).result();
    expect(build.code, build.err).toBe(0);
    const process = start(host.root, ["preview"], {
      CHEF_DEPLOYMENT_PREFIX: "/feature-42",
      CHEF_APP_PREFIX: "/demo-shell",
    });
    processes.push(process);
    await ready(ports.host, process);
    browser = await chromium.launch();
    const oldPage = await browser.newPage();
    const newPage = await browser.newPage();
    const errors: string[] = [];
    for (const page of [oldPage, newPage]) {
      page.on("pageerror", (error) => errors.push(error.message));
    }
    const url = `${gateway.url.origin}/feature-42/demo-shell/`;
    await oldPage.goto(url);
    await oldPage.waitForFunction(
      () => document.body.textContent === "default",
    );
    featureAvailable = true;
    await newPage.goto(url);
    await newPage.waitForFunction(
      () => document.body.textContent === "feature",
    );
    for (const [page, source] of [
      [oldPage, "default"],
      [newPage, "feature"],
    ] as const) {
      const requests: string[] = [];
      page.on("request", (request) =>
        requests.push(new URL(request.url()).pathname),
      );
      const loaded = await page.evaluate(async () => {
        const load = (
          window as unknown as { loadLater: () => Promise<unknown> }
        ).loadLater;
        return load();
      });
      expect(loaded).toEqual({ lazy: source, api: source });
      expect(
        await page.evaluate(() =>
          getComputedStyle(document.body)
            .getPropertyValue("--loaded-source")
            .trim(),
        ),
      ).toBe(source);
      expect(
        requests.some((path) =>
          path.includes(`/__chef_source/${source}/static/js/`),
        ),
      ).toBe(true);
      expect(
        requests.some((path) => path.endsWith(`/__chef_source/${source}/api`)),
      ).toBe(true);
      expect(
        requests.every((path) => path.includes(`/__chef_source/${source}/`)),
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
    await gateway.stop(true);
    for (const process of processes.reverse()) {
      await stop(process);
    }
    for (const project of projects) {
      await project.close();
    }
  }
}, 120_000);
