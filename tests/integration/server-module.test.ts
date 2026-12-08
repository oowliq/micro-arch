import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

for (const basePath of ["", "/app"]) {
  for (const command of ["dev", "preview"] as const) {
    test(`root server middleware covers generated resources in ${command} at '${basePath}'`, async () => {
      const project = await fixture(
        `export default {
        app: { scope: 'test', name: 'module' }, federation: false,
        basePath: '${basePath}', dev: { host: '127.0.0.1', port: 31981 }, server: { host: '127.0.0.1', port: 31981 }
      };`,
        undefined,
        `
        export default {
          setup(server) {
            return server.onAfterHandle(({request,set}) => {
              set.headers['X-Root'] = 'root';
              if (new URL(request.url).pathname.endsWith('.woff2')) {
                set.headers['Timing-Allow-Origin'] = 'https://portal.example.com';
              }
            });
          },
          routes(app) {
            return app.onBeforeHandle(({set}) => { set.headers['X-Route'] = 'local'; })
              .get('/api', () => 'application');
          }
        };
      `,
      );
      let server: ReturnType<typeof start> | undefined;
      try {
        await mkdir(join(project.root, "public"), { recursive: true });
        await writeFile(join(project.root, "public/font.woff2"), "font-bytes");
        if (command === "preview") {
          const build = await start(project.root, ["build"]).result();
          expect(build.code, build.err).toBe(0);
        }
        server = start(project.root, [command]);
        await ready(31981, server, `${basePath}/`);
        for (const path of ["/", "/font.woff2", "/api"]) {
          const response = await fetch(
            `http://127.0.0.1:31981${basePath}${path}`,
          );
          expect(response.status, path).toBe(200);
          expect(response.headers.get("x-root"), path).toBe("root");
          expect(response.headers.get("x-route"), path).toBe(
            path === "/api" ? "local" : null,
          );
          expect(response.headers.get("timing-allow-origin"), path).toBe(
            path.endsWith(".woff2") ? "https://portal.example.com" : null,
          );
          await response.arrayBuffer();
        }
        const health = await fetch("http://127.0.0.1:31981/health");
        expect(health.status).toBe(200);
        expect(health.headers.has("x-root")).toBe(false);
        await health.arrayBuffer();
      } finally {
        if (server) {
          await stop(server);
        }
        await project.close();
      }
    }, 30000);
  }
}
