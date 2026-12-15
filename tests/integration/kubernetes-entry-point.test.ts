import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, start } from "./support";

const pluginEntry = pathToFileURL(
  resolve("packages/plugin-kubernetes-entry-point/dist/index.js"),
).href;

test.each([
  { mode: "prod", target: "kubernetes", save: undefined, keep: false },
  { mode: "prod", target: "kubernetes", save: "false", keep: false },
  { mode: "prod", target: "kubernetes", save: "true", keep: true },
  { mode: "production", target: "kubernetes", save: undefined, keep: true },
  { mode: "prod", target: "standalone", save: undefined, keep: true },
])(
  "Kubernetes entry point %j",
  async ({ mode, target, save, keep }) => {
    const attributes =
      save === undefined ? undefined : { "save-k8s-prod-entry-point": save };
    const project = await fixture(`
      import { createKubernetesEntryPointPlugin } from ${JSON.stringify(pluginEntry)};
      export default {
        app: {
          scope: "test",
          name: "remote",
          attributes: { "save-k8s-prod-entry-point": "true" },
        },
        attributes: ${JSON.stringify(attributes)},
        plugins: [createKubernetesEntryPointPlugin()],
      };
    `);

    try {
      const output = join(project.root, "custom");
      const nested = join(project.root, "public", "nested");
      await mkdir(nested, { recursive: true });
      await writeFile(join(nested, "index.html"), "nested");

      const build = await start(project.root, [
        "build",
        "--debug",
        "--mode",
        mode,
        "--target",
        target,
        "--out-dir",
        "custom",
      ]).result();

      expect(build.code, build.err).toBe(0);
      if (!keep) {
        expect(build.out).toContain("index.html исключён из сборки");
      } else if (save === "true") {
        expect(build.out).toContain("включён save-k8s-prod-entry-point");
      } else {
        expect(build.out).toContain(
          "требуется build --mode prod --target kubernetes",
        );
      }
      expect(await Bun.file(join(output, "index.html")).exists()).toBe(keep);
      expect(await Bun.file(join(output, "nested/index.html")).text()).toBe(
        "nested",
      );
      expect(await Bun.file(join(output, "mf-manifest.json")).exists()).toBe(
        true,
      );
    } finally {
      await project.close();
    }
  },
  30000,
);
