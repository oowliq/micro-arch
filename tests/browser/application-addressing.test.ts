import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { join, resolve } from "node:path";
import { rm, writeFile } from "node:fs/promises";
import { fixture, ready, start, stop } from "../integration/support";

const runtime = JSON.stringify(resolve("packages/runtime/dist/index.js"));
const serverConfig = `export default { routes(app){app.post('/backend-env', ({body,query}) => ({name:process.env.CHEF_ADDRESS_TEST,body,q:query.q}));}};`;

for (const mode of ["preview", "standalone", "dev", "proxy"] as const) {
  test(`appUrl keeps independent servers through strip ingress and feature deploy (${mode})`, async () => {
    const proxied = mode === "dev" || mode === "proxy";
    const entry = proxied
      ? "http://127.0.0.1:32533/mf-manifest.json"
      : "/demo-layout/mf-manifest.json";
    const source = (
      name: string,
    ) => `import { appUrl,getRuntimeConfig } from ${runtime};
      const mainMfeBasePath = window.__MAIN_MFE_BASE_PATH;
      async function own(){ const url=appUrl('/backend-env?q=1'); const response=await fetch(url,{method:'POST',body:'${name}'}); if(!response.ok)throw new Error('API '+response.status+' '+url); return {api:await response.json(),config:getRuntimeConfig(),url,mainMfeBasePath}; }
    `;
    const host = await fixture(
      `export default {app:{scope:'demo',name:'shell'},dev: { host:'127.0.0.1',port:32532 }, server:{host:'127.0.0.1',port:32532},runtimeConfig:{name:'CHEF_ADDRESS_TEST'},federation:{remotes:[{name:'@demo/layout',entry:${JSON.stringify(entry)}${mode === "dev" ? "" : ",serverProxy:{}"}}]}};`,
      `${source("shell")} import './style.css'; Promise.all([own(),import('@demo/layout/load').then(m=>m.load())]).then(result=>{document.body.textContent=JSON.stringify(result);document.body.dataset.ready='true';}).catch(error=>{document.body.textContent=error.message;document.body.dataset.error='true';});`,
      serverConfig,
    );
    const remote = await fixture(
      `export default {app:{scope:'demo',name:'layout'},dev: { host:'127.0.0.1',port:32533 }, server:{host:'127.0.0.1',port:32533},runtimeConfig:{name:'CHEF_ADDRESS_TEST'},federation:{exposes:{'./load':'./src/index.ts'}}};`,
      `${source("layout")}
      export async function load() {
        await import('./lazy');
        const base = window.__MAIN_MFE_BASE_PATH.replace(/\\/$/, '');
        const legacyUrl = base + '/demo-layout/backend-env';
        const response = await fetch(legacyUrl, { method: 'POST', body: 'legacy' });
        if (!response.ok) { throw new Error('Legacy API ' + response.status + ' ' + legacyUrl); }
        return { ...await own(), legacyUrl, legacyApi: await response.json() };
      }`,
      serverConfig,
    );
    const processes: ReturnType<typeof start>[] = [];
    let gateway: ReturnType<typeof Bun.serve> | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      await writeFile(
        join(host.root, "src/style.css"),
        "body { color: rgb(1, 2, 3); }",
      );
      await writeFile(
        join(remote.root, "src/lazy.ts"),
        "export const value=1;",
      );
      if (mode !== "dev") {
        for (const project of [host, remote]) {
          const build = await start(
            project.root,
            mode === "proxy" ? ["build", "--proxy-remotes"] : ["build"],
            {
              CHEF_TYPES_DISABLED: "true",
              CHEF_APP_PREFIX: "/must-not-be-baked",
              CHEF_DEPLOYMENT_PREFIX: "/must-not-be-baked",
            },
          ).result();
          expect(build.code, build.err).toBe(0);
        }
        await rm(join(remote.root, "dist/index.html"));
      }
      browser = await chromium.launch();
      for (const [appPrefix, deployment] of mode === "dev"
        ? [
            ["", ""],
            ["/demo-shell", "/feature-42"],
          ]
        : [
            ["", ""],
            ["/demo-shell", ""],
            ["/demo-shell", "/feature-42"],
            ["/demo-shell", "/feature-43"],
          ]) {
        for (const [project, name, prefix] of [
          [host, "shell", appPrefix],
          [remote, "layout", "/demo-layout"],
        ] as const) {
          const env = {
            ...process.env,
            CHEF_TYPES_DISABLED: "true",
            CHEF_APP_PREFIX: prefix,
            CHEF_DEPLOYMENT_PREFIX: deployment,
            CHEF_ADDRESS_TEST: name,
          };
          let running: ReturnType<typeof start>;
          if (mode === "standalone") {
            const p = Bun.spawn(
              [
                process.execPath,
                "--no-env-file",
                join(project.root, "dist/server/index.js"),
              ],
              { cwd: project.root, env, stdout: "pipe", stderr: "pipe" },
            );
            const out = new Response(p.stdout).text();
            const err = new Response(p.stderr).text();
            running = {
              p,
              async result() {
                return { code: await p.exited, out: await out, err: await err };
              },
            };
          } else {
            running = start(
              project.root,
              [mode === "dev" ? "dev" : "preview"],
              env,
            );
          }
          processes.push(running);
          await ready(
            name === "shell" ? 32532 : 32533,
            running,
            name === "shell" ? "/" : "/mf-manifest.json",
          );
        }
        const requests: string[] = [];
        gateway = Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          async fetch(request) {
            const url = new URL(request.url);
            requests.push(url.pathname);
            if (deployment && !url.pathname.startsWith(`${deployment}/`)) {
              return new Response("outside feature", { status: 404 });
            }
            const path = url.pathname.slice(deployment.length);
            const layout = path.startsWith("/demo-layout/");
            const prefix = layout ? "/demo-layout" : appPrefix;
            if (prefix && !path.startsWith(`${prefix}/`)) {
              return new Response("outside app", { status: 404 });
            }
            return fetch(
              new Request(
                `http://127.0.0.1:${layout ? 32533 : 32532}${path.slice(prefix.length)}${url.search}`,
                request,
              ),
              { redirect: "manual", decompress: false },
            );
          },
        });
        const page = await browser.newPage();
        try {
          await page.goto(
            `${gateway.url.origin}${deployment}${appPrefix}/nested/route`,
          );
          await page.waitForFunction(
            () => document.body.dataset.ready || document.body.dataset.error,
            undefined,
            { timeout: 15000 },
          );
          expect(
            await page.locator("body").getAttribute("data-error"),
            (await page.locator("body").textContent()) ?? "",
          ).toBeNull();
          const result = JSON.parse(
            (await page.locator("body").textContent()) ?? "null",
          );
          expect(
            result.map((item: { api: unknown; config: unknown }) => ({
              api: item.api,
              config: item.config,
            })),
          ).toEqual([
            {
              api: { name: "shell", body: "shell", q: "1" },
              config: { name: "shell" },
            },
            {
              api: { name: "layout", body: "layout", q: "1" },
              config: { name: "layout" },
            },
          ]);
          expect(result[0].url).toBe(
            `${gateway.url.origin}${deployment}${appPrefix}/backend-env?q=1`,
          );
          const mainMfeBasePath = deployment || "/";
          expect(result[0].mainMfeBasePath).toBe(mainMfeBasePath);
          expect(result[1].mainMfeBasePath).toBe(mainMfeBasePath);
          expect(await page.evaluate("window.__MAIN_MFE_BASE_PATH")).toBe(
            mainMfeBasePath,
          );
          expect(result[1].url).toBe(
            `${gateway.url.origin}${deployment}${proxied ? `${appPrefix}/__chef/apps/demo-layout/server` : "/demo-layout"}/backend-env?q=1`,
          );
          expect(result[1].legacyUrl).toBe(
            `${deployment}/demo-layout/backend-env`,
          );
          expect(result[1].legacyApi).toEqual({
            name: "layout",
            body: "legacy",
          });
          expect(
            await page
              .locator("body")
              .evaluate((body) => getComputedStyle(body).color),
          ).toBe("rgb(1, 2, 3)");
          expect(
            requests.some((path) => path.includes("/demo-layout/index.html")),
          ).toBe(false);
        } finally {
          await page.close();
          gateway.stop(true);
          gateway = undefined;
          for (const running of processes.splice(0)) {
            await stop(running);
          }
        }
      }
    } finally {
      await browser?.close();
      gateway?.stop(true);
      for (const running of processes) {
        await stop(running);
      }
      await host.close();
      await remote.close();
    }
  }, 90000);
}

