import { test, expect } from "bun:test";
import {
  ChefError,
  resolvePlugins,
  createRegistry,
  createSession,
  definePlugin,
  extensionPoint,
} from "../src/index";

const plugin = (id: string, extra: object = {}) =>
  definePlugin({ id, apiVersion: 1, setup() {}, ...extra });

test("sorts required plugins and preserves unrelated order", () => {
  expect(
    resolvePlugins([
      plugin("b", { requires: ["a"] }),
      plugin("a"),
      plugin("c"),
    ]).map((p) => p.id),
  ).toEqual(["a", "b", "c"]);
  expect(resolvePlugins([plugin("a", { after: ["missing"] })]).length).toBe(1);
});
test("graph prioritizes the earliest eligible plugin across mixed relationships", () => {
  expect(
    resolvePlugins([
      plugin("first", { requires: ["last"], after: ["last", "missing"] }),
      plugin("second"),
      plugin("third", { before: ["second", "missing"] }),
      plugin("last"),
    ]).map(({ id }) => id),
  ).toEqual(["third", "second", "last", "first"]);
  expect(() => resolvePlugins([plugin("self", { before: ["self"] })])).toThrow(
    "Циклическая зависимость плагинов: self",
  );
  expect(() =>
    resolvePlugins([
      plugin("a", { after: ["b"] }),
      plugin("b", { after: ["a"] }),
      plugin("dependent", { requires: ["a"] }),
      plugin("independent"),
    ]),
  ).toThrow("Циклическая зависимость плагинов: a → b → dependent");
});
test("rejects graph errors before setup", () => {
  for (const ps of [
    [plugin("a"), plugin("a")],
    [plugin("a", { requires: ["missing"] })],
    [plugin("a", { after: ["b"] }), plugin("b", { after: ["a"] })],
    [plugin("a", { apiVersion: 2 })],
  ]) {
    expect(() => resolvePlugins(ps)).toThrow();
  }
});
test("registry detects alias conflicts, reserves configured names, and seals", () => {
  const r = createRegistry(new Map([["build", "backend"]]));
  const a = r.api("a");

  a.commands.register({
    name: "check",
    aliases: ["c"],
    description: "check",
    options: {},
    load: async () => ({ run: async () => {} }),
  });
  expect(() =>
    r.api("b").commands.register({
      name: "c",
      description: "bad",
      options: {},
      load: async () => ({ run: async () => {} }),
    }),
  ).toThrow(/a.*b|b.*a/);
  expect(() =>
    a.commands.register({
      name: "build",
      description: "bad",
      options: {},
      load: async () => ({ run: async () => {} }),
    }),
  ).toThrow();
  expect(() =>
    a.commands.register({
      name: "x",
      description: "bad",
      options: { mode: { type: "string" } },
      load: async () => ({ run: async () => {} }),
    }),
  ).toThrow();
  r.seal();
  expect(() => a.hooks.register("beforeCommand", async () => {})).toThrow();
});
test("additional global flags extend the default reservations for one registry", () => {
  const flags = new Set(["trace"]);
  const registry = createRegistry(undefined, flags);
  flags.clear();
  const command = (option: string) => ({
    name: "inspect",
    description: "inspect",
    options: { [option]: { type: "boolean" as const } },
    load: async () => ({ run: async () => {} }),
  });

  for (const name of ["trace", "mode"]) {
    expect(() =>
      registry.api("custom").commands.register(command(name)),
    ).toThrow(`Зарезервированный или недопустимый параметр ${name}`);
  }
  const other = createRegistry();
  other.api("custom").commands.register(command("trace"));
  expect(other.commands.has("inspect")).toBe(true);
});

test("extensions use stable id and run in registration order", async () => {
  const r = createRegistry();

  r.api("a").extensions.contribute(
    extensionPoint<number>("sum"),
    async (x) => x + 1,
  );
  r.api("b").extensions.contribute(
    extensionPoint<number>("sum"),
    async (x) => x * 3,
  );
  r.seal();
  expect(await r.apply(extensionPoint<number>("sum"), 2, {})).toBe(9);
});
const logger = { info() {}, error() {}, warn() {} };

