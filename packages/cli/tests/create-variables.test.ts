import { expect, test } from "bun:test";
import { chooseTemplate, resolveVariables } from "../src/create/variables";
import { parseCreateOptions } from "../src/create/options";
import { bootstrap } from "../src/application/bootstrap";
import type { Template } from "../src/create/manifest";

const signal = new AbortController().signal;
const template: Template = {
  id: "react",
  manifest: {
    name: "React",
    variables: {
      scope: { message: "Scope", default: "demo", required: true },
      description: { message: "Описание", required: false },
    },
  },
  files: [],
};

test("noninteractive creation uses defaults and explicit identity without environment values", async () => {
  const options = parseCreateOptions([
    "app",
    "--name",
    "custom",
    "--scope",
    "team",
    "--set",
    "description=a=b",
    "--skip-install",
  ]);
  expect(options.skipInstall).toBe(true);
  expect(await resolveVariables(template, options, false, signal)).toEqual({
    name: "custom",
    scope: "team",
    description: "a=b",
  });
  expect(
    await resolveVariables(
      template,
      parseCreateOptions(["app"]),
      false,
      signal,
    ),
  ).toEqual({ name: "app", scope: "demo", description: "" });
});

test("rejects unknown, repeated and reserved variable assignments", async () => {
  for (const assignments of [
    ["--set", "unknown=a"],
    ["--set", "__proto__=a"],
    ["--set", "scope=a"],
    ["--set", "description"],
    ["--set", "description=a", "--set", "description=b"],
    ["--name", "Invalid Name"],
    ["--scope", "../escape"],
  ]) {
    await expect(
      resolveVariables(
        template,
        parseCreateOptions(["app", ...assignments]),
        false,
        signal,
      ),
    ).rejects.toThrow();
  }
});

test("missing variables and ambiguous template selection fail without waiting for stdin", async () => {
  const noDefaults = {
    ...template,
    manifest: { name: "React", variables: {} },
  };
  await expect(
    resolveVariables(noDefaults, parseCreateOptions(["app"]), false, signal),
  ).rejects.toThrow(/--scope/);
  await expect(
    chooseTemplate(
      [template, { ...template, id: "other" }],
      undefined,
      false,
      signal,
    ),
  ).rejects.toThrow(/--template/);
  expect(await chooseTemplate([template], undefined, false, signal)).toBe(
    template,
  );
  await expect(
    chooseTemplate([template], "missing", false, signal),
  ).rejects.toThrow();
  await expect(
    resolveVariables(
      template,
      parseCreateOptions(["app"]),
      false,
      AbortSignal.abort(),
    ),
  ).rejects.toThrow();
});

test("create parser preserves argument order and rejects project options and duplicate flags", () => {
  const { args, globals } = bootstrap([
    "--root",
    "somewhere",
    "create",
    "--repository",
    "https://gitlab.example.com/team/templates",
    "app",
    "--set",
    "description=a=b",
  ]);
  expect(globals.root).toBe("somewhere");
  expect(parseCreateOptions(args)).toMatchObject({
    directory: "app",
    set: ["description=a=b"],
  });
  expect(() => parseCreateOptions(["app", "extra"])).toThrow();
  expect(() => parseCreateOptions([])).toThrow(/каталог/);
  expect(() => parseCreateOptions(["app", "--ref", "a", "--ref", "b"])).toThrow(
    /повторно/,
  );
  for (const args of [
    ["--mode", "dev"],
    ["--config", "x"],
    ["--target", "standalone"],
    ["--project"],
  ]) {
    expect(() => bootstrap(["create", "app", ...args])).toThrow(
      /не используется/,
    );
  }
});
