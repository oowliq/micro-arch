import { test, expect } from "bun:test";
import { parseCommandOptions } from "../src/application/options";

const defs = {
  port: { type: "number" },
  verbose: { type: "boolean", default: false },
  name: { type: "string", required: true },
} as const;

test("parses typed values and boolean negation", () => {
  expect(
    parseCommandOptions(["--port=4000", "--name", "foo", "--verbose"], defs),
  ).toEqual({
    port: 4000,
    name: "foo",
    verbose: true,
  });
  expect(parseCommandOptions(["--name=x", "--no-verbose"], defs).verbose).toBe(
    false,
  );
});
test("rejects unknown missing invalid duplicated and positional options", () => {
  for (const args of [
    [],
    ["--name"],
    ["--name=x", "--port=no"],
    ["--name=x", "--port=Infinity"],
    ["--name=x", "--verbose=maybe"],
    ["--name=x", "--unknown"],
    ["--name=x", "positional"],
    ["--name=x", "--name=y"],
  ]) {
    expect(() => parseCommandOptions(args, defs)).toThrow();
  }
});

test("duplicate detection counts flags without treating their values as options", () => {
  expect(
    parseCommandOptions(["--name", "--verbose", "--verbose"], defs),
  ).toMatchObject({
    name: "--verbose",
    verbose: true,
  });
  expect(() =>
    parseCommandOptions(["--name=x", "--no-verbose", "--verbose"], defs),
  ).toThrow(/повторно --verbose/);
});

test("preserves kebab-case keys and absent boolean options", () => {
  const definitions = {
    "out-dir": { type: "string" },
    verbose: { type: "boolean" },
  } as const;
  const outputOptions = parseCommandOptions(["--out-dir=build"], definitions);

  expect(outputOptions["out-dir"]).toBe("build");
  expect(Object.hasOwn(outputOptions, "verbose")).toBe(false);
  expect(parseCommandOptions(["--verbose=false"], definitions).verbose).toBe(
    false,
  );
  expect(() =>
    parseCommandOptions(["--verbose", "--no-verbose"], definitions),
  ).toThrow(/повторно/);
});

test("literal no-prefixed options keep their own identity", () => {
  const booleans = { "no-cache": { type: "boolean" } } as const;

  expect(parseCommandOptions(["--no-cache"], booleans)["no-cache"]).toBe(true);
  expect(parseCommandOptions(["--no-no-cache"], booleans)["no-cache"]).toBe(
    false,
  );
  const strings = {
    cache: { type: "string" },
    "no-cache": { type: "string" },
  } as const;

  expect(
    parseCommandOptions(["--cache", "yes", "--no-cache", "no"], strings),
  ).toEqual({
    cache: "yes",
    "no-cache": "no",
  });
});

test("required booleans cannot be satisfied by implicit parser defaults", () => {
  const definitions = { confirm: { type: "boolean", required: true } } as const;

  expect(() => parseCommandOptions([], definitions)).toThrow();
  expect(parseCommandOptions(["--no-confirm"], definitions).confirm).toBe(
    false,
  );
});
