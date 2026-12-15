import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, ready, start, stop } from "./support";

const pluginEntry = pathToFileURL(
  resolve("packages/plugin-env-types/dist/index.js"),
).href;

test("project help skips env types and dev generates declarations before configuring Rsbuild", async () => {
  const port = 32181;
  const project = await fixture(`
    import { existsSync } from "node:fs";
    import { createEnvTypesPlugin } from ${JSON.stringify(pluginEntry)};
    export default {
      app: { scope: "test", name: "env-types" },
      federation: false,
      dev: { host: "127.0.0.1", port: ${port} },
      plugins: [createEnvTypesPlugin()],
      rsbuild: { configure() {
        if (!existsSync("src/variables.d.ts")) {
          throw new Error("Нет деклараций окружения");
        }
      } },
    };`);

  try {
    const env = join(project.root, "src/env.d.ts");
    await writeFile(
      join(project.root, ".env.example"),
      "PUBLIC_TITLE=sample\n",
    );
    const help = await start(project.root, ["help", "--project"]).result();
    expect(help.code, help.err).toBe(0);
    expect(await Bun.file(env).exists()).toBe(false);

    const dev = start(project.root, ["dev"]);
    try {
      await ready(port, dev);
      const references = await readFile(env, "utf8");
      expect(references).toContain("@micro-chef/cli/client");
      expect(references).toContain("./variables.d.ts");
      expect(
        await readFile(join(project.root, "src/variables.d.ts"), "utf8"),
      ).toContain("PUBLIC_TITLE");
    } finally {
      await stop(dev);
    }
  } finally {
    await project.close();
  }
}, 30000);
