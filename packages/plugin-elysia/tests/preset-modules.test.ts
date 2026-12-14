import { expect, test } from "bun:test";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Elysia } from "elysia";
import { findServerModules, loadServerModules } from "../src/server-module";
import { createApplication } from "../src/application";
import { createServerLifecycle } from "../src/lifecycle";
import {
  installBackendTargetResolver,
  installRequestProxy,
} from "../src/proxy";
import type { ServerModule } from "../src/types";

const context = {
  command: "dev" as const,
  mode: "development",
  options: { label: "shared" },
  logger: { info() {}, warn() {}, error() {} },
};

test("root replacement warns only about earlier setups on the current root", async () => {
  const warnings: string[] = [];
  const app = await createApplication(
    [
      { routes: (app) => app.get("/first", () => "first") },
      { setup: () => new Elysia() },
      { setup: (app) => app.get("/previous", () => "old") },
      { setup: () => new Elysia().get("/current", () => "current") },
    ],
    {
      ...context,
      logger: {
        ...context.logger,
        warn(message) {
          warnings.push(message);
        },
      },
    },
  );
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain("№4");
  expect(warnings[0]).toContain("№2, №3");
  for (const path of ["/first", "/current"]) {
    expect(
      (await app.handle(new Request(`http://localhost${path}`))).status,
    ).toBe(200);
  }
});

test.each(["resolver", "proxy"])(
  "root replacement cannot discard a required %s",
  async (registration) => {
    const closed: string[] = [];
    await expect(
      createApplication(
        [
          {
            setup(app) {
              const close = () => {
                closed.push(registration);
              };
              if (registration === "resolver") {
                installBackendTargetResolver(app, (url) => url, close);
              } else {
                installRequestProxy(
                  app,
                  (request, next) => next(request),
                  close,
                );
              }
            },
          },
          { setup: () => new Elysia() },
        ],
        context,
      ),
    ).rejects.toThrow(/№2.*№1.*(backend|прокси)/);
    expect(closed).toEqual([registration]);
  },
);

test.each(["resolver", "proxy"])(
  "isolated routes cannot silently lose a %s registration",
  async (registration) => {
    let releases = 0;
    const close = () => {
      releases++;
    };
    await expect(
      createApplication(
        {
          routes(app) {
            if (registration === "resolver") {
              installBackendTargetResolver(app, (url) => url, close);
              return new Elysia();
            }
            installRequestProxy(app, (request, next) => next(request), close);
            return app;
          },
        },
        context,
      ),
    ).rejects.toThrow(/routes.*setup/);
    expect(releases).toBe(1);
  },
);

test("server shutdown waits for asynchronous proxy cleanup exactly once", async () => {
  let releases = 0;
  const app = await createApplication(
    {
      setup(app) {
        installBackendTargetResolver(
          app,
          (url) => url,
          async () => {
            await Bun.sleep(20);
            releases++;
          },
        );
      },
    },
    context,
  );
  const lifecycle = createServerLifecycle(app, context.logger);
  app.listen({ hostname: "127.0.0.1", port: 0 });
  await Promise.all([lifecycle.close(), lifecycle.close()]);
  expect(releases).toBe(1);
});

test("failed setup releases only owned proxy resources in reverse order, preserving the primary error", async () => {
  const closed: string[] = [];
  const failure = new Error("setup-failed");
  await expect(
    createApplication(
      [
        {
          setup(app) {
            app.onStop(() => {
              closed.push("user");
            });
            installBackendTargetResolver(
              app,
              (url) => url,
              () => {
                closed.push("resolver");
              },
            );
            installRequestProxy(
              app,
              (request, next) => next(request),
              () => {
                closed.push("proxy");
                throw new Error("close-failed");
              },
            );
          },
        },
        {
          setup() {
            throw failure;
          },
        },
      ],
      context,
    ),
  ).rejects.toBe(failure);
  expect(closed).toEqual(["proxy", "resolver"]);
});