test("absolute normal remote keeps its own API inside a feature host", async () => {
  const remote = await fixture(
    `export default {app:{scope:'demo',name:'normal'},basePath:'/normal',dev: { host:'127.0.0.1',port:32536 }, server:{host:'127.0.0.1',port:32536},runtimeConfig:{name:'CHEF_ADDRESS_TEST'},federation:{exposes:{'./load':'./src/index.ts'}},rsbuild:{configure(config){config.server.cors={origin:['http://127.0.0.1:32537']};}}};`,
    `import {appUrl,getRuntimeConfig} from ${runtime}; export async function load(){const url=appUrl('/api');return {url,text:await (await fetch(url)).text(),config:getRuntimeConfig()};}`,
    `export default { routes(app){app.get('/api',()=>new Response('normal api',{headers:{'access-control-allow-origin':'http://127.0.0.1:32537'}}));}};`,
  );
  const host = await fixture(
    `export default {app:{scope:'demo',name:'feature'},dev: { host:'127.0.0.1',port:32538 }, server:{host:'127.0.0.1',port:32538},federation:{remotes:[{name:'@demo/normal',entry:'http://127.0.0.1:32536/normal/mf-manifest.json'}]}};`,
    `import('@demo/normal/load').then(m=>m.load()).then(result=>{document.body.textContent=JSON.stringify(result);document.body.dataset.ready='true';}).catch(error=>{document.body.textContent=error.message;document.body.dataset.ready='true';});`,
  );
  const processes: ReturnType<typeof start>[] = [];
  let gateway: ReturnType<typeof Bun.serve> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    for (const project of [host, remote]) {
      const build = await start(project.root, ["build"]).result();
      expect(build.code, build.err).toBe(0);
    }
    await rm(join(remote.root, "dist/index.html"));
    processes.push(
      start(remote.root, ["preview"], { CHEF_ADDRESS_TEST: "normal" }),
    );
    processes.push(
      start(host.root, ["preview"], {
        CHEF_DEPLOYMENT_PREFIX: "/feature-42",
        CHEF_APP_PREFIX: "/shell",
      }),
    );
    await ready(32536, processes[0], "/normal/mf-manifest.json");
    await ready(32538, processes[1]);
    gateway = Bun.serve({
      hostname: "127.0.0.1",
      port: 32537,
      fetch(request) {
        const url = new URL(request.url);
        const prefix = "/feature-42/shell";
        if (!url.pathname.startsWith(`${prefix}/`)) {
          return new Response("outside feature", { status: 404 });
        }
        return fetch(
          new Request(
            `http://127.0.0.1:32538${url.pathname.slice(prefix.length)}${url.search}`,
            request,
          ),
          { redirect: "manual", decompress: false },
        );
      },
    });
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto("http://127.0.0.1:32537/feature-42/shell/nested/route");
    await page.waitForFunction(() => document.body.dataset.ready === "true");
    expect(await page.locator("body").textContent()).toBe(
      JSON.stringify({
        url: "http://127.0.0.1:32536/normal/api",
        text: "normal api",
        config: { name: "normal" },
      }),
    );
  } finally {
    await browser?.close();
    gateway?.stop(true);
    for (const running of processes) {
      await stop(running);
    }
    await host.close();
    await remote.close();
  }
}, 30000);

