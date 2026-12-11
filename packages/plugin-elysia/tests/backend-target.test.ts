import { expect, test } from "bun:test";
import { createApplication } from "../src/application";
import { createBackendHandler } from "../src/backends";
import {
  installBackendTargetResolver,
  getBackendTargetResolver,
} from "../src/backend-target";

const logger = { info() {}, warn() {}, error() {} };

test("backend resolver runs once before streaming the body and never retries an API 404", async () => {
  let requests = 0;
  let choices = 0;
  const received = Promise.withResolvers<string>();
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      requests++;
      expect(request.headers.get("authorization")).toBe("Bearer example");
      expect(request.headers.get("cookie")).toBe("session=one");
      const reader = request.body?.getReader();
      if (!reader) {
        return new Response(null, { status: 400 });
      }
      received.resolve(new TextDecoder().decode((await reader.read()).value));
      await reader.read();
      return new Response("not found", {
        status: 404,
        headers: { "set-cookie": "session=two; Path=/; HttpOnly" },
      });
    },
  });
  const app = await createApplication(
    {
      setup(app) {
        installBackendTargetResolver(app, (target) => {
          choices++;
          expect(target).toBe("http://demo-api:8080/v1/create?q=1");
          return `${upstream.url.origin}/v1/create?q=1`;
        });
      },
    },
    { command: "start", mode: "production", logger, options: {} },
  );
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  const handle = createBackendHandler(
    [{ from: "/api", to: "http://demo-api:8080/v1" }],
    logger,
    undefined,
    true,
    undefined,
    getBackendTargetResolver(app),
  );
  try {
    const pending = handle(
      new Request("http://localhost/api/create?q=1", {
        method: "POST",
        headers: { authorization: "Bearer example", cookie: "session=one" },
        body: new ReadableStream({
          start(controller) {
            stream = controller;
            controller.enqueue(new TextEncoder().encode("first"));
          },
        }),
      }),
    );
    expect(
      await Promise.race([
        received.promise,
        Bun.sleep(2000).then(() => "buffered"),
      ]),
    ).toBe("first");
    stream?.close();
    const response = await pending;
    expect(response?.status).toBe(404);
    expect(response?.headers.getSetCookie()).toEqual([
      "session=two; Path=/; HttpOnly",
    ]);
    expect(choices).toBe(1);
    expect(requests).toBe(1);
  } finally {
    await upstream.stop(true);
  }
});

test("disconnect stops waiting for a shared resolver without cancelling other requests", async () => {
  const choice = Promise.withResolvers<string>();
  const controller = new AbortController();
  let requests = 0;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      requests++;
      return new Response("ok");
    },
  });
  const handle = createBackendHandler(
    [{ from: "/api", to: "http://demo-api" }],
    logger,
    undefined,
    true,
    undefined,
    () => choice.promise,
  );
  try {
    const first = handle(
      new Request("http://localhost/api", { signal: controller.signal }),
    );
    const second = handle(new Request("http://localhost/api"));
    controller.abort();
    expect((await first)?.status).toBe(499);
    choice.resolve(upstream.url.href);
    expect(await (await second)?.text()).toBe("ok");
    expect(requests).toBe(1);
  } finally {
    await upstream.stop(true);
  }
});

test("resolver failure does not send an API request to default", async () => {
  let requests = 0;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      requests++;
      return new Response("wrong");
    },
  });
  try {
    const handle = createBackendHandler(
      [{ from: "/api", to: upstream.url.origin }],
      logger,
      undefined,
      true,
      undefined,
      () => Promise.reject(new Error("DNS SERVFAIL")),
    );
    expect((await handle(new Request("http://localhost/api")))?.status).toBe(
      502,
    );
    expect(requests).toBe(0);
  } finally {
    await upstream.stop(true);
  }
});

test("WebSocket uses the resolved upstream once and keeps credentials", async () => {
  const { createBackendWebSocketProxy } =
    await import("../src/backend-websocket");
  const { createServerLifecycle } = await import("../src/lifecycle");
  const { WebSocketClient } = await import("../src/websocket-client");
  let handshakes = 0;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      handshakes++;
      expect(request.headers.get("cookie")).toBe("session=one");
      expect(request.headers.get("authorization")).toBe("Bearer example");
      if (server.upgrade(request)) {
        return;
      }
      return new Response(null, { status: 400 });
    },
    websocket: {
      message(socket, message) {
        socket.send(message);
      },
    },
  });
  const app = await createApplication(
    {},
    { command: "start", mode: "production", logger, options: {} },
  );
  const websocket = createBackendWebSocketProxy(logger);
  let resolutions = 0;
  const handle = createBackendHandler(
    [{ from: "/api", to: "http://demo-api" }],
    logger,
    websocket.upgrade,
    true,
    undefined,
    () => {
      resolutions++;
      return upstream.url.href;
    },
  );
  app.all(
    "*",
    async ({ request, server }) => (await handle(request, server)) ?? undefined,
  );
  const lifecycle = createServerLifecycle(app, logger);
  app.listen({
    hostname: "127.0.0.1",
    port: 0,
    websocket: lifecycle.websocket,
  });
  lifecycle.markStarted();
  const client = new WebSocketClient(
    `${app.server?.url.origin.replace("http:", "ws:")}/api`,
    { headers: { cookie: "session=one", authorization: "Bearer example" } },
  );
  try {
    const message = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("WebSocket timeout")),
        2000,
      );
      client.onopen = () => client.send("feature");
      client.onmessage = (event) => {
        clearTimeout(timeout);
        resolve(String(event.data));
      };
      client.onerror = () => {
        clearTimeout(timeout);
        reject(new Error("WebSocket failed"));
      };
    });
    expect(message).toBe("feature");
    expect(resolutions).toBe(1);
    expect(handshakes).toBe(1);
  } finally {
    client.close();
    websocket.close();
    await lifecycle.close(true);
    await upstream.stop(true);
  }
});

test("backend transport shares its resolution deadline with WebSocket handshake", async () => {
  let resolutionSignal: AbortSignal | undefined;
  const handle = createBackendHandler(
    [{ from: "/api", to: "http://demo-api" }],
    logger,
    async (_request, _target, _server, _headers, signal) => {
      expect(signal).toBe(resolutionSignal);
      return new Response(null, { status: 400 });
    },
    true,
    undefined,
    (target, signal) => {
      resolutionSignal = signal;
      return target;
    },
  );
  const response = await handle(
    new Request("http://localhost/api", { headers: { upgrade: "websocket" } }),
    {
      upgrade() {
        return false;
      },
      timeout() {},
    },
  );
  expect(response?.status).toBe(400);
});

test("WebSocket handshake observes the caller deadline without replacing the native Request", async () => {
  const { createBackendWebSocketProxy } =
    await import("../src/backend-websocket");
  const received = Promise.withResolvers<void>();
  const release = Promise.withResolvers<Response>();
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      received.resolve();
      return release.promise;
    },
  });
  const proxy = createBackendWebSocketProxy(logger);
  const controller = new AbortController();
  let upgrades = 0;
  try {
    const pending = proxy.upgrade(
      new Request("http://localhost/api"),
      upstream.url.href,
      {
        upgrade() {
          upgrades++;
          return false;
        },
        timeout() {},
      },
      undefined,
      controller.signal,
    );
    await received.promise;
    controller.abort();
    const response = await Promise.race([
      pending,
      Bun.sleep(300).then(() => undefined),
    ]);
    expect(response?.status).toBe(504);
    expect(upgrades).toBe(0);
  } finally {
    proxy.close();
    release.resolve(new Response(null, { status: 503 }));
    await upstream.stop(true);
  }
});
