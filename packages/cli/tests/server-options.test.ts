import { expect, test } from "bun:test";
import { validateConfig } from "../src/configuration/validation";
import { resolveChefConfig } from "../src/configuration/resolve";
import { tmpdir } from "node:os";

const app = { scope: "test", name: "server-options" };

test("server options preserve JSON data and reject values lost in serialization", () => {
  const options = { nested: { list: [null, 1, true, "value"] } };
  const config = resolveChefConfig(
    { app, server: { options } },
    {},
    {
      root: tmpdir(),
      command: "build",
      mode: "production",
    },
  );
  expect(config.server.options).toEqual(options);
  expect(Object.isFrozen(config.server.options)).toBe(true);

  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  for (const invalid of [
    cycle,
    { value: undefined },
    { value: () => 1 },
    { value: 1n },
    { value: new Date() },
    { value: Infinity },
    { value: -0 },
    JSON.parse('{"__proto__":{"value":1}}'),
    { nested: JSON.parse('{"__proto__":1}') },
    { [Symbol("key")]: 1 },
    { nested: { [Symbol("key")]: 1 } },
  ]) {
    expect(() => validateConfig({ app, server: { options: invalid } })).toThrow(
      /server.options/,
    );
  }
});

test("inline server callbacks report the migration to chef.server.config.ts", () => {
  expect(() => validateConfig({ app, server: { configure() {} } })).toThrow(
    /chef.server.config.ts/,
  );
});
