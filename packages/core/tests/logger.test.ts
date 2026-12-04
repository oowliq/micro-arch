import { expect, test } from "bun:test";
import { createChefLogger } from "../src/logger";

test("colored logs preserve text styles but discard terminal commands", () => {
  const output: string[] = [];
  const logger = createChefLogger({
    color: true,
    stdout: (line) => output.push(line),
  });
  logger.info("\u001b[36mАдрес\u001b[39m\u001b[2J\u001b]0;title\u0007");
  expect(output[0]).toContain("\u001b[36mАдрес\u001b[39m");
  expect(output[0]).not.toContain("\u001b[2J");
  expect(output[0]).not.toContain("title");
  logger.info("\u001b]0;unfinished\u001b[36mАдрес\u001b[39m\u0007");
  expect(output[1]).not.toContain("\u001b]");
  expect(output[1]).not.toContain("\u0007");
});

test("logger separates streams, preserves multiline diagnostics and filters debug", () => {
  const output: string[] = [];
  const errors: string[] = [];
  const logger = createChefLogger({
    stdout: (line) => output.push(line),
    stderr: (line) => errors.push(line),
    color: false,
  });

  logger.child("@admin/host").child("Rsbuild").info("Сборка началась");
  logger.debug("Скрытая диагностика");
  logger.child("каталог").warn("Первая строка\nВторая строка");
  logger.error("\u001b[31mОшибка компиляции\u001b[0m");
  expect(output).toHaveLength(1);
  expect(output[0]).toBe("INFO @admin/host › Сборка началась\n");
  expect(errors[0]).toContain("каталог");
  expect(errors[0]).toContain("\n    Вторая строка");
  expect(errors.join("")).not.toContain("\u001b");
  expect(errors[1]).toBe("ERROR › Ошибка компиляции\n");
});

test("raw help stays unprefixed and debug is explicit", () => {
  const output: string[] = [];
  const logger = createChefLogger({
    stdout: (line) => output.push(line),
    stderr: () => {},
    color: false,
    debug: true,
  });

  logger.raw("0.1.0");
  logger.child("@admin/host").child("Rsbuild").debug("Проверка настроек");
  expect(output[0]).toBe("0.1.0\n");
  expect(output[1]).toBe(
    "DEBUG micro-chef / @admin/host / Rsbuild › Проверка настроек\n",
  );
});

test("production logs are ECS JSON lines with structured errors and no ANSI", () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const output: string[] = [];
    const errors: string[] = [];
    const logger = createChefLogger({
      stdout: (line) => output.push(line),
      stderr: (line) => errors.push(line),
      color: true,
      scope: "@demo/app",
    });
    logger.info("\u001b[32mГотов\u001b[0m\nВторая строка", {
      "event.action": "start",
    });
    const error = new Error("fixture failure");
    logger
      .child("HTTP")
      .error("Ошибка запроса", { error, "http.response.status_code": 500 });
    logger.debug("hidden");
    expect(output).toHaveLength(1);
    expect(output[0]?.trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(output[0] ?? "")).toMatchObject({
      "ecs.version": "8.11.0",
      "log.level": "info",
      "service.name": "@demo/app",
      message: "Готов\nВторая строка",
      "event.action": "start",
    });
    const failure = JSON.parse(errors[0] ?? "");
    expect(failure).toMatchObject({
      "log.level": "error",
      "error.type": "Error",
      "error.message": "fixture failure",
      "http.response.status_code": 500,
    });
    expect(failure["error.stack_trace"]).toContain("fixture failure");
    expect(Number.isNaN(Date.parse(failure["@timestamp"]))).toBe(false);
    expect(errors.join("")).not.toContain("\u001b");
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
});

test("error causes keep their stack without serializing custom error properties", () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const output: string[] = [];
    const logger = createChefLogger({ stderr: (line) => output.push(line) });
    const cause = Object.assign(new Error("underlying failure"), {
      token: "secret-property",
    });
    logger.error("Ошибка запуска", {
      error: new Error("startup failed", { cause }),
    });
    const entry = JSON.parse(output[0] ?? "");
    expect(entry["error.stack_trace"]).toContain("underlying failure");
    expect(entry["error.stack_trace"]).toContain("startup failed");
    expect(output.join("")).not.toContain("secret-property");
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
});
