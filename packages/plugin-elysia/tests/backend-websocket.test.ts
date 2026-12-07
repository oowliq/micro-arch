import { expect, test } from "bun:test";
import { WebSocketClient } from "../src/websocket-client";
import type { Elysia } from "elysia";
import type { BackendProxy } from "@micro-chef/server";
import { startDevelopment } from "../src/dev";

const logger = { info() {}, warn() {}, error() {} };

async function startProxy(backends: BackendProxy[], errors: string[] = []) {
  let application: Elysia | undefined;
  const server = await startDevelopment(
    {
      host: "127.0.0.1",
      port: 0,
      headers: { "X-Common": { value: "common", inherit: true } },
    },
    {
      command: "dev",
      mode: "development",
      options: {},
      logger: {
        ...logger,
        error(message) {
          errors.push(message);
        },
      },
    },
    {
      middlewares(_request, response) {
        response.end("frontend");
      },
      connectWebSocket() {},
      async afterListen() {},
    },
    "/hmr",
    backends,
    {
      setup(app) {
        application = app;
        return app.ws("/api/local", {
          open(ws) {
            ws.send("local");
          },
        });
      },
    },
  );
  if (!application?.server) {
    await server.close();
    throw new Error("Dev server did not start");
  }
  return { origin: application.server.url.origin, close: server.close };
}

async function connect(url: string) {
  const socket = new WebSocketClient(url, {
    protocols: ["unused", "echo"],
    headers: {
      authorization: "Bearer example",
      cookie: "session=example",
      origin: "https://frontend.example.com",
    },
  });
  socket.binaryType = "arraybuffer";
  const closed = new Promise<CloseEvent>((resolve) => {
    socket.onclose = resolve;
  });
  const messages: MessageEvent[] = [];
  const waiting: Array<(message: MessageEvent) => void> = [];
  socket.onmessage = (message) => {
    const resolve = waiting.shift();
    if (resolve) {
      resolve(message);
    } else {
      messages.push(message);
    }
  };
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve();
    socket.onerror = () => reject(new Error("WebSocket handshake failed"));
  });
  return {
    socket,
    closed,
    message: () =>
      new Promise<MessageEvent>((resolve) => {
        const message = messages.shift();
        if (message) {
          resolve(message);
        } else {
          waiting.push(resolve);
        }
      }),
  };
}

test("backend WebSocket preserves routing, headers, subprotocol, raw frames and close", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      if (
        server.upgrade(request, {
          headers: { "sec-websocket-protocol": "echo" },
          data: { request },
        })
      ) {
        return;
      }
      return new Response("HTTP");
    },
    websocket: {
      data: {} as { request: Request },
      open(ws) {
        const request = ws.data.request;
        const url = new URL(request.url);
        ws.send(
          JSON.stringify({
            path: url.pathname,
            query: url.search,
            authorization: request.headers.get("authorization"),
            cookie: request.headers.get("cookie"),
            origin: request.headers.get("origin"),
            protocols: request.headers.get("sec-websocket-protocol"),
            host: request.headers.get("host"),
          }),
        );
      },
      message(ws, message) {
        if (message === "finish") {
          ws.close(4001, "finished");
        } else {
          ws.send(message);
        }
      },
    },
  });
  const server = await startProxy([
    { from: "/api", to: `${upstream.url.origin}/wrong` },
    { from: "/api/events", to: `${upstream.url.origin}/v1` },
    { from: "/socket", to: upstream.url.origin.replace("http:", "ws:") },
  ]);
  const origin = server.origin.replace("http:", "ws:");
  const clients: Bun.WebSocket[] = [];
  try {
    const client = await connect(`${origin}/api/events/room?q=a%2Fb`);
    clients.push(client.socket);
    expect(client.socket.protocol).toBe("echo");
    expect(JSON.parse((await client.message()).data)).toEqual({
      path: "/v1/room",
      query: "?q=a%2Fb",
      authorization: "Bearer example",
      cookie: "session=example",
      origin: "https://frontend.example.com",
      protocols: "unused, echo",
      host: upstream.url.host,
    });
    for (const text of [' { "value": 1 } ', "001", "null", "false", ""]) {
      client.socket.send(text);
      expect((await client.message()).data).toBe(text);
    }
    const binary = new Uint8Array([0, 255, 128, 1]);
    client.socket.send(binary);
    expect(new Uint8Array((await client.message()).data)).toEqual(binary);
    client.socket.send("finish");
    expect(await client.closed).toMatchObject({
      code: 4001,
      reason: "finished",
    });
    const local = await connect(`${origin}/api/local`);
    clients.push(local.socket);
    expect((await local.message()).data).toBe("local");
    const direct = await connect(`${origin}/socket`);
    clients.push(direct.socket);
    expect(JSON.parse((await direct.message()).data).path).toBe("/");
    expect(await (await fetch(`${server.origin}/apiary`)).text()).toBe(
      "frontend",
    );
  } finally {
    for (const socket of clients) {
      socket.terminate();
    }
    await server.close();
    await upstream.stop(true);
  }
});

