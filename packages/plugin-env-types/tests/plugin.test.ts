import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRegistry, createSession } from "@micro-chef/core";
import { createEnvTypesPlugin } from "../src/index";

const clientReference = '/// <reference types="@micro-chef/cli/client" />';
const variablesReference = '/// <reference path="./variables.d.ts" />';
const runtimeReference = '/// <reference path="./runtime-config.d.ts" />';

let root: string;
let example: string;
let env: string;
let variables: string;
let runtime: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "chef env types "));
  example = join(root, ".env.example");
  env = join(root, "src/env.d.ts");
  variables = join(root, "src/variables.d.ts");
  runtime = join(root, "src/runtime-config.d.ts");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function run(command: string, runtimeConfig?: Record<string, string>) {
  const registry = createRegistry();
  const plugin = createEnvTypesPlugin();
  plugin.setup(registry.api(plugin.id));
  const session = createSession({
    registry,
    root,
    command,
    mode: "development",
    app: { scope: "test", name: "env" },
    config: { runtimeConfig },
    signal: new AbortController().signal,
    logger: console,
  });

  return session.execute(async () => {});
}

test("beforeCommand leaves preview and the explicit types handler to run without generating env files", async () => {
  await writeFile(example, "PUBLIC_KEY=example");
  await run("preview");
  await run("types");
  expect(await readdir(root)).toEqual([".env.example"]);
});

test.each(["dev", "build"])(
  "%s adds only the client reference without an example",
  async (command) => {
    await run(command);
    await run(command);
    expect(await readFile(env, "utf8")).toBe(`${clientReference}\n`);
    expect(await Bun.file(variables).exists()).toBe(false);
    expect(await Bun.file(runtime).exists()).toBe(false);
  },
);

test("runtime keys are independent of dotenv and stable across binding changes", async () => {
  await run("dev", { title: "APP_TITLE", apiUrl: "APP_API" });
  expect(await readFile(env, "utf8")).toBe(
    `${clientReference}\n${runtimeReference}\n`,
  );
  const declarations = await readFile(runtime, "utf8");
  expect(declarations).toContain('declare module "@micro-chef/runtime"');
  expect(declarations).toContain('readonly "apiUrl": string');
  expect(declarations).toContain('readonly "title": string');
  expect(declarations).not.toContain("APP_");
  expect(await Bun.file(variables).exists()).toBe(false);

  await utimes(runtime, 1000, 1000);
  await writeFile(example, "PUBLIC_KEY=example");
  await run("build", { apiUrl: "OTHER_API", title: "OTHER_TITLE" });
  expect((await stat(runtime)).mtimeMs).toBe(1000000);
  expect(await readFile(variables, "utf8")).toContain("PUBLIC_KEY");
  expect(await readFile(env, "utf8")).toBe(
    `${variablesReference}\n${clientReference}\n${runtimeReference}\n`,
  );
});

test("an empty runtime map has no keys and removing it clears the augmentation", async () => {
  await run("build", { oldKey: "APP_OLD" });
  await run("dev", {});
  const empty = await readFile(runtime, "utf8");
  expect(empty).not.toContain("oldKey");
  expect(empty).toContain('declare module "@micro-chef/runtime"');
  expect(empty).toContain("Record<never, string>");

  await run("build");
  expect(await readFile(runtime, "utf8")).not.toContain("declare module");
  await run("dev", { newKey: "APP_NEW" });
  expect(await readFile(runtime, "utf8")).toContain("newKey");
  expect(await readFile(env, "utf8")).toBe(
    `${clientReference}\n${runtimeReference}\n`,
  );

  // Даже без ссылки из env.d.ts TypeScript может включить файл по src/**/*.
  await rm(env);
  await run("build");
  expect(await readFile(runtime, "utf8")).not.toContain("newKey");
});

test("respects manual runtime declarations and existing reference paths", async () => {
  await mkdir(join(root, "src"));
  const manual = "interface UserSettings {}";
  const references = `\uFEFF${clientReference}\r\n/// <reference path='runtime-config.d.ts' />\r\n`;
  await writeFile(env, references);
  await writeFile(runtime, manual);
  await run("dev");
  await expect(run("dev", {})).rejects.toThrow("src/runtime-config.d.ts");
  expect(await readFile(runtime, "utf8")).toBe(manual);

  await rm(runtime);
  await run("dev", {});
  expect(await readFile(env, "utf8")).toBe(references);
});

test("without an example manual declarations in both files survive", async () => {
  await mkdir(join(root, "src"));
  const manual = "interface Window { custom: string }";
  await writeFile(env, manual);
  await writeFile(variables, "interface Manual {}");
  await run("build");
  expect(await readFile(env, "utf8")).toBe(`${clientReference}\n${manual}`);
  expect(await readFile(variables, "utf8")).toBe("interface Manual {}");
});

