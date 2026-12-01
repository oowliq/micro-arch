import { expect, test } from "bun:test";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

test("Rsbuild has no dependency or source import on Elysia", async () => {
  const root = join(import.meta.dir, "..");
  const manifest = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );

  expect(manifest.dependencies).not.toHaveProperty("@micro-chef/plugin-elysia");
  const source = join(root, "src");

  for (const file of await readdir(source, { recursive: true })) {
    if (file.endsWith(".ts")) {
      expect(await readFile(join(source, file), "utf8")).not.toContain(
        "plugin-elysia",
      );
    }
  }
});