test("failed backend WebSocket handshakes return sanitized 502 responses", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("private upstream details", { status: 401 }),
  });
  const errors: string[] = [];
  const server = await startProxy(
    [
      { from: "/api", to: upstream.url.origin },
      { from: "/invalid", to: "invalid-secret-target" },
    ],
    errors,
  );
  const request = (path: string) =>
    fetch(`${server.origin}${path}?token=secret`, {
      headers: {
        connection: "upgrade",
        upgrade: "websocket",
        "sec-websocket-version": "13",
        "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
      },
    });
  try {
    for (const path of ["/api", "/invalid"]) {
      const response = await request(path);
      expect(response.status).toBe(502);
      expect(await response.text()).toBe("Backend недоступен");
    }
    await upstream.stop(true);
    expect((await request("/api")).status).toBe(502);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join()).not.toContain("secret");
    expect(errors.join()).not.toContain(upstream.url.host);
  } finally {
    await server.close();
    await upstream.stop(true);
  }
});

test("client close and server shutdown release upstream WebSockets", async () => {
  const closes: Array<{ code: number; reason: string }> = [];
  let closed = Promise.withResolvers<void>();
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      if (server.upgrade(request)) {
        return;
      }
      return new Response("Bad upgrade", { status: 400 });
    },
    websocket: {
      message() {},
      close(_socket, code, reason) {
        closes.push({ code, reason });
        closed.resolve();
      },
    },
  });
  const server = await startProxy([{ from: "/", to: upstream.url.origin }]);
  const origin = server.origin.replace("http:", "ws:");
  try {
    const client = await connect(`${origin}/events`);
    client.socket.close(4002, "client finished");
    await closed.promise;
    expect(closes[0]).toEqual({ code: 4002, reason: "client finished" });
    closed = Promise.withResolvers<void>();
    const second = await connect(`${origin}/events`);
    await server.close();
    await closed.promise;
    await second.closed;
    expect(closes).toHaveLength(2);
  } finally {
    await server.close();
    await upstream.stop(true);
  }
});

test("an upstream that closes immediately preserves its greeting and close code", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      if (server.upgrade(request)) {
        return;
      }
      return new Response("Bad upgrade", { status: 400 });
    },
    websocket: {
      open(socket) {
        socket.send("goodbye");
        socket.close(1012, "restart");
      },
      message() {},
    },
  });
  const server = await startProxy([{ from: "/api", to: upstream.url.origin }]);
  try {
    const client = await connect(
      `${server.origin.replace("http:", "ws:")}/api`,
    );
    expect((await client.message()).data).toBe("goodbye");
    expect(await client.closed).toMatchObject({
      code: 1012,
      reason: "restart",
    });
  } finally {
    await server.close();
    await upstream.stop(true);
  }
});

test("shutdown cancels pending backend handshakes", async () => {
  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch() {
      requested.resolve();
      await release.promise;
      return new Response("not upgraded");
    },
  });
  const server = await startProxy([{ from: "/api", to: upstream.url.origin }]);
  const client = new WebSocket(`${server.origin.replace("http:", "ws:")}/api`);
  const rejected = new Promise<void>((resolve) => {
    client.onerror = () => resolve();
  });
  try {
    await requested.promise;
    await server.close();
    await rejected;
    expect(client.readyState).toBe(WebSocket.CLOSED);
  } finally {
    release.resolve();
    client.close();
    await server.close();
    await upstream.stop(true);
  }
});
