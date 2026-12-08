import { expect, test } from "bun:test";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test("CSP build snapshot survives preview config changes and standalone relocation", async () => {
  const config = `export default {
    app: { scope: "test", name: "csp" }, federation: false,
    basePath: "/app", dev: { host: "127.0.0.1", port: 31953 }, server: { host: "127.0.0.1", port: 31953 },
    security: { csp: { directives: { imgSrc: ["https://images.example.com"] } } }
  };`;
  const project = await fixture(
    config,
    undefined,
    `export default { routes(app) { return app.get("/custom", () => new Response("<h1>Custom</h1>", {headers:{"content-type":"text/html"}})); } };`,
  );
  try {
    const build = await start(project.root, ["build"]).result();
    expect(build.code, build.err).toBe(0);
    await writeFile(
      join(project.root, "chef.config.ts"),
      config.replace(
        'csp: { directives: { imgSrc: ["https://images.example.com"] } }',
        "csp: false",
      ),
    );
    const preview = start(project.root, ["preview"]);
    let policy: string | null = null;
    try {
      await ready(31953, preview, "/app");
      for (const method of ["GET", "HEAD"]) {
        const response = await fetch("http://127.0.0.1:31953/app/nested/page", {
          method,
          headers: { accept: "text/html" },
        });
        expect(response.status).toBe(200);
        policy = response.headers.get("content-security-policy");
        expect(policy).toContain("img-src https://images.example.com;");
        expect(policy).not.toMatch(/unsafe-|ws:/);
      }
    } finally {
      await stop(preview);
    }
    const relocated = join(project.root, "relocated");
    await mkdir(relocated);
    await cp(join(project.root, "dist"), join(relocated, "dist"), {
      recursive: true,
    });
    await rm(join(project.root, "src"), { recursive: true });
    await rm(join(project.root, "chef.config.ts"));
    await rm(join(project.root, "chef.server.ts"));
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(relocated, "dist/server/index.js"),
      ],
      { cwd: relocated, stdout: "pipe", stderr: "pipe" },
    );
    const stdout = new Response(child.stdout).text();
    const stderr = new Response(child.stderr).text();
    const standalone = {
      p: child,
      result: async () => ({
        code: await child.exited,
        out: await stdout,
        err: await stderr,
      }),
    };
    try {
      await ready(31953, standalone, "/app");
      const response = await fetch("http://127.0.0.1:31953/app");
      expect(response.headers.get("content-security-policy")).toBe(policy);
      const custom = await fetch("http://127.0.0.1:31953/app/custom");
      expect(await custom.text()).toBe("<h1>Custom</h1>");
      expect(custom.headers.get("content-security-policy")).toBe(policy);
    } finally {
      await stop(standalone);
    }
  } finally {
    await project.close();
  }
}, 30000);

for (const hook of [
  "modifyRsbuildConfig",
  "onBeforeCreateCompiler",
  "onAfterBuild",
] as const) {
  test(`native ${hook} cannot erase managed CSP`, async () => {
    const setup =
      hook === "modifyRsbuildConfig"
        ? `api.modifyRsbuildConfig((config) => { config.server.headers = {}; });`
        : `api.${hook}(() => { api.getNormalizedConfig().server.headers = {}; });`;
    const project = await fixture(`export default {
      app: { scope: "test", name: "csp" }, federation: false, security: { csp: true },
      rsbuild: { configure(config) { config.plugins.push({ name: "csp-override", setup(api) { ${setup} } }); } }
    };`);
    try {
      const build = await start(project.root, ["build"]).result();
      expect(build.code).not.toBe(0);
      expect(build.err).toContain("управляемый CSP");
    } finally {
      await project.close();
    }
  }, 30000);
}

for (const hook of [
  "onAfterCreateCompiler",
  "onAfterStartDevServer",
] as const) {
  test(`dev ${hook} cannot erase managed CSP and releases its port`, async () => {
    const project = await fixture(`export default {
      app: { scope: "test", name: "csp" }, federation: false, security: { csp: true },
      dev: { host: "127.0.0.1", port: 31954 }, server: { host: "127.0.0.1", port: 31954 },
      rsbuild: { configure(config) { config.plugins.push({ name: "late-csp-override", setup(api) {
        api.${hook}(() => { delete api.getNormalizedConfig().server.headers["Content-Security-Policy"]; });
      } }); } }
    };`);
    const server = start(project.root, ["dev"]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const stopped = await Promise.race([
        server.result(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error("Dev kept running without CSP")),
            10000,
          );
        }),
      ]);
      expect(stopped.code).not.toBe(0);
      expect(stopped.err).toContain("управляемый CSP");
      const replacement = Bun.serve({
        hostname: "127.0.0.1",
        port: 31954,
        fetch() {
          return new Response("released");
        },
      });
      replacement.stop(true);
    } finally {
      clearTimeout(timer);
      if (server.p.exitCode === null) {
        await stop(server);
      }
      await project.close();
    }
  }, 20000);
}

