import { expect, test } from "bun:test";
import { globalHelp } from "../src/application/help";
import { bootstrap } from "../src/application/bootstrap";
import { parseCommandOptions } from "../src/application/options";
import { validateConfig } from "../src/config";

test("help and command-line errors are in Russian", () => {
  expect(globalHelp).toContain("Использование:");
  expect(globalHelp).toContain("Показать справку по команде");
  expect(globalHelp).not.toContain("display help");
  expect(() => bootstrap(["--root"])).toThrow(/Не задано значение/);
  expect(() => parseCommandOptions(["--unknown"], {})).toThrow(
    /Неизвестный параметр/,
  );
});

test("schema errors use a local Russian error map", () => {
  expect(() =>
    validateConfig({
      app: { scope: "test", name: "catalog" },
      server: { port: "secret" },
    }),
  ).toThrow(/Ожидалось|ожидалось/);
});