test("CDN and native asset prefixes require an explicit independent server URL", async () => {
  const browser = await chromium.launch();
  try {
    for (const native of [false, true]) {
      for (const explicit of [false, true]) {
        const project = await fixture(
          `export default {app:{scope:'demo',name:'cdn'},federation:false,dev: { host:'127.0.0.1',port:32535 }, server:{host:'127.0.0.1',port:32535,${explicit ? "publicUrl:'http://127.0.0.1:32535'" : ""}},runtimeConfig:{name:'CHEF_ADDRESS_TEST'},rsbuild:{configure(config){${native ? `config.plugins.push({name:'native-path',setup(api){api.onBeforeCreateCompiler(({bundlerConfigs})=>{for(const cfg of bundlerConfigs){cfg.output.publicPath='https://cdn.example.test/assets/';}});}});` : `config.output.assetPrefix='https://cdn.example.test/assets/';`}}}};`,
          `import {appUrl,getRuntimeConfig} from ${runtime}; async function load(){const url=appUrl('/api');const text=await (await fetch(url)).text();const config=getRuntimeConfig();document.body.textContent=text+':'+config.name;} load().catch(error=>{document.body.textContent=error.message;}).finally(()=>{document.body.dataset.ready='true';});`,
          `export default { routes(app){app.get('/api',()=> 'own api');}};`,
        );
        let running: ReturnType<typeof start> | undefined;
        const page = await browser.newPage();
        try {
          const build = await start(project.root, ["build"]).result();
          expect(build.code, build.err).toBe(0);
          running = start(project.root, ["preview"], {
            CHEF_ADDRESS_TEST: "own config",
          });
          await ready(32535, running);
          const cdnRequests: string[] = [];
          await page.route("https://cdn.example.test/**", async (route) => {
            const path = new URL(route.request().url()).pathname.replace(
              "/assets/",
              "/",
            );
            cdnRequests.push(path);
            const response = await route.fetch({
              url: `http://127.0.0.1:32535${path}`,
            });
            await route.fulfill({
              response,
              headers: {
                ...response.headers(),
                "access-control-allow-origin": "*",
              },
            });
          });
          await page.goto("http://127.0.0.1:32535/");
          await page.waitForFunction(
            () => document.body.dataset.ready === "true",
          );
          const text = await page.locator("body").textContent();
          if (explicit) {
            expect(text).toBe("own api:own config");
          } else {
            expect(text).toContain("server.publicUrl");
          }
          expect(cdnRequests).not.toContain("/api");
          expect(cdnRequests).not.toContain("/chef-runtime.json");
          expect(cdnRequests).not.toContain("/__chef/main-mfe-base-path.js");
          expect(await page.evaluate("window.__MAIN_MFE_BASE_PATH")).toBe("/");
        } finally {
          await page.close();
          if (running) {
            await stop(running);
          }
          await project.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}, 30000);
