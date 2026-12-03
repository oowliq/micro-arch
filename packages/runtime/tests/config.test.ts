import { expect, test } from "bun:test";
import { getRuntimeConfig } from "../src/index";

test("runtime config requires its own Chef compilation without a network fallback", () => {
  expect(() => getRuntimeConfig()).toThrow("runtime-конфигурация");
});
