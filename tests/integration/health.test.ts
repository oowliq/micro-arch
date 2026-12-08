import { expect, test } from "bun:test";
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test("health checks work in dev, preview and relocated standalone with external prefixes", async () => {
  let dependencyRequests = 0;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      dependencyRequests += 1;
      return new Response("dependency", { status: 503 });
    },
  });
  const port = 32555;
  const project = await fixture(
    `export default {
    app: { scope: 'demo', name: 'health' }, federation: false, basePath: '/app',
    dev: { host: '127.0.0.1', port: ${port} }, server: { host: '127.0.0.1', port: ${port} }, security: { csp: true },
    backends: [{ from: '/health', to: '${upstream.url.origin}' }]
  };`,
    undefined,
    `export default { routes(app) {
    return app.get('/slow', () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('start'));
        setTimeout(() => { controller.enqueue(new TextEncoder().encode('-end')); controller.close(); }, 200);
      }
    }))).all('*', () => new Response('private', { status: 401 }));
  } };`,
  );
  const env = {
    CHEF_DEPLOYMENT_PREFIX: "/feature-42",
    CHEF_APP_PREFIX: "/demo-health",
  };
  try {
    const built = await start(project.root, [
      "build",
      "--target",
      "kubernetes",
    ]).result();
    expect(built.code, built.err).toBe(0);
    for (const mode of ["dev", "preview", "standalone"]) {
      let running: ReturnType<typeof start>;
      if (mode === "standalone") {
        const relocated = join(project.root, "relocated");
        await mkdir(relocated);
        await cp(join(project.root, "dist"), join(relocated, "output"), {
          recursive: true,
        });
        await rm(join(project.root, "chef.config.ts"));
        await rm(join(project.root, "chef.server.ts"));
        const child = Bun.spawn(
          [
            process.execPath,
            "--no-env-file",
            join(relocated, "output/server/index.js"),
          ],
          {
            cwd: relocated,
            env: { ...process.env, ...env },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const out = new Response(child.stdout).text();
        const err = new Response(child.stderr).text();
        running = {
          p: child,
          result: async () => ({
            code: await child.exited,
            out: await out,
            err: await err,
          }),
        };
      } else {
        running = start(project.root, [mode], env);
      }
      try {
        await ready(port, running, "/health/readiness");
        for (const path of [
          "/health",
          "/health/liveness",
          "/health/startup",
          "/health/readiness",
        ]) {
          const response = await fetch(`http://127.0.0.1:${port}${path}`);
          expect(response.status).toBe(200);
          expect(response.headers.get("cache-control")).toBe("no-store");
          expect(response.headers.has("content-security-policy")).toBe(true);
          expect(await response.json()).toEqual({ status: "ok" });
        }
        expect(dependencyRequests).toBe(0);
        const prefixed = await fetch(`http://127.0.0.1:${port}/app/health`);
        expect(prefixed.status).toBe(401);
        await prefixed.body?.cancel();
        if (process.platform !== "win32") {
          const response = await fetch(`http://127.0.0.1:${port}/app/slow`);
          const body = response.text();
          const stopped = await stop(running);
          expect(await body).toBe("start-end");
          expect(stopped.code, stopped.err).toBe(143);
        }
      } finally {
        if (running.p.exitCode === null) {
          await stop(running);
        }
      }
    }
  } finally {
    await upstream.stop(true);
    await project.close();
  }
}, 45000);