test("dev CSP derives its HMR exception from native plugin configuration", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "csp" }, federation: false, security: { csp: true },
    dev: { host: "127.0.0.1", port: 31954 }, server: { host: "127.0.0.1", port: 31954 },
    rsbuild: { configure(config) { config.plugins.push({ name: "hmr-endpoint", setup(api) {
      api.modifyRsbuildConfig((config) => { config.dev.client = { host: "hmr.example.com", port: 443, protocol: "wss", path: "/updates" }; });
    } }); } }
  };`);
  const server = start(project.root, ["dev"]);
  try {
    await ready(31954, server);
    const response = await fetch("http://127.0.0.1:31954/");
    expect(response.headers.get("content-security-policy")).toContain(
      "connect-src 'self' wss://hmr.example.com/updates;",
    );
  } finally {
    await stop(server);
    await project.close();
  }
}, 30000);

for (const command of ["dev", "preview"] as const) {
  for (const reportOnly of [false, true]) {
    test(`Elysia applies CSP to custom routes, errors and proxy (${command}, reportOnly=${reportOnly})`, async () => {
      const upstream = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch() {
          return new Response("upstream", {
            status: 201,
            headers: {
              "Content-Security-Policy": "img-src 'none'",
              "X-Upstream": "preserved",
            },
          });
        },
      });
      const project = await fixture(
        `export default {
        app: { scope: "test", name: "csp" }, federation: false,
        dev: { host: "127.0.0.1", port: 31956 }, server: { host: "127.0.0.1", port: 31956 }, basePath: "/app",
        security: { csp: { reportOnly: ${reportOnly} } },
        backends: [{from:"/proxy",to:"http://127.0.0.1:${upstream.port}"}]
      };`,
        undefined,
        `export default { routes(app) { return app
        .onRequest(({request}) => { if(new URL(request.url).pathname === '/app/early') return new Response('early', {status:401}); })
        .onError(({error}) => { if(error.message === 'custom') return new Response('<h1>Failure</h1>', {status:503,headers:{'content-type':'text/html'}}); })
        .get('/custom', () => new Response('<h1>Custom</h1>', {headers:{'content-type':'text/html'}}))
        .get('/literal', '<h1>Literal</h1>')
        .get('/json', () => ({ok:true}))
        .get('/redirect', () => Response.redirect('http://localhost/target'))
        .get('/error', () => { throw new Error('custom'); });
      } };`,
      );
      let server: ReturnType<typeof start> | undefined;
      try {
        if (command === "preview") {
          const build = await start(project.root, ["build"]).result();
          expect(build.code, build.err).toBe(0);
        }
        server = start(project.root, [command]);
        await ready(31956, server, "/app/custom");
        const name = reportOnly
          ? "content-security-policy-report-only"
          : "content-security-policy";
        for (const [path, status] of [
          ["/app/custom", 200],
          ["/app/literal", 200],
          ["/app/json", 200],
          ["/app/early", 401],
          ["/app/error", 503],
          ["/app/redirect", 302],
          ["/missing.txt", 404],
          ["/proxy", 201],
        ] as const) {
          const response = await fetch(`http://127.0.0.1:31956${path}`, {
            redirect: "manual",
          });
          expect(response.status, path).toBe(status);
          const policy = response.headers.get(name);
          expect(policy, path).toContain("default-src 'none'");
          expect(policy, path).toContain(
            command === "dev"
              ? "style-src 'self' 'unsafe-inline'"
              : "style-src 'self';",
          );
          if (path === "/proxy") {
            expect(response.headers.get("content-security-policy")).toContain(
              "img-src 'none'",
            );
            expect(response.headers.get("x-upstream")).toBe("preserved");
            expect(await response.text()).toBe("upstream");
          }
        }
      } finally {
        if (server) {
          await stop(server);
        }
        upstream.stop(true);
        await project.close();
      }
    }, 30000);
  }
}
