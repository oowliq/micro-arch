import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import { createApplication } from "../src/application";

const context = {
  command: "dev" as const,
  mode: "development",
  options: {},
  logger: { info() {}, warn() {}, error() {} },
};

test("basePath mounts application routes and hooks without moving the runtime endpoint twice", async () => {
  const app = await createApplication(
    {
      configure(app) {
        return app
          .onBeforeHandle(({ set }) => {
            set.headers["x-app"] = "mounted";
          })
          .get("/backend-env", () => "application")
          .group("/nested", (group) => group.get("/value", () => "nested"));
      },
    },
    context,
    undefined,
    { path: "/app/chef-runtime.json", variables: {} },
    "/app",
  );
  const response = await app.handle(
    new Request("http://localhost/app/backend-env"),
  );
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("application");
  expect(response.headers.get("x-app")).toBe("mounted");
  expect(
    (await app.handle(new Request("http://localhost/backend-env"))).status,
  ).toBe(404);
  expect(
    await (
      await app.handle(new Request("http://localhost/app/nested/value"))
    ).text(),
  ).toBe("nested");
  expect(
    (await app.handle(new Request("http://localhost/app/chef-runtime.json")))
      .status,
  ).toBe(200);
});

test("returned Elysia prefix is nested inside the application mount", async () => {
  const app = await createApplication(
    {
      configure() {
        return new Elysia({ prefix: "/api" }).get("/value", () => "value");
      },
    },
    context,
    undefined,
    { path: "/app/chef-runtime.json", variables: {} },
    "/app",
  );
  expect(
    await (
      await app.handle(new Request("http://localhost/app/api/value"))
    ).text(),
  ).toBe("value");
  expect(
    (await app.handle(new Request("http://localhost/app/chef-runtime.json")))
      .status,
  ).toBe(200);
});

test("application mount preserves server settings and start/stop hooks", async () => {
  const lifecycle: string[] = [];
  const app = await createApplication(
    {
      configure() {
        return new Elysia({
          serve: { maxRequestBodySize: 64 },
          websocket: { idleTimeout: 30 },
        })
          .onStart(() => {
            lifecycle.push("start");
          })
          .onStop(() => {
            lifecycle.push("stop");
          })
          .post("/body", ({ body }) => body);
      },
    },
    context,
    undefined,
    undefined,
    "/app",
  );
  expect(app.config.serve?.maxRequestBodySize).toBe(64);
  expect(app.config.websocket?.idleTimeout).toBe(30);
  app.listen({ hostname: "127.0.0.1", port: 0 });
  try {
    expect(lifecycle).toEqual(["start"]);
    const response = await fetch(
      `http://127.0.0.1:${app.server?.port}/app/body`,
      {
        method: "POST",
        body: "x".repeat(128),
      },
    );
    expect(response.status).toBe(413);
  } finally {
    await app.stop(true);
  }
  expect(lifecycle).toEqual(["start", "stop"]);
});

test("application WebSockets retain their mount and lifecycle", async () => {
  const app = await createApplication(
    {
      configure(app) {
        return app.ws("/events", {
          message(socket, message) {
            socket.send(`echo:${message}`);
          },
        });
      },
    },
    context,
    undefined,
    undefined,
    "/app",
  );
  app.listen({ hostname: "127.0.0.1", port: 0 });
  let socket: WebSocket | undefined;
  try {
    if (!app.server) {
      throw new Error("server missing");
    }
    const connected = new WebSocket(
      `ws://127.0.0.1:${app.server.port}/app/events`,
    );
    socket = connected;
    const reply = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("WebSocket timeout")),
        3000,
      );
      connected.onopen = () => connected.send("hello");
      connected.onerror = () => {
        clearTimeout(timeout);
        reject(new Error("WebSocket error"));
      };
      connected.onmessage = (event) => {
        clearTimeout(timeout);
        resolve(String(event.data));
      };
    });
    expect(reply).toBe("echo:hello");
  } finally {
    socket?.close();
    await app.stop(true);
  }
});
