import { expect, test } from "bun:test";
import { bootstrap } from "../src/application/bootstrap";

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
    globals: { root: "app", mode: "staging", debug: true },
    command: "inspect",
    args: ["--count=3"],
  });
});

test("bootstrap keeps help independent of project commands", () => {
  expect(bootstrap(["-h"]).globals.help).toBe(true);
  expect(bootstrap(["--debug", "build"]).command).toBe("build");
  expect(() => bootstrap(["--root"])).toThrow();
  expect(() => bootstrap(["-h", "--help"])).toThrow(/Duplicate/);
});
