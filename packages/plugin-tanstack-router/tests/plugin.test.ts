import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRegistry } from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  type ContributionContext,
  type RsbuildConfig,
} from "@micro-chef/plugin-rsbuild";
import { createTanStackRouterPlugin } from "../src/index";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function fixture(command = "build") {
  const root = await mkdtemp(join(tmpdir(), "chef router "));
  roots.push(root);
  const registry = createRegistry();
  const plugin = createTanStackRouterPlugin();
  plugin.setup(registry.api(plugin.id));
  const context: ContributionContext = {
    root,
    command,
    mode: "production",
    app: { scope: "test", name: "routes" },
    config: {
      basePath: "",
      app: { scope: "test", name: "routes", entry: "./src/index.ts" },
      server: { host: "localhost", port: 3000 },
      dev: { host: "localhost", port: 3000 },
      output: { dir: "dist", assetPrefix: "auto" },
      rsbuild: {},
    },
    signal: new AbortController().signal,
    logger: console,
    onDispose() {},
    proxyRemotes: false,
    addResourceProxy() {},
    addRemote() {},
    protectPlugin() {},
  };

  return {
    root,
    apply: (config: RsbuildConfig) =>
      registry.apply(rsbuildConfigPoint, config, context),
  };
}

test("does not configure Rspack without a project manifest or React Router", async () => {
  const project = await fixture();
  const config: RsbuildConfig = { tools: { rspack: { devtool: false } } };
  expect(await project.apply(config)).toBe(config);
  await writeFile(
    join(project.root, "package.json"),
    JSON.stringify({
      dependencies: { "@tanstack/react-query": "1.0.0" },
    }),
  );
  await writeFile(join(project.root, "tsr.config.json"), "invalid");
  expect(await project.apply(config)).toBe(config);
});

test.each([
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
])(
  "detects React Router in %s and preserves existing Rspack configuration",
  async (group) => {
    const project = await fixture();
    await writeFile(
      join(project.root, "package.json"),
      JSON.stringify({
        [group]: { "@tanstack/react-router": "^1.0.0" },
      }),
    );
    const existing = { devtool: false as const };
    const config = await project.apply({ tools: { rspack: existing } });
    expect(config.tools?.rspack).toEqual([existing, expect.any(Function)]);
  },
);

test("dev preserves an existing Rspack configuration chain", async () => {
  const project = await fixture("dev");
  await writeFile(
    join(project.root, "package.json"),
    JSON.stringify({
      dependencies: { "@tanstack/react-router": "^1.0.0" },
    }),
  );
  const existing = [
    { devtool: false as const },
    { optimization: { minimize: false } },
  ];
  const config = await project.apply({ tools: { rspack: existing } });
  expect(config.tools?.rspack).toEqual([...existing, expect.any(Function)]);
});

test.each(["preview", "types", "diagnostics"])(
  "%s does not inspect the project",
  async (command) => {
    const project = await fixture(command);
    await rm(project.root, { recursive: true });
    const config: RsbuildConfig = {};
    expect(await project.apply(config)).toBe(config);
  },
);

test.each(['{"dependencies":[]}', "invalid-json"])(
  "rejects malformed manifest %s",
  async (manifest) => {
    const project = await fixture();
    await writeFile(join(project.root, "package.json"), manifest);
    await expect(project.apply({})).rejects.toThrow(
      "некорректные зависимости package.json",
    );
  },
);
