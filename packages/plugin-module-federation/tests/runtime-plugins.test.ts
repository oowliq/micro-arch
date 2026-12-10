import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveRuntimePlugins } from "../src/runtime-plugins";
import type { FederationOptions } from "../src/config";

test("runtime plugins resolve from the project without executing them or mutating options", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef runtime plugins "));
  const packageRoot = join(root, "node_modules/@example/runtime");
  const options = Object.freeze({ enabled: true });

  try {
    await mkdir(packageRoot, { recursive: true });
    await writeFile(
      join(root, "local.ts"),
      'throw new Error("must not execute during config");',
    );
    await writeFile(
      join(packageRoot, "package.json"),
      JSON.stringify({ type: "module", exports: "./index.js" }),
    );
    await writeFile(
      join(packageRoot, "index.js"),
      'throw new Error("must not execute during config");',
    );
    const plugins: FederationOptions["runtimePlugins"] = [
      "./local.ts",
      ["@example/runtime", options],
      join(root, "local.ts"),
      pathToFileURL(join(packageRoot, "index.js")).href,
    ];

    expect(resolveRuntimePlugins(root, plugins)).toEqual([
      join(root, "local.ts"),
      [join(packageRoot, "index.js"), options],
      join(root, "local.ts"),
      join(packageRoot, "index.js"),
    ]);
    expect(plugins).toEqual([
      "./local.ts",
      ["@example/runtime", options],
      join(root, "local.ts"),
      pathToFileURL(join(packageRoot, "index.js")).href,
    ]);
    expect(() => resolveRuntimePlugins(root, ["./missing.ts"])).toThrow(
      "federation.runtimePlugins.0",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
