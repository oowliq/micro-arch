import { expect, test } from "bun:test";
import {
  createPreviewRemoteProxy,
  createRemoteServerProxy,
} from "../src/remote-server-proxy";
import { startProduction } from "../src/production";
import { WebSocketClient } from "../src/websocket-client";
import { tmpdir } from "node:os";

const logger = { info() {}, warn() {}, error() {} };

test("preview rejects ambiguous public mounts before forwarding credentials", () => {
  const remotes = ["first", "second"].map((id) => ({
    name: `@demo/${id}`,
    entry: `https://${id}.test/shared/mf-manifest.json`,
  }));
  const resourceProxies = remotes.map(({ name, entry }, index) => ({
    name,
    upstream: entry,
    prefix: `/__chef/apps/${index}/assets/`,
    server: {
      prefix: `/__chef/apps/${index}/server/`,
      credentials: index === 0,
    },
  }));
  expect(() =>
    createPreviewRemoteProxy(
      { remotes, resourceProxies },
      logger,
      async () => undefined,
      async () => new Response(),
    ),
  ).toThrow("/shared");
});

test("public remote paths support URL characters and select the most specific mount", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => new Response(new URL(request.url).pathname),
  });
  try {
    for (const path of ["/team+ui", "/@team/ui", "/%D1%82%D0%B5%D1%81%D1%82"]) {
      const handle = createRemoteServerProxy(
        [
          {
            name: "@demo/parent",
            upstream: `${upstream.url.origin}/parent/mf-manifest.json`,
            prefix: "/__chef/apps/parent/assets/",
            server: {
              prefix: "/__chef/apps/parent/server/",
              publicPath: path,
              credentials: true,
            },
          },
          {
            name: "@demo/child",
            upstream: `${upstream.url.origin}${path}/nested/mf-manifest.json`,
            prefix: "/__chef/apps/child/assets/",
            server: {
              prefix: "/__chef/apps/child/server/",
              publicPath: `${path}/nested`,
              credentials: true,
            },
          },
        ],
        logger,
        undefined,
        "public",
      );
      expect(
        await (
          await handle(new Request(`http://local.test${path}/api`))
        )?.text(),
      ).toBe("/parent/api");
      expect(
        await (
          await handle(new Request(`http://local.test${path}/nested/api`))
        )?.text(),
      ).toBe(`${path}/nested/api`);
    }
  } finally {
    upstream.stop(true);
  }
});

test("remote API proxy forwards methods and bodies but credentials need separate consent", async () => {
  const upstream = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      return Response.json(
        {
          method: request.method,
          path: new URL(request.url).pathname,
          query: new URL(request.url).search,
          body: await request.text(),
          cookie: request.headers.get("cookie"),
          authorization: request.headers.get("authorization"),
        },
        { headers: { "set-cookie": "session=upstream" } },
      );
    },
  });
  try {
    for (const credentials of [false, true]) {
      const handle = createRemoteServerProxy(
        [
          {
            name: "@demo/layout",
            prefix: "/__chef/apps/layout/assets/",
            upstream: new URL("/layout/mf-manifest.json", upstream.url).href,
            server: { prefix: "/__chef/apps/layout/server/", credentials },
          },
        ],
        logger,
      );
      const response = await handle(
        new Request("http://localhost/__chef/apps/layout/server/api?q=1", {
          method: "POST",
          body: "payload",
          headers: { cookie: "session=host", authorization: "Bearer host" },
        }),
      );
      expect(response?.status).toBe(200);
      expect(await response?.json()).toEqual({
        method: "POST",
        path: "/layout/api",
        query: "?q=1",
        body: "payload",
        cookie: credentials ? "session=host" : null,
        authorization: credentials ? "Bearer host" : null,
      });
      expect(response?.headers.get("set-cookie")).toBe(
        credentials ? "session=upstream" : null,
      );
      expect(
        await handle(new Request("http://localhost/unrelated")),
      ).toBeUndefined();
      expect(
        (
          await handle(
            new Request(
              "http://localhost/__chef/apps/layout/server/%2f..%2fprivate",
            ),
          )
        )?.status,
      ).toBe(400);
    }
    const disabled = createRemoteServerProxy(
      [
        {
          name: "@demo/layout",
          prefix: "/__chef/remotes/layout/",
          upstream: upstream.url.href,
        },
      ],
      logger,
    );
    expect(
      await disabled(new Request("http://localhost/__chef/remotes/layout/api")),
    ).toBeUndefined();
  } finally {
    upstream.stop(true);
  }
});

test("remote WebSocket proxy preserves upgrade while filtering upstream credentials", async () => {
  const upstream = Bun.serve<{ cookie: string | null }>({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      if (
        server.upgrade(request, {
          data: { cookie: request.headers.get("cookie") },
        })
      ) {
        return;
      }
      return new Response("upgrade required", { status: 400 });
    },
    websocket: {
      open(socket) {
        socket.send(socket.data.cookie ?? "anonymous");
      },
      message(socket, message) {
        socket.send(message);
      },
    },
  });
  try {
    const entry = new URL("/mf-manifest.json", upstream.url).href;
    for (const [command, path, credentials] of [
      ["start", "/__chef/apps/layout/server/events", false],
      ["start", "/__chef/apps/layout/server/events", true],
      ["preview", "/demo-layout/live", undefined],
      ["preview", "/demo-layout/live", false],
      ["preview", "/demo-layout/live", true],
    ] as const) {
      const server = await startProduction(
        { routes() {} },
        {
          base: "/",
          host: "127.0.0.1",
          port: 32534,
          mode: "production",
          origins: [],
          headers: {},
          silent: true,
          files: [],
          remotes: [{ name: "@demo/layout", entry }],
          resourceProxies: [
            {
              name: "@demo/layout",
              prefix: "/__chef/apps/layout/assets/",
              upstream: entry,
              server:
                credentials === undefined
                  ? undefined
                  : { prefix: "/__chef/apps/layout/server/", credentials },
            },
          ],
        },
        tmpdir(),
        { command },
      );
      const socket = new WebSocketClient(`ws://127.0.0.1:32534${path}`, {
        headers: { cookie: "session=host" },
      });
      try {
        const reply = await new Promise<string>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error("WebSocket timeout")),
            3000,
          );
          socket.onmessage = (event) => {
            clearTimeout(timeout);
            resolve(String(event.data));
          };
          socket.onerror = () => {
            clearTimeout(timeout);
            reject(new Error("WebSocket failed"));
          };
        });
        expect(reply).toBe(
          credentials === false ? "anonymous" : "session=host",
        );
      } finally {
        socket.close();
        await server.close();
      }
    }
  } finally {
    upstream.stop(true);
  }
});
