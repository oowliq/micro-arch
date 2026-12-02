import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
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
        server: { host: "127.0.0.1", port: 31965 },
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
          "http://127.0.0.1:31965/__chef/remotes/test-remote/mf-manifest.json",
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
