import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fixture, ready, start, stop } from "./support";

const outputMutations = [
  ["configure", `config.output.distPath = { root: "custom-output" };`],
  [
    "modifyRsbuildConfig",
    `config.plugins.push({
    name: "redirect-output",
    setup(api) {
      api.modifyRsbuildConfig((native) => {
        native.output.distPath = { root: "custom-output" };
      });
    },
  });`,
  ],
  [
    "modifyRspackConfig",
    `config.plugins.push({
    name: "redirect-output",
    setup(api) {
      api.modifyRspackConfig((native) => {
        native.output.path = outputDirectory;
      });
    },
  });`,
  ],
  [
    "Rsbuild cleanup root",
    `config.plugins.push({
    name: "redirect-cleanup",
    setup(api) {
      api.modifyRsbuildConfig((native) => {
        native.output.distPath = { root: "custom-output" };
      });
      api.modifyRspackConfig((native) => {
        native.output.path = context.config.output.dir;
      });
    },
  });`,
  ],
  [
    "onBeforeCreateCompiler",
    `config.plugins.push({
    name: "redirect-output",
    setup(api) {
      api.onBeforeCreateCompiler({
        order: "post",
        handler({ bundlerConfigs }) {
          for (const native of bundlerConfigs) {
            native.output.path = outputDirectory;
          }
        },
      });
    },
  });`,
  ],
] as const;

for (const [phase, mutation] of outputMutations) {
  test(`${phase} cannot redirect output or clean another directory`, async () => {
    const project = await fixture(`
      import { resolve } from "node:path";
      export default {
        app: { scope: "test", name: "output" },
        federation: false,
        rsbuild: {
          configure(config, context) {
            const outputDirectory = resolve(context.root, "custom-output");
            ${mutation}
          },
        },
      };
    `);

    try {
      const redirectedOutput = join(project.root, "custom-output");

      await mkdir(redirectedOutput);
      await writeFile(join(redirectedOutput, "keep.txt"), "keep");
      const result = await start(project.root, ["build"]).result();

      expect(result.code).toBe(2);
      expect(result.err).toMatch(/output\.dir.*--out-dir/);
      expect(await readFile(join(redirectedOutput, "keep.txt"), "utf8")).toBe(
        "keep",
      );
      expect(await readdir(redirectedOutput)).toEqual(["keep.txt"]);
      expect(
        await Bun.file(join(project.root, "dist/index.html")).exists(),
      ).toBe(false);
    } finally {
      await project.close();
    }
  });
}

for (const useOverride of [false, true]) {
  test(`build and preview share ${useOverride ? "--out-dir" : "output.dir"}`, async () => {
    const port = useOverride ? 31842 : 31841;
    const project = await fixture(`export default {
      app: { scope: "test", name: "output" },
      federation: false,
      output: { dir: "configured-output" },
      server: { host: "127.0.0.1", port: ${port} },
    };`);
    const options = useOverride ? ["--out-dir", "cli-output"] : [];
    const outputDirectory = useOverride ? "cli-output" : "configured-output";

    try {
      const build = await start(project.root, ["build", ...options]).result();

      expect(build.code).toBe(0);
      expect(
        await Bun.file(
          join(project.root, outputDirectory, "server/index.js"),
        ).exists(),
      ).toBe(true);
      const preview = start(project.root, ["preview", ...options]);

      try {
        await ready(port, preview);
        const response = await fetch(`http://127.0.0.1:${port}/`);

        expect(response.status).toBe(200);
        expect(await response.text()).toContain("<script");
      } finally {
        await stop(preview);
      }
    } finally {
      await project.close();
    }
  }, 30000);
}
