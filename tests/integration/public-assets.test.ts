import { expect, test } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test("preview only publishes files from the current build when cleanup is disabled", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "public-assets" }, federation: false,
    server: { host: "127.0.0.1", port: 32021 },
    rsbuild: { configure(config) {
      config.output.cleanDistPath = false;
      config.server.publicDir = [
        { ignore: ["ignored", "reports/*", "!reports/current.txt"] },
        { name: "extra" },
      ];
    } },
  };`);
  try {
    const output = join(project.root, "dist");
    const old = join(project.root, "public/old.txt");
    await mkdir(join(project.root, "public/ignored"), { recursive: true });
    await mkdir(join(project.root, "extra"));
    await mkdir(join(project.root, "public/reports"));
    await writeFile(
      join(project.root, "public/reports/current.txt"),
      "published",
    );
    await writeFile(old, "old");
    await writeFile(join(project.root, "extra/current.txt"), "current");
    await writeFile(join(project.root, "extra/.hidden.txt"), "hidden");
    const first = await start(project.root, ["build"]).result();
    expect(first.code, first.err).toBe(0);
    await rm(old);
    await mkdir(join(output, "ignored"), { recursive: true });
    await writeFile(join(output, "ignored/report.txt"), "private");
    await writeFile(join(project.root, "public/ignored/report.txt"), "ignored");
    await writeFile(join(output, "unrelated.txt"), "private");
    const second = await start(project.root, ["build"]).result();
    expect(second.code, second.err).toBe(0);
    const preview = start(project.root, ["preview"]);
    try {
      await ready(32021, preview);
      const base = "http://127.0.0.1:32021/";
      expect(await (await fetch(`${base}current.txt`)).text()).toBe("current");
      expect(await (await fetch(`${base}reports/current.txt`)).text()).toBe(
        "published",
      );
      for (const path of [
        "old.txt",
        "ignored/report.txt",
        "unrelated.txt",
        ".hidden.txt",
      ]) {
        expect(await Bun.file(join(output, path)).exists()).toBe(true);
        expect((await fetch(base + path)).status).toBe(404);
      }
    } finally {
      await stop(preview);
    }
  } finally {
    await project.close();
  }
}, 30000);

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
    const repeatedSlash = assetUrl.replace("/assets/", "/assets//");

    try {
      await mkdir(join(publicDirectory, "assets"), { recursive: true });
      await writeFile(assetPath, "public asset");

      const development = start(project.root, ["dev"]);

      try {
        await ready(port, development, `${basePath}/${assetName}`);
        expect(await (await fetch(assetUrl)).text()).toBe("public asset");
        expect(await (await fetch(repeatedSlash)).text()).toBe("public asset");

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
        expect(await (await fetch(repeatedSlash)).text()).toBe(
          "updated public asset",
        );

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
