import { request as httpRequest } from "node:http";
import { afterEach, expect, test } from "bun:test";
import { createChefLogger } from "../../core/src/index";
import { createApplication } from "../../plugin-elysia/src/application";
import {
  getBackendTargetResolver,
  type BackendTargetResolver,
} from "../../plugin-elysia/src/backend-target";
import { createServerLifecycle } from "../../plugin-elysia/src/lifecycle";
import featureProxy from "../src/index";
import { WebSocketClient } from "../../plugin-elysia/src/websocket-client";

const logger = createChefLogger({ stdout() {}, stderr() {} });
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) {
    await close();
  }
});

async function application(prefix = "/feature-42", idleTimeout?: number) {
  const previous = process.env.CHEF_DEPLOYMENT_PREFIX;
  process.env.CHEF_DEPLOYMENT_PREFIX = prefix;
  try {
    const app = await createApplication(
      [
        featureProxy,
        {
          routes(server) {
            return server
              .get("/demo-shell/local", () => "local")
              .get("/:app/mf-manifest.json", ({ params }) =>
                Response.json({
                  shared: [],
                  metaData: {
                    buildInfo: { buildVersion: "1" },
                    globalName: params.app,
                    publicPath: "auto",
                    remoteEntry: {
                      name: "remoteEntry.js",
                      path: "",
                      type: "global",
                    },
                  },
                }),
              )
              .head(
                "/:app/mf-manifest.json",
                ({ params }) =>
                  new Response(null, {
                    status: 204,
                    headers: { "x-app": params.app },
                  }),
              );
          },
        },
      ],
      {
        command: "start",
        mode: "production",
        logger,
        options: {},
      },
    );
    const lifecycle = createServerLifecycle(app, logger);
    app.listen({
      hostname: "127.0.0.1",
      port: 0,
      idleTimeout,
      websocket: lifecycle.websocket,
    });
    lifecycle.markStarted();
    cleanups.push(() => lifecycle.close(true));
    return {
      origin: app.server?.url.origin ?? "",
      close: () => lifecycle.close(true),
    };
  } finally {
    if (previous === undefined) {
      delete process.env.CHEF_DEPLOYMENT_PREFIX;
    } else {
      process.env.CHEF_DEPLOYMENT_PREFIX = previous;
    }
  }
}

test("server module is inactive without a deployment prefix and settings", async () => {
  const { origin } = await application("");
  expect(await (await fetch(`${origin}/demo-shell/local`)).text()).toBe(
    "local",
  );
});

test("a later setup failure closes the feature resolver installed through the package entry point", async () => {
  const previous = process.env.CHEF_DEPLOYMENT_PREFIX;
  process.env.CHEF_DEPLOYMENT_PREFIX = "/feature-42";
  let resolver: BackendTargetResolver | undefined;
  const failure = new Error("failed setup");
  try {
    await expect(
      createApplication(
        [
          featureProxy,
          {
            setup(app) {
              resolver = getBackendTargetResolver(app);
              throw failure;
            },
          },
        ],
        {
          command: "start",
          mode: "production",
          target: "kubernetes",
          options: {},
          logger,
        },
      ),
    ).rejects.toBe(failure);
    if (!resolver) {
      throw new Error("Missing feature resolver");
    }
    await expect(
      resolver("http://localhost", new AbortController().signal),
    ).rejects.toThrow("остановлен");
  } finally {
    if (previous === undefined) {
      delete process.env.CHEF_DEPLOYMENT_PREFIX;
    } else {
      process.env.CHEF_DEPLOYMENT_PREFIX = previous;
    }
  }
});

