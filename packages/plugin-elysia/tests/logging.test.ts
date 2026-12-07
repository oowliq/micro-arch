import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import type { Logger, LogFields } from "@micro-chef/core";
import { createApplication } from "../src/application";

type Entry = { level: string; message: string; fields?: LogFields };

for (const aot of [false, true]) {
  for (const replacement of [false, true]) {
    test(`HTTP access log covers early, static, errors and replacement=${replacement}, aot=${aot}`, async () => {
      const entries: Entry[] = [];
      const logger: Logger = {
        info: (message, fields) => {
          entries.push({ level: "info", message, fields });
        },
        warn: (message, fields) => {
          entries.push({ level: "warn", message, fields });
        },
        error: (message, fields) => {
          entries.push({ level: "error", message, fields });
        },
      };
      const app = await createApplication(
        {
          setup(initial) {
            initial.config.aot = aot;
            return (replacement ? new Elysia({ aot }) : initial).onRequest(
              ({ request }) => {
                if (new URL(request.url).pathname.endsWith("/early")) {
                  return new Response("blocked", { status: 401 });
                }
              },
            );
          },
          routes(app) {
            return app
              .get("/static", "hello")
              .get("/redirect", () =>
                Response.redirect("http://localhost/target", 302),
              )
              .get("/error", () => {
                throw new Error("fixture failure");
              })
              .get(
                "/stream",
                () =>
                  new Response(
                    new ReadableStream({
                      start(controller) {
                        controller.enqueue(new TextEncoder().encode("hello"));
                      },
                    }),
                  ),
              )
              .get("/accepted", () => new Response("ok", { status: 202 }));
          },
        },
        { command: "dev", mode: "development", options: {}, logger },
        undefined,
        "/app",
      );
      app.listen({ hostname: "127.0.0.1", port: 0 });
      try {
        for (const [path, status, level] of [
          ["static", 200, "info"],
          ["early", 401, "warn"],
          ["redirect", 302, "info"],
          ["error", 500, "error"],
          ["accepted", 202, "info"],
          ["missing", 404, "warn"],
          ["stream", 200, "info"],
        ] as const) {
          const response = await fetch(
            new URL(`/app/${path}?token=secret`, app.server?.url),
            {
              redirect: "manual",
              headers: {
                authorization: "Bearer hidden",
                "x-request-id": `test-${path}`,
              },
            },
          );
          expect(response.status).toBe(status);
          expect(response.headers.get("x-request-id")).toBe(`test-${path}`);
          await response.body?.cancel();
          await Bun.sleep(10);
          const access = entries.filter(
            (entry) => entry.fields?.["event.action"] === "http_request",
          );
          const entry = access.at(-1);
          expect(entry?.level).toBe(level);
          expect(entry?.fields).toMatchObject({
            "url.path": `/app/${path}`,
            "http.request.method": "GET",
            "http.response.status_code": status,
            "http.request.id": `test-${path}`,
          });
          expect(
            Number(entry?.fields?.["event.duration"]),
          ).toBeGreaterThanOrEqual(0);
          if (path === "error") {
            expect(entry?.fields?.error).toBeInstanceOf(Error);
          }
        }
        expect(
          entries.filter(
            (entry) => entry.fields?.["event.action"] === "http_request",
          ),
        ).toHaveLength(7);
        expect(JSON.stringify(entries)).not.toContain("secret");
        expect(JSON.stringify(entries)).not.toContain("hidden");
      } finally {
        await app.stop(true);
      }
    });
  }
}

test("logging preserves root middleware on Chef fallback routes", async () => {
  const app = await createApplication(
    {
      setup(app) {
        return app
          .onBeforeHandle(() => new Response("blocked", { status: 401 }))
          .get("/private", () => "secret");
      },
    },
    {
      command: "dev",
      mode: "development",
      options: {},
      logger: { info() {}, warn() {}, error() {} },
    },
  );
  app.all("*", () => "fallback secret");
  expect(
    (await app.handle(new Request("http://localhost/private"))).status,
  ).toBe(401);
  expect((await app.handle(new Request("http://localhost/other"))).status).toBe(
    401,
  );
});

test("validation errors never log input values in JSON messages or stacks", async () => {
  const { t } = await import("elysia");
  const { createChefLogger } = await import("@micro-chef/core");
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const output: string[] = [];
    const logger = createChefLogger({
      stdout: (line) => output.push(line),
      stderr: (line) => output.push(line),
    });
    const app = await createApplication(
      {
        setup(app) {
          return app.post("/login", () => "ok", {
            body: t.Object({ password: t.String(), age: t.Number() }),
          });
        },
      },
      { command: "dev", mode: "development", options: {}, logger },
    );
    const response = await app.handle(
      new Request("http://localhost/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "PRIVATE_SENTINEL", age: "wrong" }),
      }),
    );
    expect(response.status).toBe(422);
    expect(output.join("")).not.toContain("PRIVATE_SENTINEL");
    expect(JSON.parse(output[0] ?? "")["error.type"]).toBe("ValidationError");
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
});
