import { expect, test } from "bun:test";
import { fixture, ready, start, stop } from "./support";
import { WebSocketClient } from "../../packages/plugin-elysia/src/websocket-client";

test("dev discovers nested remote routes only when their parent manifest is requested", async () => {
  const requests: string[] = [];
  const upstream = Bun.serve<{ cookie: string | null }>({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, server) {
      const url = new URL(request.url);
      if (request.headers.get("upgrade") === "websocket") {
        if (
          server.upgrade(request, {
            data: { cookie: request.headers.get("cookie") },
          })
        ) {
          return;
        }
        return new Response("upgrade failed", { status: 400 });
      }
      requests.push(url.pathname);
      if (url.pathname.endsWith("mf-manifest.json")) {
        const children = url.pathname.startsWith("/demo-a/")
          ? ["b"]
          : ["c", "a", "host"];
        return Response.json({
          id: "demo_a",
          metaData: { publicPath: "auto" },
          exposes: [],
          shared: [],
          remotes: children.map((name) => ({
            alias: `@demo/${name}`,
            federationContainerName: `demo_${name}`,
            moduleName: "value",
            entry: `/demo-${name}/mf-manifest.json`,
          })),
        });
      }
      return Response.json({
        path: url.pathname,
        query: url.search,
        method: request.method,
        body: await request.text(),
        cookie: request.headers.get("cookie"),
      });
    },
    websocket: {
      message(socket, message) {
        socket.send(`${socket.data.cookie}:${message}`);
      },
    },
  });
  const project = await fixture(
    `export default {app:{scope:'demo',name:'host'},basePath:'/demo-host',dev:{host:'127.0.0.1',port:32543},federation:{devOrigin:${JSON.stringify(upstream.url.origin)},remotes:['@demo/a']},backends:[{from:'/demo-b/override',to:${JSON.stringify(`${upstream.url.origin}/explicit`)}}]};`,
    undefined,
    `export default { setup(app){app.get('/demo-b/own',()=> 'local');}, routes(app){return app.get('/own',()=> 'host');} };`,
  );
  const running = start(project.root, ["dev"], { CHEF_TYPES_DISABLED: "true" });
  const origin = "http://127.0.0.1:32543";
  try {
    await ready(32543, running, "/demo-host/own");
    expect(requests).toEqual([]);
    expect((await fetch(`${origin}/demo-b/api`)).status).toBe(404);
    const manifest = await fetch(
      `${origin}/demo-host/__chef/apps/demo-a/assets/mf-manifest.json`,
    );
    expect(manifest.status).toBe(200);
    const response = await fetch(`${origin}/demo-b/api?q=1`, {
      method: "POST",
      body: "payload",
      headers: { cookie: "session=host" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      path: "/demo-b/api",
      query: "?q=1",
      method: "POST",
      body: "payload",
      cookie: "session=host",
    });
    expect(requests).toEqual(["/demo-a/mf-manifest.json", "/demo-b/api"]);
    expect((await fetch(`${origin}/demo-c/api`)).status).toBe(404);
    expect((await fetch(`${origin}/demo-b/mf-manifest.json`)).status).toBe(200);
    expect((await fetch(`${origin}/demo-c/api`)).status).toBe(200);
    expect(await (await fetch(`${origin}/demo-b/own`)).text()).toBe("local");
    expect(await (await fetch(`${origin}/demo-host/own`)).text()).toBe("host");
    expect(
      (await (await fetch(`${origin}/demo-b/override/api`)).json()).path,
    ).toBe("/explicit/api");
    expect(requests).not.toContain("/demo-c/mf-manifest.json");
    expect(requests).not.toContain("/demo-host/own");
    const socket = new WebSocketClient("ws://127.0.0.1:32543/demo-c/events", {
      headers: { cookie: "session=host" },
    });
    try {
      const reply = await new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("WebSocket timeout")),
          3000,
        );
        socket.onopen = () => socket.send("event");
        socket.onmessage = (event) => {
          clearTimeout(timeout);
          resolve(String(event.data));
        };
        socket.onerror = () => {
          clearTimeout(timeout);
          reject(new Error("WebSocket failed"));
        };
      });
      expect(reply).toBe("session=host:event");
    } finally {
      socket.close();
    }
  } finally {
    await stop(running);
    await project.close();
    upstream.stop(true);
  }
}, 30000);
