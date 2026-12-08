import { expect, test } from "bun:test";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

for (const command of ["dev", "preview"] as const) {
  test(`common no-store prevents conditional frontend 304 in ${command}`, async () => {
    const project = await fixture(`export default {
      app: { scope: "test", name: "no-store" }, federation: false,
      dev: { host: "127.0.0.1", port: 31980 }, server: { host: "127.0.0.1", port: 31980, headers: {
        "Cache-Control": { value: "no-store", inherit: false }
      } }
    };`);
    let server: ReturnType<typeof start> | undefined;
    try {
      if (command === "preview") {
        const build = await start(project.root, ["build"]).result();
        expect(build.code, build.err).toBe(0);
      }
      server = start(project.root, [command]);
      await ready(31980, server);
      const response = await fetch("http://127.0.0.1:31980/", {
        headers: { "If-None-Match": "*" },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toMatch(/<!doctype html>/i);
    } finally {
      if (server) {
        await stop(server);
      }
      await project.close();
    }
  }, 30000);
}

for (const command of ["dev", "preview", "standalone"] as const) {
  test(`response header inheritance follows the actual handler in ${command}`, async () => {
    const upstream = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const headers = new Headers({
          "X-Upstream": "preserved",
          "X-Override": "upstream",
          "X-Local": "upstream-local",
        });
        headers.append("Set-Cookie", "first=1; Path=/");
        headers.append("Set-Cookie", "second=2; Path=/");
        // Response headers must never be injected into upstream requests.
        headers.set(
          "X-Seen-Common",
          request.headers.get("X-Common") ?? "absent",
        );
        return new Response("upstream", {
          status: new URL(request.url).pathname === "/error" ? 503 : 201,
          headers,
        });
      },
    });
    const config = `export default {
      app: { scope: "test", name: "headers" }, federation: false,
      dev: { host: "127.0.0.1", port: 31980 }, server: { host: "127.0.0.1", port: 31980, headers: {
        "X-Common": { value: "common", inherit: true },
        "X-Override": { value: "common", inherit: true },
        "X-Local": { value: "local", inherit: false },
        "X-Request-ID": { value: null, inherit: true },
        "Vary": { value: "Origin", inherit: true },
        "ETag": { value: null, inherit: false },
        "Last-Modified": { value: null, inherit: false },
        "Cache-Control": { value: "public, max-age=60", inherit: false },
        "Content-Security-Policy": { value: "img-src 'none'", inherit: false }
      } },
      security: { csp: true },
      backends: [
        { from: "/api", to: "${upstream.url.origin}", headers: { "x-override": "backend", "X-Extra": "extra" } },
        { from: "/api/nested", to: "${upstream.url.origin}", headers: { "X-Extra": "nested" } },
        { from: "/own", to: "${upstream.url.origin}", headers: { "X-Local": "backend-local" } },
        { from: "/offline", to: "http://127.0.0.1:1", headers: { "X-Extra": "offline" } }
      ]
    };`;
    const project = await fixture(
      config,
      undefined,
      `export default { routes(app) { return app
      .get('/api/custom', () => 'custom')
      .get('/api/failure', () => { throw new Error('test failure'); })
      .get('/literal', 'literal')
      .get('/not-found', () => new Response('missing', {status:404}))
      .get('/redirect', () => Response.redirect('http://localhost/target'))
      .get('/empty', () => new Response(null, {status:204}))
      .get('/unchanged', () => new Response(null, {status:304,headers:{ETag:'"v1"'}}));
    } };`,
    );
    let server: ReturnType<typeof start> | undefined;
    try {
      if (command !== "dev") {
        const build = await start(project.root, ["build"]).result();
        expect(build.code, build.err).toBe(0);
        await writeFile(
          join(project.root, "chef.config.ts"),
          config.replaceAll('value: "common"', 'value: "changed"'),
        );
      }
      if (command === "standalone") {
        const relocated = join(project.root, "relocated");
        await mkdir(relocated);
        await cp(join(project.root, "dist"), join(relocated, "dist"), {
          recursive: true,
        });
        const p = Bun.spawn(
          [
            process.execPath,
            "--no-env-file",
            join(relocated, "dist/server/index.js"),
          ],
          { cwd: relocated, stdout: "pipe", stderr: "pipe" },
        );
        const out = new Response(p.stdout).text();
        const err = new Response(p.stderr).text();
        server = {
          p,
          result: async () => ({
            code: await p.exited,
            out: await out,
            err: await err,
          }),
        };
      } else {
        server = start(project.root, [command]);
      }
      await ready(31980, server, "/literal");
      const frontend = await fetch("http://127.0.0.1:31980/", {
        headers: { "Accept-Encoding": "gzip" },
      });
      const etag = frontend.headers.get("etag");
      expect(etag).toBeNull();
      expect(frontend.headers.has("last-modified")).toBe(false);
      if (command !== "dev") {
        expect(frontend.headers.get("vary")).toContain("Accept-Encoding");
      }
      await frontend.arrayBuffer();
      const conditional = await fetch("http://127.0.0.1:31980/", {
        headers: { "If-None-Match": "*", "Accept-Encoding": "gzip" },
      });
      expect(conditional.status).toBe(200);
      await conditional.arrayBuffer();
      for (const [path, status] of [
        ["/", 200],
        ["/api/custom", 200],
        ["/api/failure", 500],
        ["/literal", 200],
        ["/redirect", 302],
        ["/empty", 204],
        ["/unchanged", 304],
        ["/not-found", 404],
        ["/health", 200],
      ] as const) {
        const response = await fetch(`http://127.0.0.1:31980${path}`, {
          redirect: "manual",
          headers: { "X-Request-ID": "incoming-request" },
        });
        expect(response.status, path).toBe(status);
        expect(response.headers.get("x-common"), path).toBe("common");
        expect(response.headers.get("x-request-id"), path).toBeNull();
        expect(response.headers.get("x-local"), path).toBe("local");
        expect(response.headers.get("x-extra"), path).toBeNull();
        expect(response.headers.get("content-security-policy"), path).toContain(
          "default-src 'none'",
        );
        expect(response.headers.get("content-security-policy"), path).toContain(
          "img-src 'none'",
        );
        if (path === "/health") {
          expect(response.headers.get("cache-control")).toBe("no-store");
        }
        await response.arrayBuffer();
      }
      for (const method of ["GET", "HEAD"]) {
        for (const [path, status, override, extra] of [
          ["/api", 201, "backend", "extra"],
          ["/api/error", 503, "backend", "extra"],
          ["/api/nested", 201, "common", "nested"],
          ["/offline", 502, "common", "offline"],
        ] as const) {
          const response = await fetch(`http://127.0.0.1:31980${path}`, {
            method,
          });
          expect(response.status, path).toBe(status);
          expect(response.headers.get("x-common"), path).toBe("common");
          expect(response.headers.get("x-override"), path).toBe(override);
          expect(response.headers.get("x-extra"), path).toBe(extra);
          expect(response.headers.get("x-local"), path).toBe(
            path === "/offline" ? null : "upstream-local",
          );
          if (path !== "/offline") {
            expect(response.headers.get("x-upstream")).toBe("preserved");
            expect(response.headers.get("x-seen-common")).toBe("absent");
            expect(response.headers.getSetCookie()).toEqual([
              "first=1; Path=/",
              "second=2; Path=/",
            ]);
          }
          await response.arrayBuffer();
        }
      }
      const own = await fetch("http://127.0.0.1:31980/own");
      expect(own.headers.get("x-local")).toBe("backend-local");
      await own.arrayBuffer();
    } finally {
      if (server) {
        await stop(server);
      }
      upstream.stop(true);
      await project.close();
    }
  }, 60000);
}