test("dev reads only dotenv keys, including quoted multiline and empty assignments", async () => {
  await writeFile(
    example,
    [
      "# COMMENT=ignored",
      'export PUBLIC_LABEL="example',
      'NOT_A_KEY=secret"',
      "SERVER_TOKEN=",
      "PUBLIC_LABEL=duplicate",
      "service.key-name=example",
    ].join("\n"),
  );
  await writeFile(join(root, ".env"), "LOCAL_ONLY=secret");
  await run("dev");

  expect(await readFile(env, "utf8")).toBe(
    `${clientReference}\n${variablesReference}\n`,
  );
  const declarations = await readFile(variables, "utf8");
  expect(declarations).toContain('"SERVER_TOKEN"?: string');
  expect(declarations).toContain('"service.key-name"?: string');
  expect(declarations.match(/"PUBLIC_LABEL"/g)).toHaveLength(1);
  expect(declarations).not.toMatch(
    /COMMENT|NOT_A_KEY|LOCAL_ONLY|secret|duplicate/,
  );
});

test("build preserves a hand-edited file including its BOM and line endings across updates", async () => {
  await mkdir(join(root, "src"));
  const manual =
    '/// <reference types="node" />\r\ninterface Window { custom: string }';
  await writeFile(env, `\uFEFF${manual}`);
  await writeFile(example, "PUBLIC_OLD=1");
  await run("build");
  const reference = `\uFEFF${clientReference}\r\n${variablesReference}\r\n`;
  expect(await readFile(env, "utf8")).toBe(reference + manual);

  const edited = `${reference}${manual}\r\nexport {};\r\n`;
  await writeFile(env, edited);
  await writeFile(example, "PUBLIC_NEW=2");
  await run("dev");
  expect(await readFile(env, "utf8")).toBe(edited);
  const updated = await readFile(variables, "utf8");
  expect(updated).toContain("PUBLIC_NEW");
  expect(updated).not.toContain("PUBLIC_OLD");

  await rm(example);
  await run("build");
  expect(await readFile(env, "utf8")).toBe(edited);
  expect(await readFile(variables, "utf8")).toBe(updated);

  await writeFile(example, "");
  await run("build");
  expect(await readFile(variables, "utf8")).not.toContain("PUBLIC_NEW");
});

test("keeps an existing reference and skips writes when only values change", async () => {
  await mkdir(join(root, "src"));
  const manual =
    "// app\n/// <reference path='variables.d.ts'/>\n/// <reference types='@micro-chef/cli/client' />\n";
  await writeFile(env, manual);
  await writeFile(example, "PUBLIC_TITLE=first");
  await run("build");
  await utimes(env, 1000, 1000);
  await utimes(variables, 1000, 1000);
  await writeFile(example, "PUBLIC_TITLE=second");
  await run("build");
  expect(await readFile(env, "utf8")).toBe(manual);
  expect((await stat(env)).mtimeMs).toBe(1000000);
  expect((await stat(variables)).mtimeMs).toBe(1000000);
});

test("refuses to overwrite a manually maintained variables.d.ts", async () => {
  await mkdir(join(root, "src"));
  await writeFile(example, "PUBLIC_LABEL=");
  await writeFile(variables, "interface Manual {}");
  await expect(run("build")).rejects.toThrow("src/variables.d.ts");
  expect(await readFile(variables, "utf8")).toBe("interface Manual {}");
  expect(await Bun.file(env).exists()).toBe(false);
});

test("a reference below a declaration is only a comment", async () => {
  await mkdir(join(root, "src"));
  const manual =
    'interface Window {}\n/// <reference path="./variables.d.ts" />\n';
  await writeFile(env, manual);
  await writeFile(example, "PUBLIC_KEY=");
  await run("build");
  await run("build");
  expect(await readFile(env, "utf8")).toBe(
    `${clientReference}\n${variablesReference}\n${manual}`,
  );
});

test("adds client types to a project with an existing variables reference", async () => {
  await mkdir(join(root, "src"));
  const manual = `${variablesReference}\n// declare module "*.png" {}\ndeclare module "*.custom" {}\n`;
  await writeFile(env, manual);
  await writeFile(example, "PUBLIC_KEY=");
  await run("build");
  await run("dev");
  expect(await readFile(env, "utf8")).toBe(`${clientReference}\n${manual}`);
});

test.each([
  "declare module '*.png' { const content: string; export default content; }",
  'declare module "*.svg" { const icon: string; export default icon; }',
  '/// <reference types="@rsbuild/core/types" />',
])("avoids duplicate image declarations with %s", async (manual) => {
  await mkdir(join(root, "src"));
  await writeFile(env, manual);
  await writeFile(example, "PUBLIC_KEY=");
  await run("build");
  expect(await readFile(env, "utf8")).toBe(`${variablesReference}\n${manual}`);
});

test("does not follow a linked src directory", async () => {
  const target = join(root, "shared");
  await mkdir(target);
  await symlink(
    target,
    join(root, "src"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await writeFile(example, "PUBLIC_KEY=");
  await expect(run("dev")).rejects.toThrow("src");
  expect(await readdir(target)).toEqual([]);
});
