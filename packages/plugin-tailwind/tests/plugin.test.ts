import { afterEach, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRegistry } from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  type ContributionContext,
  type RsbuildConfig,
} from "@micro-chef/plugin-rsbuild";
import { createTailwindPlugin } from "../src/index";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function fixture(command = "build") {
  const root = await mkdtemp(join(tmpdir(), "chef tailwind "));
  roots.push(root);
  const registry = createRegistry();
  const plugin = createTailwindPlugin();
  plugin.setup(registry.api(plugin.id));
  const context: ContributionContext = {
    root,
    command,
    mode: "production",
    app: { scope: "test", name: "styles" },
    config: {
      basePath: "",
      app: { scope: "test", name: "styles", entry: "./src/index.ts" },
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

test("does not configure PostCSS without a Tailwind config file", async () => {
  const project = await fixture();
  await mkdir(join(project.root, "tailwind.config.js"));
  const config: RsbuildConfig = { tools: { postcss: { sourceMap: true } } };
  expect(await project.apply(config)).toBe(config);
});

test.each(["js", "cjs", "mjs", "ts", "cts", "mts"])(
  "detects tailwind.config.%s without evaluating it during configuration",
  async (extension) => {
    const project = await fixture();
    await writeFile(
      join(project.root, `tailwind.config.${extension}`),
      'throw new Error("must stay lazy");',
    );
    const existing = { sourceMap: true };
    const config = await project.apply({ tools: { postcss: existing } });
    expect(config.tools?.postcss).toEqual([existing, expect.any(Function)]);
  },
);

test("preserves a PostCSS configuration chain", async () => {
  const project = await fixture("dev");
  await writeFile(
    join(project.root, "tailwind.config.cjs"),
    "module.exports = {};",
  );
  const existing = [
    { sourceMap: true },
    { postcssOptions: { map: false as const } },
  ];
  const config = await project.apply({ tools: { postcss: existing } });
  expect(config.tools?.postcss).toEqual([...existing, expect.any(Function)]);
});

test("preview does not inspect or configure Tailwind", async () => {
  const project = await fixture("preview");
  await rm(project.root, { recursive: true });
  const config: RsbuildConfig = {};
  expect(await project.apply(config)).toBe(config);
});
