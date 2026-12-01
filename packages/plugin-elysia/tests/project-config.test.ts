import { test, expect } from "bun:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { projectServerConfig } from "../src/project-config";

async function evaluate(source: string) {
  const projected = projectServerConfig(source, "/arch.config.ts");
  const temporary = await mkdtemp(join(tmpdir(), "arch-projection-test-"));

  try {
    const file = join(temporary, "config.ts");

    await writeFile(file, projected);
    const module = await import(pathToFileURL(file).href);

    return typeof module.default === "function"
      ? await module.default()
      : module.default;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

test("server projection resolves local config bindings and removes local build-only imports", async () => {
  const config =
    await evaluate(`import {merge} from 'nonexistent-build-only-package';
 const value = 'outer';
 export default async () => {
  const value = 'server closure';
  const buildOptions = merge({});
  const config = {app:{scope:'test',name:'test'}, server:{configure:()=>value}, rsbuild:{configure:()=>buildOptions}};
  return config;
 };`);

  expect(config.server.configure()).toBe("server closure");
});

test("server projection preserves shared closures and side effects", async () => {
  const config = await evaluate(`let ready = false; (()=>{ready=true})();
 const message = 'shared';
 export default {server:{configure:()=>ready && message},rsbuild:{configure:()=>message}};`);

  expect(config.server.configure()).toBe("shared");
});

test("opaque factories and self-referencing config retain semantics", async () => {
  const config =
    await evaluate(`const config = {federation:{name:'kept'},server:{configure:()=>config.federation.name}};
 const create = ()=>config;
 export default ()=>create();`);

  expect(config.server.configure()).toBe("kept");
});

test("server projection follows aliased defineConfig and conditional factory returns", async () => {
  const config = await evaluate(`
    import { defineConfig as define } from '@micro-arch/cli';
    import { buildOnly } from 'nonexistent-build-only-package';
    const message = 'server closure';
    export default define(async () => {
      const build = () => buildOnly();
      const chooseServer = true;
      return chooseServer
        ? { server: { configure: () => message }, rsbuild: { configure: build } }
        : { server: { port: 4000 }, plugins: [build()] };
    });
  `);

  expect(config.server.configure()).toBe("server closure");
  expect(Object.hasOwn(config, "rsbuild")).toBe(false);
});

test("server projection preserves the original source after a partially opaque branch", () => {
  const source = `
    const createConfig = () => ({ server: { port: 4000 } });
    export default () => process.env.CUSTOM
      ? { server: { port: 3000 }, federation: false }
      : createConfig();
  `;

  expect(projectServerConfig(source, "/arch.config.ts")).toBe(source);
});

test("server projection removes the selected plugin and its build-only closure", async () => {
  const config = await evaluate(`
    import { serverPreset } from 'nonexistent-build-only-package';
    const createServer = () => serverPreset();
    export default { preset: createServer(), server: { host: 'runtime-host' } };
  `);

  expect(config.server.host).toBe("runtime-host");
  expect(config).not.toHaveProperty("preset");
});