test("module references resolve package import exports, relative paths and file URLs before the local module", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef preset modules "));
  try {
    const packageRoot = join(root, "node_modules/@example/preset");
    await mkdir(packageRoot, { recursive: true });
    await writeFile(
      join(packageRoot, "package.json"),
      JSON.stringify({
        name: "@example/preset",
        type: "module",
        exports: {
          "./server": { import: "./server.ts", require: "./missing.cjs" },
        },
      }),
    );
    const urlModule = join(root, "url module.ts");
    const files = [
      join(packageRoot, "server.ts"),
      join(root, "relative.ts"),
      urlModule,
      join(root, "chef.server.ts"),
    ];
    for (const [index, filename] of files.entries()) {
      await writeFile(
        filename,
        `export default {routes(app) {return app.get('/route-${index}', () => '${index}');}};`,
      );
    }
    const references = [
      "@example/preset/server",
      "./relative.ts",
      pathToFileURL(urlModule).href,
    ];
    expect(await findServerModules(root, references)).toEqual(
      await Promise.all(files.map((file) => realpath(file))),
    );
    const app = await createApplication(
      await loadServerModules(root, references),
      context,
    );
    for (let index = 0; index < files.length; index += 1) {
      expect(
        await (
          await app.handle(new Request(`http://localhost/route-${index}`))
        ).text(),
      ).toBe(String(index));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("missing modules, duplicate real files and invalid exports fail explicitly", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef preset failures "));
  try {
    await expect(findServerModules(root, ["./missing.ts"])).rejects.toThrow(
      "server.modules.0",
    );
    const module = join(root, "module.ts");
    await writeFile(module, "export default {}; ");
    await symlink(module, join(root, "alias.ts"), "file");
    await expect(
      findServerModules(root, [module, "./alias.ts"]),
    ).rejects.toThrow("повторно");
    await writeFile(join(root, "chef.server.ts"), "export default {}; ");
    await expect(findServerModules(root, ["./chef.server.ts"])).rejects.toThrow(
      "повторно",
    );
    await writeFile(join(root, "invalid.ts"), "export default { setup: 42 }; ");
    await expect(loadServerModules(root, ["./invalid.ts"])).rejects.toThrow(
      "invalid.ts",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("all setups precede isolated routes and affect builtins under basePath", async () => {
  const calls: string[] = [];
  const modules: ServerModule[] = ["parent", "child", "local"].map((name) => ({
    async setup(server, { options }) {
      calls.push(`setup:${name}:${options.label}`);
      return server.onAfterHandle(({ set }) => {
        set.headers["x-order"] = name;
      });
    },
    routes(app) {
      calls.push(`routes:${name}`);
      return app
        .onBeforeHandle(({ set }) => {
          set.headers[`x-only-${name}`] = "yes";
        })
        .get(`/${name}`, () => name);
    },
  }));
  const app = await createApplication(modules, context, undefined, "/app");
  app.get("/app/asset", () => "asset");
  expect(calls).toEqual([
    "setup:parent:shared",
    "setup:child:shared",
    "setup:local:shared",
    "routes:parent",
    "routes:child",
    "routes:local",
  ]);
  for (const name of ["parent", "child", "local", "asset"]) {
    const response = await app.handle(
      new Request(`http://localhost/app/${name}`),
    );
    expect(await response.text()).toBe(name);
    expect(response.headers.get("x-order")).toBe("local");
    for (const owner of ["parent", "child", "local"]) {
      expect(response.headers.get(`x-only-${owner}`)).toBe(
        owner === name ? "yes" : null,
      );
    }
  }
});

test("invalid modules and intermediate hooks fail before later hooks run", async () => {
  let called = false;
  await expect(
    createApplication(
      [
        {
          setup: () => {
            called = true;
          },
        },
        { setup: 42 } as never,
      ],
      context,
    ),
  ).rejects.toThrow("setup");
  expect(called).toBe(false);
  await expect(
    createApplication(
      [
        { setup: () => new Elysia({ prefix: "/hidden" }) },
        {
          setup: () => {
            called = true;
          },
        },
      ],
      context,
    ),
  ).rejects.toThrow("prefix");
  expect(called).toBe(false);
});
