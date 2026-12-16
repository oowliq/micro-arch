import { expect, test } from "bun:test";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test("dev proxy survives rsbuild.configure server.setup callbacks", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      return Response.json({ metaData: { publicPath: "auto" } });
    },
  });
  try {
    for (const array of [false, true]) {
      const setup = `({ server }) => { server.middlewares.use((request, response, next) => {
        if (request.url === "/custom-setup") { response.end("configured"); } else { next(); }
      }); }`;
      const project = await fixture(`export default {
        app: { scope: "test", name: "proxy-setup" },
        dev: { host: "127.0.0.1", port: 31965 }, server: { host: "127.0.0.1", port: 31965 },
        federation: { devOrigin: "http://127.0.0.1:${upstream.port}", remotes: ["@test/remote"] },
        rsbuild: { configure(config) { config.server.setup = ${array ? `[${setup}]` : setup}; } }
      }`);
      let development: ReturnType<typeof start> | undefined;
      try {
        await writeFile(
          join(project.root, ".env"),
          "CHEF_TYPES_DISABLED=true\n",
        );
        development = start(project.root, ["dev"]);
        await ready(31965, development);
        expect(
          await (await fetch("http://127.0.0.1:31965/custom-setup")).text(),
        ).toBe("configured");
        const manifest = await fetch(
          "http://127.0.0.1:31965/__chef/apps/test-remote/assets/mf-manifest.json",
        );
        expect(manifest.status).toBe(200);
        expect(await manifest.json()).toMatchObject({
          metaData: { publicPath: "auto" },
        });
      } finally {
        if (development) {
          await stop(development);
        }
        await project.close();
      }
    }
  } finally {
    upstream.stop(true);
  }
}, 15000);

test("build optionally persists remote proxies in preview and relocated standalone", async () => {
  const requests: string[] = [];
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push(url.pathname + url.search);
      return Response.json(
        { path: url.pathname, query: url.search },
        {
          headers: {
            "X-Cookie": request.headers.get("cookie") ?? "none",
            "Set-Cookie": "session=remote",
          },
        },
      );
    },
  });
  const project = await fixture(
    `export default {
    app: { scope: "test", name: "proxy-build" }, basePath: "/app",
    dev: { host: "127.0.0.1", port: 31964 }, server: { host: "127.0.0.1", port: 31964 },
    federation: { devOrigin: "${upstream.url.origin}", remotes: [
      "@test/remote", { name: "@test/session", serverProxy: {} },
    ] }
  }`,
    'import("@test/remote/value");',
  );
  const resource =
    "http://127.0.0.1:31964/app/__chef/remotes/test-remote/chunk.js?v=2";
  const verify = async (command: "preview" | "start") => {
    const headers = { Cookie: "session=host" };
    const response = await fetch(resource, { headers });
    expect(response.headers.get("x-cookie")).toBe("none");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      path: "/test-remote/chunk.js",
      query: "?v=2",
    });
    const api = await fetch(
      "http://127.0.0.1:31964/app/__chef/apps/test-session/server/profile",
      { headers },
    );
    expect(api.headers.get("x-cookie")).toBe(
      command === "preview" ? "session=host" : "none",
    );
    expect(api.headers.has("set-cookie")).toBe(command === "preview");
  };

  try {
    await writeFile(join(project.root, ".env"), "CHEF_TYPES_DISABLED=true\n");
    const help = await start(project.root, ["build", "--help"]).result();
    expect(help.out).toContain("--proxy-remotes");
    const built = await start(project.root, [
      "build",
      "--proxy-remotes",
    ]).result();
    expect(built.code, built.err).toBe(0);
    expect(requests).toEqual([]);
    expect(built.out).not.toContain("/app/__chef/remotes/test-remote/*");
    expect(built.out).toContain(`${upstream.url.origin}/test-remote/*`);
    expect(built.out).toContain(
      `@test/remote → ${upstream.url.origin}/test-remote/*`,
    );
    // Preview must use the build snapshot, not recompute the upstream from config.
    await writeFile(
      join(project.root, "chef.config.ts"),
      `export default {
      app: { scope: "test", name: "proxy-build" }, federation: false,
      dev: { host: "127.0.0.1", port: 31964 }, server: { host: "127.0.0.1", port: 31964 }
    }`,
    );
    const preview = start(project.root, ["preview"]);
    try {
      await ready(31964, preview, "/app/");
      await verify("preview");
      const script = await fetch(
        "http://127.0.0.1:31964/test-remote/public.js",
      );
      expect(script.status).toBe(200);
      expect(await script.json()).toMatchObject({
        path: "/test-remote/public.js",
      });
      const settings = await fetch(
        "http://127.0.0.1:31964/test-remote/api/preferences/v1/settings?lang=en",
      );
      expect(settings.status).toBe(200);
      expect(await settings.json()).toEqual({
        path: "/test-remote/api/preferences/v1/settings",
        query: "?lang=en",
      });
    } finally {
      const output = await stop(preview);
      expect(output.out).not.toContain("/app/__chef/remotes/test-remote/*");
      expect(output.out).toContain(`${upstream.url.origin}/test-remote/*`);
    }

    const destination = join(project.root, "relocated");
    await mkdir(destination);
    await cp(join(project.root, "dist"), join(destination, "output"), {
      recursive: true,
    });
    await rm(join(project.root, "chef.config.ts"));
    await rm(join(project.root, "src"), { recursive: true });
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(destination, "output/server/index.js"),
      ],
      {
        cwd: destination,
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const out = new Response(child.stdout).text();
    const err = new Response(child.stderr).text();
    const standalone = {
      p: child,
      result: async () => ({
        code: await child.exited,
        out: await out,
        err: await err,
      }),
    };
    try {
      await ready(31964, standalone, "/app/");
      await verify("start");
      expect(
        (await fetch("http://127.0.0.1:31964/test-remote/public.js")).status,
      ).toBe(404);
      expect(
        (await fetch("http://127.0.0.1:31964/test-remote/api/settings")).status,
      ).toBe(404);
    } finally {
      const output = await stop(standalone);
      expect(output.out.match(/Micro Chef · v/g)).toHaveLength(1);
      expect(output.out).toContain("START");
      expect(output.out).not.toContain("/app/__chef/remotes/test-remote/*");
      expect(output.out).toContain(`${upstream.url.origin}/test-remote/*`);
    }
  } finally {
    await project.close();
    upstream.stop(true);
  }
}, 30000);

