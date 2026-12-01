import { expect, test } from "bun:test";
import { createRegistry, createSession } from "@micro-chef/core";
import {
  resolveServerProvider,
  serverProviderPoint,
  waitForServer,
  type ServerProvider,
} from "../src/index";

function provider(id: string): ServerProvider {
  return {
    id,

    async build() {},

    async startDev() {
      return { async close() {} };
    },

    async preview() {
      return { async close() {} };
    },
  };
}

test("server selection rejects a missing or ambiguous provider", async () => {
  const registry = createRegistry();

  await expect(resolveServerProvider(registry)).rejects.toThrow(
    /не зарегистрирован/,
  );
  registry
    .api("first")
    .extensions.contribute(serverProviderPoint, (providers) => [
      ...providers,
      provider("first"),
    ]);
  expect((await resolveServerProvider(registry)).id).toBe("first");
  registry
    .api("second")
    .extensions.contribute(serverProviderPoint, (providers) => [
      ...providers,
      provider("second"),
    ]);
  registry.seal();
  await expect(resolveServerProvider(registry)).rejects.toThrow(
    /first, second/,
  );
});

test("server failure releases subscriptions before closing and keeps the original error", async () => {
  const events: string[] = [];
  const failure = new Error("server failed");
  let report: ((error: Error) => void) | undefined;
  const session = createSession({
    root: "/",
    command: "dev",
    mode: "development",
    app: { scope: "test", name: "server" },
    config: {},
    signal: new AbortController().signal,
    registry: createRegistry(),
    logger: { info() {}, warn() {}, error() {} },
  });
  const running = session.execute(async (context) => {
    context.onDispose(() => {
      events.push("close");

      throw new Error("cleanup failed");
    });
    await waitForServer(context, {
      async close() {},

      onError(listener) {
        report = listener;

        return () => {
          report = undefined;
          events.push("unsubscribe");
        };
      },
    });
  });

  expect(report).toBeDefined();
  report?.(failure);
  await expect(running).rejects.toBe(failure);
  await session.dispose().catch(() => {});
  expect(events).toEqual(["unsubscribe", "close"]);
  expect(report).toBeUndefined();
});

test("server waiting respects abort before and after subscription", async () => {
  for (const alreadyAborted of [true, false]) {
    const controller = new AbortController();

    if (alreadyAborted) {
      controller.abort();
    }

    const cleanup: Array<() => void | Promise<void>> = [];
    let subscribed = false;
    const waiting = waitForServer(
      {
        signal: controller.signal,
        onDispose: (callback) => {
          cleanup.push(callback);
        },
      },
      {
        async close() {},

        onError() {
          subscribed = true;

          return () => {
            subscribed = false;
          };
        },
      },
    );

    expect(subscribed).toBe(!alreadyAborted);
    controller.abort();
    await waiting;

    for (const dispose of cleanup.reverse()) {
      await dispose();
    }

    expect(subscribed).toBe(false);
  }
});
