import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import type {
  DevelopmentBridge,
  CspHeader,
  ServerHandle,
} from "@micro-chef/server";
import type { ServerConfig } from "../src/types";
import { startDevelopment } from "../src/dev";
import { startProduction } from "../src/production";

const logger = { info() {}, warn() {}, error() {} };
const paths = [
  "/health",
  "/health/liveness",
  "/health/startup",
  "/health/readiness",
];

async function startServer(
  mode: "dev" | "production",
  configure: ServerConfig["configure"],
  base = "",
  afterListen: DevelopmentBridge["afterListen"] = async () => {},
  csp?: CspHeader,
) {
  const reservation = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(),
  });
  const port = Number(reservation.url.port);
  await reservation.stop(true);
  const address = { host: "127.0.0.1", port };
  const origin = `http://127.0.0.1:${port}`;
  let server: ServerHandle;
  if (mode === "dev") {
    server = await startDevelopment(
      address,
      { command: "dev", mode: "development", options: {}, logger },
      {
        middlewares(_request, response) {
          response.end("frontend");
        },
        connectWebSocket() {},
        afterListen,
      },
      "/hmr",
      [],
      { configure },
      csp,
      base,
    );
  } else {
    server = await startProduction(
      { configure },
      {
        ...address,
        base,
        mode: "production",
        origins: [],
        headers: {},
        silent: true,
        files: [],
        csp,
      },
      tmpdir(),
    );
  }
  return { ...server, origin };
}

for (const mode of ["dev", "production"] as const) {
  for (const base of ["", "/app"]) {
    test(`${mode} health bypasses auth and user routes at base ${base || "/"}`, async () => {
      let userRequests = 0;
      const server = await startServer(
        mode,
        (app) =>
          app
            .onRequest(() => {
              userRequests += 1;
              return new Response("unauthorized", { status: 401 });
            })
            .get("/health", () => "user health")
            .all("*", () => "user fallback"),
        base,
        undefined,
        { name: "Content-Security-Policy", value: "default-src 'none'" },
      );
      try {
        for (const path of paths) {
          const response = await fetch(`${server.origin}${path}?probe=1`);
          expect(response.status).toBe(200);
          expect(response.headers.get("cache-control")).toBe("no-store");
          expect(response.headers.get("content-security-policy")).toBe(
            "default-src 'none'",
          );
          expect(await response.json()).toEqual({ status: "ok" });
          const head = await fetch(`${server.origin}${path}`, {
            method: "HEAD",
          });
          expect(head.status).toBe(200);
          expect(head.headers.get("cache-control")).toBe("no-store");
          expect(await head.text()).toBe("");
          const post = await fetch(`${server.origin}${path}`, {
            method: "POST",
            body: "invalid JSON",
          });
          expect(post.status).toBe(405);
          expect(post.headers.get("allow")).toBe("GET, HEAD");
          expect(post.headers.get("cache-control")).toBe("no-store");
          await post.body?.cancel();
        }
        expect(userRequests).toBe(0);
        const user = await fetch(`${server.origin}${base}/private`);
        expect(user.status).toBe(401);
        await user.body?.cancel();
      } finally {
        await server.close();
      }
    });
  }

  test(`${mode} health overrides conflicting native routes`, async () => {
    const server = await startServer(mode, (app) => {
      app.config.serve = {
        routes: {
          "/health": { GET: () => new Response("native") },
          "/health/": { GET: () => new Response("native slash") },
        },
      };
      return app.get("/health/readiness/", () => "user readiness");
    });
    try {
      for (const path of paths) {
        const response = await fetch(`${server.origin}${path}`);
        expect(await response.json()).toEqual({ status: "ok" });
      }
    } finally {
      await server.close();
    }
  });

  test(`${mode} close drains an active HTTP response and repeated close waits`, async () => {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const server = await startServer(mode, (app) =>
      app.get("/slow", async () => {
        entered.resolve();
        await release.promise;
        return "finished";
      }),
    );
    const response = fetch(`${server.origin}/slow`).then((reply) =>
      reply.text(),
    );
    // Observe rejection even if a failed assertion prevents awaiting the response.
    void response.catch(() => {});
    try {
      await entered.promise;
      let closed = false;
      const closing = server.close().then(() => {
        closed = true;
      });
      let repeatedClosed = false;
      const repeated = server.close().then(() => {
        repeatedClosed = true;
      });
      await Bun.sleep(50);
      expect(closed).toBe(false);
      expect(repeatedClosed).toBe(false);
      release.resolve();
      expect(await response).toBe("finished");
      await Promise.all([closing, repeated]);
    } finally {
      release.resolve();
      await server.close();
    }
  });
}

test("dev startup and readiness wait for afterListen", async () => {
  let origin = "";
  const server = await startServer(
    "dev",
    (app) => {
      app.onStart((running) => {
        if (!running.server) {
          throw new Error("Dev server did not start");
        }
        origin = running.server.url.origin;
      });
    },
    "",
    async () => {
      for (const path of paths) {
        const response = await fetch(`${origin}${path}`);
        expect(response.status).toBe(path === "/health/liveness" ? 200 : 503);
        expect(response.headers.get("cache-control")).toBe("no-store");
        await response.body?.cancel();
      }
    },
  );
  try {
    expect((await fetch(`${origin}/health`)).status).toBe(200);
  } finally {
    await server.close();
  }
});

for (const mode of ["dev", "production"] as const) {
  test(`${mode} close terminates an endless stream at the drain deadline`, async () => {
    const cancelled = Promise.withResolvers<void>();
    const server = await startServer(mode, (app) =>
      app.get(
        "/events",
        () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("data: hello\n\n"));
              },
              cancel() {
                cancelled.resolve();
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
      ),
    );
    const response = await fetch(`${server.origin}/events`);
    const reader = response.body?.getReader();
    if (!reader) {
      await server.close();
      throw new Error("SSE response has no body");
    }
    await reader.read();
    const ended = reader.read().catch(() => undefined);
    const began = performance.now();
    try {
      await Promise.all([server.close(), server.close()]);
      expect(performance.now() - began).toBeGreaterThanOrEqual(4900);
      expect(performance.now() - began).toBeLessThan(6500);
      await cancelled.promise;
      await ended;
    } finally {
      await server.close();
    }
  }, 8000);

  test(`${mode} close shuts down user WebSockets without waiting for the deadline`, async () => {
    const server = await startServer(mode, (app) =>
      app.ws("/events", {
        open(socket) {
          socket.send("ready");
        },
        message(socket, message) {
          socket.send(message);
        },
      }),
    );
    const socket = new WebSocket(
      `${server.origin.replace("http:", "ws:")}/events`,
    );
    try {
      await new Promise<void>((resolve, reject) => {
        socket.onmessage = () => resolve();
        socket.onerror = () => reject(new Error("WebSocket failed"));
      });
      const closed = new Promise<number>((resolve) => {
        socket.onclose = (event) => resolve(event.code);
      });
      const began = performance.now();
      await server.close();
      expect(await closed).toBe(1001);
      expect(performance.now() - began).toBeLessThan(2000);
    } finally {
      socket.close();
      await server.close();
    }
  });
}