for (const mode of ["legacy", "gateway"]) {
  test(`real server proxies HTTP and WebSocket while preserving local routes (${mode})`, async () => {
    const upstream = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request, server) {
        const path = new URL(request.url).pathname;
        if (
          request.headers.get("authorization") !== "Bearer example" ||
          request.headers.get("cookie") !== "session=one"
        ) {
          return new Response("unauthorized", { status: 401 });
        }
        if (path === "/feature-42/demo-chat/mf-manifest.json") {
          return new Response(null, { status: 404 });
        }
        if (path === "/demo-chat/mf-manifest.json") {
          return Response.json({
            shared: [],
            metaData: {
              buildInfo: { buildVersion: "1" },
              globalName: "demo_chat",
              publicPath: "auto",
              remoteEntry: { name: "remoteEntry.js", path: "", type: "global" },
            },
          });
        }
        if (path === "/demo-chat/events" && server.upgrade(request)) {
          return;
        }
        return new Response(path);
      },
      websocket: {
        message(socket, message) {
          socket.send(message);
        },
      },
    });
    cleanups.push(() => upstream.stop(true));
    const { origin, close } = await application();
    const mount =
      mode === "gateway"
        ? "/demo-shell/__chef/feature-proxy/L2RlbW8tY2hhdA"
        : "/feature-42/demo-chat";
    const headers = {
      "x-forwarded-host": upstream.url.host,
      "x-forwarded-proto": "http",
      authorization: "Bearer example",
      cookie: "session=one",
    };
    expect(
      (
        await fetch(`${origin}${mount}/mf-manifest.json`, {
          headers,
        })
      ).status,
    ).toBe(200);
    expect(await (await fetch(`${origin}/demo-shell/local`)).text()).toBe(
      "local",
    );
    const resources =
      mode === "gateway" ? `${mount}/__chef_source/default` : mount;
    expect(
      await (await fetch(`${origin}${resources}/chunk.js`, { headers })).text(),
    ).toBe("/demo-chat/chunk.js");
    const socket = new WebSocketClient(
      `${origin.replace("http:", "ws:")}${resources}/events`,
      { headers },
    );
    cleanups.push(() => socket.close());
    const echoed = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("WebSocket timeout")),
        3000,
      );
      socket.onopen = () => socket.send("nested-message");
      socket.onmessage = (event) => {
        clearTimeout(timeout);
        resolve(String(event.data));
      };
      socket.onerror = () => {
        clearTimeout(timeout);
        reject(new Error("WebSocket failed"));
      };
    });
    expect(echoed).toBe("nested-message");
    const closed = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("WebSocket shutdown timeout")),
        3000,
      );
      socket.onclose = () => {
        clearTimeout(timeout);
        resolve();
      };
    });
    await close();
    await closed;
  });
}

test("manifest probe deadline is independent of the Bun connection idle timeout", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch() {
      await Bun.sleep(2500);
      return Response.json({
        shared: [],
        metaData: {
          buildInfo: { buildVersion: "1" },
          globalName: "demo_slow",
          publicPath: "auto",
          remoteEntry: { name: "remoteEntry.js", path: "", type: "global" },
        },
      });
    },
  });
  cleanups.push(() => upstream.stop(true));
  const { origin } = await application("/feature-42", 1);
  const status = await new Promise<number | undefined>((resolve, reject) => {
    const request = httpRequest(
      `${origin}/feature-42/demo-slow/mf-manifest.json`,
      {
        headers: {
          "x-forwarded-host": upstream.url.host,
          "x-forwarded-proto": "http",
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.on("error", reject);
    request.end();
  });
  expect(status).toBe(200);
});

test("native manifest routes preserve Bun params and the original HEAD method", async () => {
  const { origin } = await application();
  const response = await fetch(`${origin}/sample/mf-manifest.json`, {
    headers: { "if-none-match": "old" },
  });
  expect(response.status).toBe(200);
  expect((await response.json()).metaData.globalName).toBe("sample");
  const head = await fetch(`${origin}/head-only/mf-manifest.json`, {
    method: "HEAD",
  });
  expect(head.status).toBe(204);
  expect(head.headers.get("x-app")).toBe("head-only");
});

test("backend resolver is installed only for a Kubernetes target with deployment prefix", async () => {
  const { installBackendTargetResolver } =
    await import("@micro-chef/plugin-elysia/proxy");
  const previous = process.env.CHEF_DEPLOYMENT_PREFIX;
  try {
    for (const [prefix, target, active] of [
      ["/feature-42", "kubernetes", true],
      ["/feature-42", "standalone", false],
      ["/feature-42", undefined, false],
      ["/", "kubernetes", false],
      ["", "kubernetes", false],
    ] as const) {
      process.env.CHEF_DEPLOYMENT_PREFIX = prefix;
      const app = await createApplication(featureProxy, {
        command: "start",
        mode: "production",
        logger,
        options: {},
        target,
      });
      const install = () =>
        installBackendTargetResolver(app, (target) => target);
      if (active) {
        expect(install).toThrow("уже зарегистрирован");
      } else {
        expect(install).not.toThrow();
      }
      await createServerLifecycle(app, logger).close();
    }
  } finally {
    if (previous === undefined) {
      delete process.env.CHEF_DEPLOYMENT_PREFIX;
    } else {
      process.env.CHEF_DEPLOYMENT_PREFIX = previous;
    }
  }
});
