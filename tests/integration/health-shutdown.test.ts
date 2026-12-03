import { expect, test } from "bun:test";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

// A detached handler's timer can outlive its HTTP connection after force stop.
test.skipIf(process.platform === "win32")(
  "shutdown watchdog survives completed HTTP cleanup in preview and standalone",
  async () => {
    const port = 32556;
    const project = await fixture(
      `export default {
    app: { scope: 'demo', name: 'shutdown' }, federation: false,
    server: { host: '127.0.0.1', port: ${port} }
  };`,
      undefined,
      `export default { configure(app) {
    let entered = false;
    return app.get('/entered', () => entered ? 'yes' : new Response('no', {status:503}))
      .get('/slow', async () => { entered = true; await Bun.sleep(20000); return 'late'; });
  } };`,
    );
    try {
      const built = await start(project.root, ["build"]).result();
      expect(built.code, built.err).toBe(0);
      for (const mode of ["preview", "standalone"]) {
        let running: ReturnType<typeof start>;
        if (mode === "preview") {
          running = start(project.root, ["preview"]);
        } else {
          const child = Bun.spawn(
            [
              process.execPath,
              "--no-env-file",
              join(project.root, "dist/server/index.js"),
            ],
            {
              cwd: project.root,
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
        }
        try {
          await ready(port, running, "/health");
          const response = fetch(`http://127.0.0.1:${port}/slow`).catch(
            () => undefined,
          );
          await ready(port, running, "/entered");
          const began = performance.now();
          const stopped = await stop(running);
          expect(stopped.code, stopped.err).toBe(143);
          expect(performance.now() - began).toBeLessThan(8200);
          await response;
        } finally {
          if (running.p.exitCode === null) {
            running.p.kill("SIGKILL");
            await running.p.exited;
          }
        }
      }
    } finally {
      await project.close();
    }
  },
  25000,
);
