import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fixture, ready, start, startBun, stop } from "./support";

test("standalone gates the root entry point and MF types at startup", async () => {
  const module = resolve("packages/server-entry-point/dist/index.js");
  const port = 32177;
  const base = `http://127.0.0.1:${port}/app`;
  const project = await fixture(`export default {
    app: { scope: "test", name: "remote" },
    basePath: "/app",
    server: { host: "127.0.0.1", port: ${port}, modules: [${JSON.stringify(module)}] }
  };`);

  try {
    const assets = join(project.root, "public");
    await mkdir(join(assets, "nested"), { recursive: true });
    await writeFile(join(assets, "nested/index.html"), "nested");
    await writeFile(join(assets, "@mf-types.d.ts"), "export {};".repeat(200));
    await writeFile(join(assets, "@mf-types.zip"), "archive");
    const built = await start(project.root, ["build"], {
      CHEF_ENABLE_ENTRY_POINT: "true",
    }).result();
    expect(built.code, built.err).toBe(0);

    for (const [command, flag, expected] of [
      ["start", undefined, 404],
      ["start", "1", 200],
      ["start", "false", 404],
      ["preview", "0", 200],
    ] as const) {
      const server =
        command === "preview"
          ? start(project.root, ["preview"], { CHEF_ENABLE_ENTRY_POINT: flag })
          : startBun(project.root, ["dist/server/index.js"], {
              CHEF_ENABLE_ENTRY_POINT: flag,
              CHEF_APP_PREFIX: "/external",
            });
      try {
        await ready(port, server, "/health");
        for (const path of [
          "",
          "/",
          "/index.html",
          "/deep/link",
          "//%69ndex.html?query",
          "/@mf-types.d.ts",
          "/%40mf-types.zip",
        ]) {
          const response = await fetch(`${base}${path}`, {
            headers: { accept: "text/html" },
          });
          expect(response.status, `${command} ${flag} ${path}`).toBe(expected);
        }
        const head = await fetch(`${base}/@mf-types.zip`, { method: "HEAD" });
        expect(head.status).toBe(expected);
        const manifest = await fetch(`${base}/mf-manifest.json`);
        expect(manifest.status).toBe(200);
        const nested = await fetch(`${base}/nested/`);
        expect(await nested.text()).toBe("nested");
      } finally {
        await stop(server);
      }
    }
  } finally {
    await project.close();
  }
}, 30000);