test("preview proxies whole remote mounts after local files and explicit backends", async () => {
  const requests: string[] = [];
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      requests.push(`${request.method} ${url.pathname}${url.search}`);
      if (url.pathname.startsWith("/service/")) {
        return new Response("backend missing", { status: 404 });
      }
      if (request.method === "POST") {
        return Response.json(
          {
            body: await request.text(),
            cookie: request.headers.get("cookie"),
            authorization: request.headers.get("authorization"),
          },
          { status: 201, headers: { "Set-Cookie": "remote=1" } },
        );
      }
      return new Response("remote script", {
        headers: {
          "Content-Type": "text/javascript",
          "Set-Cookie": "remote=1",
          "X-Credentials": String(
            request.headers.has("cookie") ||
              request.headers.has("authorization"),
          ),
        },
      });
    },
  });
  const project = await fixture(`export default {
    app: { scope: "test", name: "host" },
    server: { host: "127.0.0.1", port: 31964 },
    backends: [{ from: "/test-remote/api/local", to: "${upstream.url.origin}/service" }],
    federation: {
      devOrigin: "${upstream.url.origin}",
      remotes: [
        "@test/remote",
        { name: "@test/private", serverProxy: { credentials: false } },
        { name: "@test/default", serverProxy: {} },
        { name: "@test/session", entry: "/custom/session/mf-manifest.json", serverProxy: { credentials: true } },
        { name: "@test/external", entry: "${upstream.url.origin}/external/mf-manifest.json" },
        { name: "@test/root", entry: "/mf-manifest.json" },
      ]
    }
  }`);
  const origin = "http://127.0.0.1:31964";
  try {
    await mkdir(join(project.root, "public/test-remote/api"), {
      recursive: true,
    });
    await writeFile(
      join(project.root, "public/test-remote/api/schema.json"),
      "{}",
    );
    await writeFile(
      join(project.root, "public/test-remote/local.js"),
      "local script",
    );
    const built = await start(project.root, ["build", "--proxy-remotes"], {
      CHEF_TYPES_DISABLED: "true",
    }).result();
    expect(built.code, built.err).toBe(0);
    const preview = start(project.root, ["preview"]);
    try {
      await ready(31964, preview);
      const script = await fetch(
        `${origin}/test-remote/static-assets/sdk.js?v=1`,
        {
          headers: { Cookie: "host=1", Authorization: "Bearer test" },
        },
      );
      expect(script.status).toBe(200);
      expect(script.headers.get("content-type")).toContain("javascript");
      expect(script.headers.get("x-credentials")).toBe("true");
      expect(script.headers.has("set-cookie")).toBe(true);
      expect(await script.text()).toBe("remote script");
      const head = await fetch(`${origin}/test-remote/sdk.js`, {
        method: "HEAD",
      });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe("");
      const local = await fetch(`${origin}/test-remote/local.js`);
      expect(await local.text()).toBe("local script");
      const schema = await fetch(`${origin}/test-remote/api/schema.json`);
      expect(await schema.text()).toBe("{}");
      const api = await fetch(`${origin}/test-remote/api/local/missing.json`);
      expect(api.status).toBe(404);
      expect(await api.text()).toBe("backend missing");
      for (const [path, credentials] of [
        ["/test-remote/api/activity/v1/events", true],
        ["/test-private/messages", false],
        ["/test-default/messages", true],
        ["/__chef/apps/test-private/server/messages", false],
        ["/custom/session/collect.json", true],
        ["/external/messages", true],
      ] as const) {
        const events = await fetch(`${origin}${path}?batch=1`, {
          method: "POST",
          headers: { Cookie: "host=1", Authorization: "Bearer test" },
          body: "payload",
        });
        expect(events.status).toBe(201);
        expect(await events.json()).toEqual({
          body: "payload",
          cookie: credentials ? "host=1" : null,
          authorization: credentials ? "Bearer test" : null,
        });
        expect(events.headers.has("set-cookie")).toBe(credentials);
      }
      for (const path of [
        "/test-remote",
        "/test-remote/",
        "/test-remote/reports/latest",
        "/external/sdk.js",
        "/test-root/health",
      ]) {
        const response = await fetch(origin + path, {
          headers: { Accept: "text/html" },
        });
        expect(await response.text()).toBe("remote script");
      }
      const options = await fetch(`${origin}/test-remote/messages`, {
        method: "OPTIONS",
      });
      expect(options.status).toBe(200);
      for (const path of [
        "/test-remote-other/sdk.js",
        "/test-remote-other/api/settings",
        "/api/settings",
        "/unknown.js",
      ]) {
        expect((await fetch(origin + path)).status).toBe(404);
      }
      expect(requests).toEqual([
        "GET /test-remote/static-assets/sdk.js?v=1",
        "HEAD /test-remote/sdk.js",
        "GET /service/missing.json",
        "POST /test-remote/api/activity/v1/events?batch=1",
        "POST /test-private/messages?batch=1",
        "POST /test-default/messages?batch=1",
        "POST /test-private/messages?batch=1",
        "POST /custom/session/collect.json?batch=1",
        "POST /external/messages?batch=1",
        "GET /test-remote",
        "GET /test-remote/",
        "GET /test-remote/reports/latest",
        "GET /external/sdk.js",
        "GET /health",
        "OPTIONS /test-remote/messages",
      ]);
    } finally {
      await stop(preview);
    }
  } finally {
    await project.close();
    upstream.stop(true);
  }
}, 30000);

