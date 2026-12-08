import { expect, test } from "bun:test";
import { join } from "node:path";
import { fixture, start, ready, stop } from "./support";

function events(text: string): Array<Record<string, unknown>> {
  return text
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("preview and standalone emit only JSON runtime logs with access and error context", async () => {
  const project = await fixture(
    `export default {app:{scope:'test',name:'logs'},federation:false,dev: { host:'127.0.0.1',port:19561 }, server:{host:'127.0.0.1',port:19561},backends:[{from:'/api',to:'http://127.0.0.1:1'}]};`,
    undefined,
    `console.log('server module loaded'); export default { routes(app){console.info('server configured'); return app.get('/console',()=>{console.log('console count=%d',2,{ready:true}); console.error(new Error('console failure')); return 'ok';}).get('/failure',()=>{throw new Error('runtime fixture failure');}).get('/ok',()=>({ok:true}));}};`,
  );
  try {
    expect((await start(project.root, ["build"]).result()).code).toBe(0);
    for (const command of ["preview", "standalone"] as const) {
      let running: ReturnType<typeof start>;
      if (command === "preview") {
        running = start(project.root, ["preview"], { NODE_ENV: "production" });
      } else {
        const p = Bun.spawn(
          [
            process.execPath,
            "--no-env-file",
            join(project.root, "dist/server/index.js"),
          ],
          {
            cwd: project.root,
            env: { ...process.env, NODE_ENV: "production" },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const out = new Response(p.stdout).text();
        const err = new Response(p.stderr).text();
        running = {
          p,
          async result() {
            return { code: await p.exited, out: await out, err: await err };
          },
        };
      }
      let captured: Awaited<ReturnType<typeof stop>>;
      try {
        await ready(19561, running, "/health");
        for (const path of [
          "/ok",
          "/console",
          "/failure",
          "/api/down",
          "/missing.js",
        ]) {
          const response = await fetch(
            `http://127.0.0.1:19561${path}?token=private-sentinel`,
            {
              headers: {
                "x-request-id": `check-${path.slice(1).replaceAll("/", "-")}`,
                authorization: "Bearer private-header",
              },
            },
          );
          expect(response.headers.get("x-request-id")).toBeTruthy();
          await response.body?.cancel();
        }
      } finally {
        captured = await stop(running);
      }
      const output = events(captured.out);
      const errors = events(captured.err);
      expect(output).toContainEqual(
        expect.objectContaining({
          message: "server module loaded",
          "log.level": "info",
        }),
      );
      expect(output).toContainEqual(
        expect.objectContaining({
          message: "server configured",
          "log.level": "info",
        }),
      );
      expect(output).toContainEqual(
        expect.objectContaining({
          message: "console count=2 { ready: true }",
          "log.level": "info",
        }),
      );
      expect(errors).toContainEqual(
        expect.objectContaining({
          "error.message": "console failure",
          "log.level": "error",
        }),
      );
      expect(
        output.some((entry) => entry["event.action"] === "server_started"),
      ).toBe(true);
      expect(output.some((entry) => entry["url.path"] === "/health")).toBe(
        true,
      );
      expect(errors).toContainEqual(
        expect.objectContaining({
          "http.request.id": "check-failure",
          "http.response.status_code": 500,
          "log.level": "error",
          "error.message": "runtime fixture failure",
        }),
      );
      expect(errors).toContainEqual(
        expect.objectContaining({
          "http.request.id": "check-api-down",
          "event.action": "proxy_error",
        }),
      );
      expect(errors).toContainEqual(
        expect.objectContaining({
          "http.response.status_code": 502,
          "event.action": "http_request",
        }),
      );
      expect(captured.out + captured.err).not.toContain("private-sentinel");
      expect(captured.out + captured.err).not.toContain("private-header");
      expect(captured.out + captured.err).not.toContain("\u001b");
      expect(captured.out).not.toContain("◆");
    }
  } finally {
    await project.close();
  }
}, 60000);

for (const level of ["silent", "error", "warn"] as const) {
  test(`${level} filters HTTP access and errors in dev and the built preview`, async () => {
    const project = await fixture(
      `export default {app:{scope:'test',name:'log-level'},federation:false,dev: { host:'127.0.0.1',port:19562 }, server:{host:'127.0.0.1',port:19562},rsbuild:{configure(config){config.logLevel='${level}';}}};`,
      undefined,
      `console.info('module info'); export default { routes(app){return app.get('/warning',()=>{console.info('console info'); console.warn('console warning'); console.error('console error'); return new Response('no',{status:403});}).get('/failure',()=>{throw new Error('level fixture');});}};`,
    );
    try {
      expect((await start(project.root, ["build"]).result()).code).toBe(0);
      for (const command of ["dev", "preview"]) {
        const running = start(project.root, [command], {
          NODE_ENV: "production",
        });
        let captured: Awaited<ReturnType<typeof stop>>;
        try {
          await ready(19562, running, "/health");
          for (const path of ["/warning", "/failure"]) {
            const response = await fetch(`http://127.0.0.1:19562${path}`);
            await response.body?.cancel();
          }
        } finally {
          captured = await stop(running);
        }
        expect(captured.out).toBe("");
        const errors = events(captured.err);
        expect(
          errors.some((entry) => entry.message === "console warning"),
        ).toBe(level === "warn");
        expect(errors.some((entry) => entry.message === "console error")).toBe(
          level !== "silent",
        );
        expect(errors.some((entry) => entry["log.level"] === "warn")).toBe(
          level === "warn",
        );
        expect(errors.some((entry) => entry["log.level"] === "error")).toBe(
          level !== "silent",
        );
        if (level === "silent") {
          expect(errors).toHaveLength(0);
        }
      }
    } finally {
      await project.close();
    }
  }, 30000);
}
