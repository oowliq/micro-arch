import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createRegistry,
  createSession,
  createChefLogger,
} from "@micro-chef/core";
import { serverProviderPoint, type ServerProvider } from "@micro-chef/server";
import { run as build } from "../src/commands/build";
import { run as dev } from "../src/commands/dev";
import { run as preview } from "../src/commands/preview";
import type { BuildConfig } from "../src/config";

// Real Rsbuild compiles the fixture; the custom provider owns server operations.
test("Rsbuild delegates build, dev and preview to a replacement provider", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-provider-"));
  const calls: string[] = [];

  try {
    await mkdir(join(root, "src"));
    await writeFile(
      join(root, "src/index.ts"),
      'document.body.textContent = "provider fixture";',
    );
    const outputDirectory = join(root, "dist");
    const config: BuildConfig = {
      security: { csp: true },
      basePath: "/app",
      app: {
        scope: "test",
        name: "provider",
        entry: join(root, "src/index.ts"),
      },
      server: { host: "127.0.0.1", port: 4321 },
      dev: { host: "127.0.0.1", port: 4322 },
      output: { dir: outputDirectory, assetPrefix: "auto" },
      backends: [{ from: "/api", to: "http://backend.invalid" }],
      rsbuild: {
        configure(config) {
          config.logLevel = "silent";
          config.server = {
            ...config.server,
            cors: { origin: ["https://apps.test"] },
            headers: { ...config.server?.headers, "X-Values": ["one", "two"] },
          };
          config.output ??= {};
          config.output.distPath = { js: "server" };
        },
      },
    };

    for (const command of ["build", "dev", "preview"] as const) {
      const controller = new AbortController();
      const registry = createRegistry();
      const provider: ServerProvider = {
        id: "custom:server",
        reservedOutputPaths: ["custom-server"],

        async resolveBuildInputs(root) {
          calls.push("resolve inputs");
          return [join(root, "custom-server.ts")];
        },

        async build(input) {
          calls.push("build");
          expect(input.inputFiles).toEqual([join(root, "custom-server.ts")]);
          expect(input.publicAssets).toContain("index.html");
          expect(
            await Bun.file(join(input.outputDirectory, "index.html")).exists(),
          ).toBe(true);
          const html = await Bun.file(
            join(input.outputDirectory, "index.html"),
          ).text();
          expect(html).toContain("/server/");
          expect(input.settings.csp?.name).toBe("Content-Security-Policy");
          expect(input.settings.csp?.value).toBe(
            input.settings.headers["Content-Security-Policy"],
          );
          expect(input.settings.csp?.value).not.toContain("unsafe-inline");
          expect(input.configFile).toBe(join(root, "custom.config.ts"));
          expect(input.settings).toMatchObject({
            application: "@test/provider",
            backends: config.backends,
            base: "/app",
            origins: ["https://apps.test"],
            headers: { "X-Values": "one, two" },
            host: "127.0.0.1",
            port: 4321,
            mode: "production",
            logLevel: "silent",
            silent: true,
          });
        },

        async startDev(input) {
          calls.push("dev");
          expect(input.server).toEqual({ host: "127.0.0.1", port: 4322 });
          expect(input.context.command).toBe("dev");
          expect(input.websocketPath).toBe("/app/rsbuild-hmr");
          expect(input.csp?.value).toContain(
            "style-src 'self' 'unsafe-inline'",
          );
          expect(input.csp?.value).toContain(
            "ws://127.0.0.1:4322/app/rsbuild-hmr",
          );
          expect(input.backends).toEqual([
            { from: "/api", to: "http://backend.invalid" },
          ]);
          expect(typeof input.bridge.middlewares).toBe("function");
          controller.abort();

          return {
            async close() {
              calls.push("close dev");
            },
          };
        },

        async preview(input) {
          calls.push("preview");
          expect(input.outputDirectory).toBe(outputDirectory);
          expect(input.overrides).toMatchObject({
            command: "preview",
            host: "127.0.0.1",
            port: 4321,
          });
          controller.abort();

          return {
            async close() {
              calls.push("close preview");
            },
          };
        },
      };

      registry
        .api("custom:server")
        .extensions.contribute(serverProviderPoint, (providers) => [
          ...providers,
          provider,
        ]);
      registry.seal();
      const session = createSession({
        root,
        configFile: join(root, "custom.config.ts"),
        command,
        mode: command === "dev" ? "development" : "production",
        app: config.app,
        config,
        registry,
        signal: controller.signal,
        logger: createChefLogger({ stdout() {}, stderr() {} }),
      });
      const run = { build, dev, preview }[command];

      await session.execute((context) =>
        run({
          ...context,
          extensions: registry,
          overrides: {
            host: "127.0.0.1",
            port: command === "dev" ? 4322 : 4321,
          },
        }),
      );
    }

    expect(calls).toEqual([
      "resolve inputs",
      "build",
      "dev",
      "close dev",
      "preview",
      "close preview",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
