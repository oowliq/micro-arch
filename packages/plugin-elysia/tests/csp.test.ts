import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import type { CspHeader } from "@micro-chef/server";
import { createApplication } from "../src/application";

const context = {
  command: "dev" as const,
  mode: "development",
  options: {},
  logger: { info() {}, warn() {}, error() {} },
};
const policy: CspHeader = {
  name: "Content-Security-Policy",
  value: "default-src 'none'; script-src 'self'",
};

for (const replacement of [false, true]) {
  test(`CSP covers all Elysia HTTP paths (replacement=${replacement})`, async () => {
    const app = await createApplication(
      {
        configure(initial) {
          const configured = replacement ? new Elysia() : initial;
          return configured
            .onRequest(({ request }) => {
              if (new URL(request.url).pathname === "/early") {
                return new Response("early", { status: 401 });
              }
            })
            .get("/static", "static")
            .get("/static-response", new Response("static response"))
            .get("/json", () => ({ ok: true }))
            .get("/redirect", () =>
              Response.redirect("http://localhost/target", 302),
            )
            .get("/error", () => {
              throw new Error("fixture error");
            })
            .get("/empty", () => new Response(null, { status: 204 }))
            .get(
              "/unchanged",
              () =>
                new Response(null, { status: 304, headers: { etag: '"v1"' } }),
            )
            .use(async () => new Elysia().get("/async", () => "async"));
        },
      },
      context,
      policy,
    );
    app.listen({ hostname: "127.0.0.1", port: 0 });
    try {
      for (const [path, status] of [
        ["static", 200],
        ["static-response", 200],
        ["json", 200],
        ["redirect", 302],
        ["error", 500],
        ["early", 401],
        ["empty", 204],
        ["unchanged", 304],
        ["async", 200],
        ["missing", 404],
      ] as const) {
        const response = await fetch(new URL(path, app.server?.url), {
          redirect: "manual",
        });
        expect(response.status, path).toBe(status);
        expect(response.headers.get(policy.name), path).toBe(policy.value);
        if (path === "redirect") {
          expect(response.headers.get("location")).toBe(
            "http://localhost/target",
          );
        }
        if (path === "unchanged") {
          expect(response.headers.get("etag")).toBe('"v1"');
        }
        if (path === "json") {
          expect(await response.json()).toEqual({ ok: true });
        }
      }
    } finally {
      await app.stop(true);
    }
  });
}

test("CSP preserves cookies, stream bytes and status without consuming the body", async () => {
  let finish: (() => void) | undefined;
  const app = await createApplication(
    {
      configure(app) {
        return app.get("/stream", () => {
          const headers = new Headers({
            "Content-Type": "application/octet-stream",
            ETag: '"stream"',
            "Cache-Control": "no-store",
          });
          headers.append("Set-Cookie", "first=1; Path=/");
          headers.append("Set-Cookie", "second=2; Path=/");
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new Uint8Array([0, 1, 255]));
                finish = () => {
                  controller.enqueue(new Uint8Array([2, 3]));
                  controller.close();
                };
              },
            }),
            { status: 202, statusText: "Accepted stream", headers },
          );
        });
      },
    },
    context,
    policy,
  );
  const response = await app.handle(new Request("http://localhost/stream"));
  expect(response.status).toBe(202);
  expect(response.statusText).toBe("Accepted stream");
  expect(response.headers.get(policy.name)).toBe(policy.value);
  expect(response.headers.getSetCookie()).toEqual([
    "first=1; Path=/",
    "second=2; Path=/",
  ]);
  expect(response.headers.get("etag")).toBe('"stream"');
  expect(response.headers.get("cache-control")).toBe("no-store");
  const reader = response.body?.getReader();
  expect((await reader?.read())?.value).toEqual(new Uint8Array([0, 1, 255]));
  finish?.();
  expect((await reader?.read())?.value).toEqual(new Uint8Array([2, 3]));
  expect((await reader?.read())?.done).toBe(true);
});

