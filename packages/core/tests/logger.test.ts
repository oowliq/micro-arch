import { expect, test } from "bun:test";
import { createArchLogger } from "../src/logger";

test("logger separates streams, preserves multiline diagnostics and filters debug", () => {
  const output: string[] = [];
  const errors: string[] = [];
  const logger = createArchLogger({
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
  const logger = createArchLogger({
    stdout: (line) => output.push(line),
    stderr: () => {},
    color: false,
    debug: true,
  });

  logger.raw("0.1.0");
  logger.child("@admin/host").child("Rsbuild").debug("Проверка настроек");
  expect(output[0]).toBe("0.1.0\n");
  expect(output[1]).toBe(
    "DEBUG micro-arch / @admin/host / Rsbuild › Проверка настроек\n",
  );
});
