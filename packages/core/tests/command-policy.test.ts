import { expect, test } from "bun:test";
import { createRegistry, type CommandDefinition } from "../src/index";

function command(name: string, aliases: string[] = []): CommandDefinition {
  return {
    name,
    aliases,
    description: name,
    options: {},
    load: async () => ({ run: async () => {} }),
  };
}

test("core allows backend command names without an application policy", () => {
  const registry = createRegistry();
  const api = registry.api("custom-backend");

  for (const name of ["build", "dev", "preview", "constructor"]) {
    api.commands.register(command(name));
    expect(registry.commands.get(name)?.owner).toBe("custom-backend");
  }
});

test("application reservations reject names and aliases atomically before their owner registers", () => {
  const registry = createRegistry(new Map([["publish", "publisher"]]));
  const api = registry.api("unrelated");

  expect(() => api.commands.register(command("publish"))).toThrow(
    /Зарезервированная команда publish/,
  );
  expect(() => api.commands.register(command("inspect", ["publish"]))).toThrow(
    /Зарезервированная команда publish/,
  );
  expect(registry.commands.size).toBe(0);

  registry.api("publisher").commands.register(command("publish", ["release"]));
  expect(registry.commands.get("release")?.definition).toBe(
    registry.commands.get("publish")?.definition,
  );
  expect(() =>
    registry.api("publisher").commands.register(command("publish")),
  ).toThrow(/Конфликт команды/);
});

test("global flags remain reserved with an application command policy", () => {
  const registry = createRegistry(new Map([["publish", "publisher"]]));
  const api = registry.api("publisher");

  for (const name of [
    "root",
    "config",
    "mode",
    "target",
    "help",
    "version",
    "debug",
    "project",
  ]) {
    expect(() =>
      api.commands.register({
        ...command("publish"),
        options: { [name]: { type: "string" } },
      }),
    ).toThrow(/Зарезервированный или недопустимый параметр/);
  }

  expect(registry.commands.size).toBe(0);
});