for (const reportOnly of [false, true]) {
  test(`CSP composes existing policies without weakening them (reportOnly=${reportOnly})`, async () => {
    const configuredPolicy: CspHeader = {
      ...policy,
      name: reportOnly ? "Content-Security-Policy-Report-Only" : policy.name,
    };
    const app = await createApplication(
      {
        configure(app) {
          return app
            .get(
              "/existing",
              () =>
                new Response("existing", {
                  headers: {
                    "Content-Security-Policy": "img-src 'none'",
                    "Content-Security-Policy-Report-Only": "connect-src 'none'",
                  },
                }),
            )
            .get(
              "/same",
              () =>
                new Response("same", {
                  headers: { [configuredPolicy.name]: configuredPolicy.value },
                }),
            );
        },
      },
      context,
      configuredPolicy,
    );
    const response = await app.handle(new Request("http://localhost/existing"));
    expect(response.headers.get(configuredPolicy.name)).toBe(
      `${reportOnly ? "connect-src 'none'" : "img-src 'none'"}, ${policy.value}`,
    );
    expect(
      response.headers.get(
        reportOnly
          ? "Content-Security-Policy"
          : "Content-Security-Policy-Report-Only",
      ),
    ).toBe(reportOnly ? "img-src 'none'" : "connect-src 'none'");
    const same = await app.handle(new Request("http://localhost/same"));
    expect(same.headers.get(configuredPolicy.name)).toBe(policy.value);
  });
}

test("disabled CSP preserves custom response policies", async () => {
  const app = await createApplication(
    {
      configure(app) {
        return app
          .get("/plain", () => "plain")
          .get(
            "/custom",
            () =>
              new Response("custom", {
                headers: { "Content-Security-Policy": "img-src 'none'" },
              }),
          );
      },
    },
    context,
  );
  expect(
    (await app.handle(new Request("http://localhost/plain"))).headers.has(
      policy.name,
    ),
  ).toBe(false);
  expect(
    (await app.handle(new Request("http://localhost/custom"))).headers.get(
      policy.name,
    ),
  ).toBe("img-src 'none'");
});

for (const source of ["configuration", "environment"] as const) {
  test(`CSP rejects disabled Elysia AOT before serving (${source})`, async () => {
    const previousAot = process.env.ELYSIA_AOT;
    try {
      if (source === "environment") {
        process.env.ELYSIA_AOT = "false";
      }
      await expect(
        createApplication(
          source === "configuration"
            ? { configure: () => new Elysia({ aot: false }) }
            : undefined,
          context,
          policy,
        ),
      ).rejects.toThrow("security.csp требует AOT-компиляции Elysia");
    } finally {
      if (previousAot === undefined) {
        delete process.env.ELYSIA_AOT;
      } else {
        process.env.ELYSIA_AOT = previousAot;
      }
    }
  });
}

test("disabled CSP supports Elysia without AOT", async () => {
  const app = await createApplication(
    {
      configure: () =>
        new Elysia({ aot: false }).get("/custom", () => "custom"),
    },
    context,
  );
  const response = await app.handle(new Request("http://localhost/custom"));
  expect(await response.text()).toBe("custom");
  expect(response.headers.has(policy.name)).toBe(false);
});

test("CSP rejects native Bun routes outside the Elysia response pipeline", async () => {
  await expect(
    createApplication(
      {
        configure: () =>
          new Elysia({
            serve: { routes: { "/native": new Response("native") } },
          }),
      },
      context,
      policy,
    ),
  ).rejects.toThrow("security.csp не поддерживает serve.routes");
});

test("CSP preserves Bun-inferred response content types", async () => {
  const app = await createApplication(
    {
      configure(app) {
        return app
          .get("/literal", "literal")
          .get("/response", () => new Response("response"));
      },
    },
    context,
    policy,
  );
  app.listen({ hostname: "127.0.0.1", port: 0 });
  try {
    for (const path of ["literal", "response"]) {
      const response = await fetch(new URL(path, app.server?.url));
      expect(response.headers.get("content-type")).toBe(
        "text/plain;charset=utf-8",
      );
      expect(await response.text()).toBe(path);
      expect(response.headers.get(policy.name)).toBe(policy.value);
    }
  } finally {
    await app.stop(true);
  }
});

test("CSP rejects native Bun error handlers outside the Elysia response pipeline", async () => {
  await expect(
    createApplication(
      {
        configure: () =>
          new Elysia({
            serve: {
              error: () => new Response("native error", { status: 500 }),
            },
          }),
      },
      context,
      policy,
    ),
  ).rejects.toThrow("security.csp не поддерживает serve.error");
});
