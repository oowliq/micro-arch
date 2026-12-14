import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRegistry, createSession } from "@micro-chef/core";
import { createKubernetesEntryPointPlugin } from "../src/index";

let root: string;
let entry: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "chef entry point "));
  entry = join(root, "index.html");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function session(command: string) {
  const registry = createRegistry();
  const plugin = createKubernetesEntryPointPlugin();
  plugin.setup(registry.api(plugin.id));

  const input = {
    registry,
    root,
    command,
    mode: "prod",
    target: "kubernetes",
    app: { scope: "test", name: "remote" },
    config: { output: { dir: root } },
    signal: new AbortController().signal,
    logger: console,
  };

  return createSession(input);
}

test("a failed build keeps the previous entry point", async () => {
  await writeFile(entry, "previous");
  await expect(
    session("build").execute(async () => {
      throw new Error("build failed");
    }),
  ).rejects.toThrow("build failed");
  expect(await Bun.file(entry).text()).toBe("previous");
});

test("non-build commands keep the entry point", async () => {
  await writeFile(entry, "previous");
  await session("preview").execute(async () => {});
  expect(await Bun.file(entry).text()).toBe("previous");
});

test("a build without HTML succeeds", async () => {
  await session("build").execute(async () => {});
  expect(await Bun.file(entry).exists()).toBe(false);
});

test("a directory named index.html is never deleted recursively", async () => {
  await mkdir(entry);
  const nested = join(entry, "content.txt");
  await writeFile(nested, "keep");
  await expect(session("build").execute(async () => {})).rejects.toThrow(
    "Не удалось удалить index.html",
  );
  expect(await Bun.file(nested).text()).toBe("keep");
});