test("ordinary build keeps original entries and proxy build requires an upstream", async () => {
  const project = await fixture(
    `export default {
    app: { scope: "test", name: "proxy-default" },
    dev: { host: "127.0.0.1", port: 31964 }, server: { host: "127.0.0.1", port: 31964 },
    federation: { remotes: ["@test/remote"] }
  }`,
    'import("@test/remote/value");',
  );
  try {
    await writeFile(join(project.root, ".env"), "CHEF_TYPES_DISABLED=true\n");
    const built = await start(project.root, ["build"]).result();
    expect(built.code, built.err).toBe(0);
    expect(built.out).toContain("Фронтенды");
    const preview = start(project.root, ["preview"], {
      CHEF_DEPLOYMENT_PREFIX: "/feature-42",
      CHEF_APP_PREFIX: "/shell",
    });
    try {
      await ready(31964, preview);
      expect(
        (
          await fetch(
            "http://127.0.0.1:31964/app/__chef/remotes/test-remote/chunk.js",
          )
        ).status,
      ).toBe(404);
      const manifest = await (
        await fetch("http://127.0.0.1:31964/mf-manifest.json")
      ).text();
      expect(manifest).toContain("/test-remote/mf-manifest.json");
      expect(manifest).not.toContain("/__chef/remotes/");
    } finally {
      const output = await stop(preview);
      expect(output.out).toContain("/feature-42/test-remote/mf-manifest.json");
      expect(output.out).not.toContain("/feature-42/shell/test-remote");
    }
    const invalid = await start(project.root, [
      "build",
      "--proxy-remotes",
    ]).result();
    expect(invalid.code).not.toBe(0);
    expect(invalid.err).toContain("devOrigin");
    for (const command of ["dev", "preview"]) {
      const rejected = await start(project.root, [
        command,
        "--proxy-remotes",
      ]).result();
      expect(rejected.code).toBe(2);
    }
  } finally {
    await project.close();
  }
}, 30000);
