import { expect, test } from "bun:test";
import { globalFlags } from "@micro-chef/core";
import { bootstrap, reservedGlobalFlags } from "../src/application/bootstrap";
import { globalHelp, projectHelp } from "../src/application/help";

test("global options match Core defaults and appear in both forms of help", () => {
  expect(new Set(reservedGlobalFlags)).toEqual(globalFlags);
  const project = projectHelp([]);
  for (const name of reservedGlobalFlags) {
    expect(globalHelp).toContain(`--${name}`);
    expect(project).toContain(`--${name}`);
  }
  expect(bootstrap(["-v"]).globals.version).toBe(true);
  expect(() => bootstrap(["--version", "-v"])).toThrow(/повторно/);
});

test("globals may precede or follow project-specific options", () => {
  expect(
    bootstrap([
      "--root",
      "app",
      "inspect",
      "--count=3",
      "--mode",
      "staging",
      "--debug",
    ]),
  ).toEqual({
    globals: {
      root: "app",
      mode: "staging",
      target: "standalone",
      debug: true,
    },
    command: "inspect",
    args: ["--count=3"],
  });
});

test("bootstrap keeps help independent of project commands", () => {
  expect(bootstrap(["-h"]).globals.help).toBe(true);
  expect(bootstrap(["--debug", "build"]).command).toBe("build");
  expect(() => bootstrap(["--root"])).toThrow();
  expect(() => bootstrap(["-h", "--help"])).toThrow(/повторно/);
});

test("target is a validated global independent of mode and command options", () => {
  for (const args of [
    [
      "--target",
      "kubernetes",
      "build",
      "--mode",
      "staging",
      "--out-dir",
      "output",
    ],
    ["build", "--out-dir", "output", "--target=kubernetes", "--mode=staging"],
  ]) {
    expect(bootstrap(args)).toEqual({
      globals: { target: "kubernetes", mode: "staging" },
      command: "build",
      args: ["--out-dir", "output"],
    });
  }
  expect(bootstrap(["build"]).globals.target).toBe("standalone");
  expect(() => bootstrap(["build", "--target"])).toThrow(/значение/);
  expect(() =>
    bootstrap(["build", "--target", "standalone", "--target=kubernetes"]),
  ).toThrow(/повторно/);
  for (const target of ["", "local", "Kubernetes"]) {
    expect(() => bootstrap(["build", `--target=${target}`])).toThrow(
      /Допустимые значения/,
    );
  }
});
