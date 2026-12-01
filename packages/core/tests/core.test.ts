import { test, expect } from "bun:test";
import {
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
test("registry detects alias conflicts, reserves builtins, and seals", () => {
  const r = createRegistry();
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
