import { expect, test } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test.each(["", "/demo/shell"])(
  "public assets are served and copied with basePath %j",
  async (basePath) => {
    const port = 32021;
    const project = await fixture(`export default {
      app: { scope: 'test', name: 'public-assets' },
      basePath: ${JSON.stringify(basePath)}, federation: false,
      dev: { host: '127.0.0.1', port: ${port} }, server: { host: '127.0.0.1', port: ${port} }
    };`);
    const publicDirectory = join(project.root, "public");
    const assetName = "assets/message.txt";
    const assetPath = join(publicDirectory, assetName);
    const assetUrl = `http://127.0.0.1:${port}${basePath}/${assetName}`;

    try {
      await mkdir(join(publicDirectory, "assets"), { recursive: true });
      await writeFile(assetPath, "public asset");

      const development = start(project.root, ["dev"]);

      try {
        await ready(port, development, `${basePath}/${assetName}`);
        expect(await (await fetch(assetUrl)).text()).toBe("public asset");

        await writeFile(assetPath, "updated public asset");
        expect(await (await fetch(assetUrl)).text()).toBe(
          "updated public asset",
        );
      } finally {
        await stop(development);
      }

      const build = await start(project.root, ["build"]).result();

      expect(build.code, build.err).toBe(0);
      expect(
        await readFile(join(project.root, "dist", assetName), "utf8"),
      ).toBe("updated public asset");
      await rm(publicDirectory, { recursive: true });

      const preview = start(project.root, ["preview"]);

      try {
        await ready(port, preview, `${basePath}/${assetName}`);
        const response = await fetch(assetUrl);

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toContain("text/plain");
        expect(await response.text()).toBe("updated public asset");

        const head = await fetch(assetUrl, { method: "HEAD" });

        expect(head.status).toBe(200);
        expect(await head.text()).toBe("");
        expect(
          (await fetch(`http://127.0.0.1:${port}${basePath}/missing.txt`))
            .status,
        ).toBe(404);
      } finally {
        await stop(preview);
      }
    } finally {
      await project.close();
    }
  },
  45000,
);