test("session runs hooks and disposes resources in reverse order exactly once", async () => {
  const order: string[] = [];
  const r = createRegistry();

  r.api("a").hooks.register("beforeCommand", async () => {
    order.push("before");
  });
  r.api("a").hooks.register("afterCommand", async () => {
    order.push("after");
  });
  const s = createSession({
    root: ".",
    command: "x",
    mode: "production",
    app: { scope: "test", name: "x" },
    config: {},
    signal: new AbortController().signal,
    logger,
    registry: r,
  });

  await s.execute(async (ctx) => {
    ctx.onDispose(() => {
      order.push("first");
    });
    ctx.onDispose(() => {
      order.push("second");
    });
    order.push("run");
  });
  await s.dispose();
  expect(order).toEqual(["before", "run", "after", "second", "first"]);
  expect(() => s.context.onDispose(() => {})).toThrow();
});
test("session preserves primary failure and runs every disposer and error hook", async () => {
  const r = createRegistry();
  const order: string[] = [];
  const error = new Error("primary");

  r.api("a").hooks.register("onCommandError", async () => {
    order.push("error");

    throw new Error("hook");
  });
  const s = createSession({
    root: ".",
    command: "x",
    mode: "production",
    app: { scope: "test", name: "x" },
    config: {},
    signal: new AbortController().signal,
    logger,
    registry: r,
  });

  try {
    await s.execute(async (ctx) => {
      ctx.onDispose(() => {
        order.push("last");
      });
      ctx.onDispose(() => {
        throw new Error("cleanup");
      });

      throw error;
    });

    throw new Error("did not fail");
  } catch (e) {
    expect(e).toBe(error);
  }

  expect(order).toEqual(["error", "last"]);
});
test("already aborted session never calls handler", async () => {
  const c = new AbortController();

  c.abort();
  let called = false;
  const s = createSession({
    root: ".",
    command: "x",
    mode: "production",
    app: { scope: "test", name: "x" },
    config: {},
    signal: c.signal,
    logger,
    registry: createRegistry(),
  });

  await expect(
    s.execute(async () => {
      called = true;
    }),
  ).rejects.toThrow();
  expect(called).toBe(false);
});

test("session preserves falsy rejections when cleanup also fails", async () => {
  for (const reason of [undefined, null, false, 0, ""]) {
    const session = createSession({
      root: ".",
      command: "check",
      mode: "production",
      app: { scope: "test", name: "app" },
      config: {},
      signal: new AbortController().signal,
      logger,
      registry: createRegistry(),
    });
    const completion = session.execute(async (context) => {
      context.onDispose(() => {
        throw new Error("cleanup");
      });

      throw reason;
    });

    await expect(completion).rejects.toBe(reason);
  }
});

test("session reports cleanup failure after an otherwise successful command", async () => {
  const cleanupError = new Error("cleanup");
  const session = createSession({
    root: ".",
    command: "check",
    mode: "production",
    app: { scope: "test", name: "app" },
    config: {},
    signal: new AbortController().signal,
    logger,
    registry: createRegistry(),
  });
  const completion = session.execute(async (context) => {
    context.onDispose(() => {
      throw cleanupError;
    });
  });

  await expect(completion).rejects.toBeInstanceOf(AggregateError);
  await expect(completion).rejects.toHaveProperty("errors", [cleanupError]);
});

test("plugin extension execution waits for setup completion and sees later contributors", async () => {
  const registry = createRegistry();
  const api = registry.api("consumer");
  const point = extensionPoint<number>("complete-graph");

  await expect(api.extensions.apply(point, 1, {})).rejects.toThrow(/setup/);
  registry.api("later").extensions.contribute(point, (value) => value + 4);
  registry.seal();
  expect(await api.extensions.apply(point, 1, {})).toBe(5);
  expect(api.extensions).not.toHaveProperty("commands");
  expect(api.extensions).not.toHaveProperty("hooks");
});
test("extension errors retain actionable Chef diagnostics without exposing arbitrary errors", async () => {
  for (const known of [true, false]) {
    const registry = createRegistry();
    const point = extensionPoint<number>("test:diagnostic");
    registry.api("test:plugin").extensions.contribute(point, () => {
      const cause = new Error("private-sentinel");
      throw known
        ? new ChefError("Укажите federation.devOrigin", 2, { cause })
        : cause;
    });
    registry.seal();
    const application = registry.apply(point, 0, undefined);
    await expect(application).rejects.toMatchObject({
      message: known
        ? "Ошибка расширения test:diagnostic (плагин test:plugin): Укажите federation.devOrigin"
        : "Ошибка расширения test:diagnostic (плагин test:plugin)",
      exitCode: known ? 2 : 1,
    });
    await expect(application).rejects.not.toHaveProperty("cause");
  }
});
