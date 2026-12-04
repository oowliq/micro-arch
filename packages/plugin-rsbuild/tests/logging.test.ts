import { expect, test } from "bun:test";
import { createChefLogger } from "@micro-chef/core";
import {
  configureInfrastructureLogging,
  createRsbuildLogger,
  localizeRsbuildMessage,
} from "../src/logging";
import type { Rspack } from "@rsbuild/core";

test("localization preserves summary colors while translating known statuses", () => {
  expect(localizeRsbuildMessage("\u001b[36mАдрес\u001b[39m")).toBe(
    "\u001b[36mАдрес\u001b[39m",
  );
  expect(localizeRsbuildMessage("\u001b[36mbuild started...\u001b[39m")).toBe(
    "Сборка началась…",
  );
});

test("Rsbuild and Rspack use the same reporter without global console replacement", () => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const logger = createChefLogger({
    color: false,
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
  });
  const originalLog = console.log;
  const native = createRsbuildLogger(logger);

  native.info("build started...");
  native.ready("built in 0.12s");
  native.warn("Диагностика плагина");
  native.debug("Не выводить");
  expect(stdout.join("")).toContain("Сборка началась");
  expect(stdout.join("")).toContain("Сборка завершена за 0.12 с");
  expect(stdout.join("")).not.toContain("Не выводить");
  expect(stderr.join("")).toContain("WARN");
  const config: Rspack.Configuration = {};

  configureInfrastructureLogging([config], logger);
  config.infrastructureLogging?.console?.error("Ошибка инфраструктуры");
  expect(stderr.join("")).toContain("Rspack");
  const before = stdout.length;

  native.level = "warn";
  native.info("Не выводить после смены уровня");
  expect(stdout).toHaveLength(before);
  expect(console.log).toBe(originalLog);
});

test("native diagnostics retain source text and carets", () => {
  const errors: string[] = [];
  const logger = createChefLogger({
    color: false,

    stdout() {},

    stderr: (text) => errors.push(text),
  });
  const native = createRsbuildLogger(logger);

  native.error(
    'Ошибка синтаксиса\n  const text = "10s "; const broken: = 1;\n                                      ^',
  );
  expect(errors[0]).toContain('const text = "10s "; const broken: = 1;');
  expect(errors[0]).not.toContain("10 с");
});
