import { createChefLogger } from "../packages/core/dist/index";
import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  rm,
  readdir,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const repo = process.cwd();
const temp = await mkdtemp(join(tmpdir(), "chef package "));

async function command(args: string[], cwd: string) {
  const p = Bun.spawn(args, { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);

  if (code) {
    throw new Error(
      `${args.join(" ")} завершилась с кодом ${code}\n${out}\n${err}`,
    );
  }

  return out;
}

try {
  const packed = join(temp, "packed");
  const consumer = join(temp, "consumer");

  await mkdir(packed);
  await mkdir(consumer);
  const dependencies: Record<string, string> = {};

  for (const name of [
    "app-params",
    "core",
    "runtime",
    "server",
    "plugin-elysia",
    "plugin-rsbuild",
    "plugin-module-federation",
    "plugin-openapi",
    "plugin-env-types",
    "plugin-kubernetes-entry-point",
    "plugin-robots-txt",
    "plugin-tailwind",
    "plugin-storybook",
    "plugin-tanstack-router",
    "server-feature-proxy",
    "server-entry-point",
    "transformer-override-url",
    "cli",
  ]) {
    const dir = resolve("packages", name);
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));

    await command(["pnpm", "pack", "--pack-destination", packed], dir);
    const filename = (await readdir(packed)).find(
      (n) =>
        n ===
        `${pkg.name.replace("@", "").replace("/", "-")}-${pkg.version}.tgz`,
    );

    assert(filename, `Не найден архив ${pkg.name}`);
    dependencies[pkg.name] =
      `file:${join(packed, filename).replaceAll("\\", "/")}`;
  }

  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({
      name: "package-smoke",
      private: true,
      type: "module",
      dependencies: {
        ...dependencies,
        react: "19.3.1",
        "react-dom": "19.3.1",
        "@tanstack/react-router": "1.171.0",
      },
      devDependencies: { typescript: "7.0.2" },
    }),
  );
  await writeFile(
    join(consumer, "pnpm-workspace.yaml"),
    Bun.YAML.stringify({
      autoInstallPeers: false,
      strictPeerDependencies: true,
      overrides: dependencies,
    }),
  );
  await command(["pnpm", "install", "--ignore-scripts"], consumer);
  const installedBin = join(
    consumer,
    "node_modules/.bin",
    process.platform === "win32" ? "chef.cmd" : "chef",
  );
  const help = await command([installedBin, "--help"], consumer);

  assert(help.includes("preview"));
  assert(help.includes("Micro Chef"));
  assert(help.includes("chef ["));
  const createHelp = await command(
    [installedBin, "create", "--help"],
    consumer,
  );
  assert(createHelp.includes("--repository"));
  assert(createHelp.includes("--skip-install"));

  if (process.platform === "win32") {
    const powershellHelp = await command(
      [
        "powershell.exe",
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        join(consumer, "node_modules/.bin/chef.ps1"),
        "--help",
      ],
      consumer,
    );

    assert(
      powershellHelp.includes("preview"),
      "PowerShell-launcher должен запускать Chef",
    );
  }

  await mkdir(join(consumer, "src/routes"), { recursive: true });
  await writeFile(
    join(consumer, "src/routes/__root.ts"),
    'import { createRootRoute } from "@tanstack/react-router"; export const Route = createRootRoute();',
  );
  await writeFile(
    join(consumer, "src/routes/index.ts"),
    'import { createFileRoute } from "@tanstack/react-router"; export const Route = createFileRoute("/")({ component: () => "packaged-router-page" });',
  );
  await writeFile(
    join(consumer, "tailwind.config.cjs"),
    "module.exports = { content: ['./src/**/*.tsx'], theme: { extend: { spacing: { chef: '37px' } } } };",
  );
  await writeFile(
    join(consumer, "src/tailwind.css"),
    "@tailwind utilities; .tailwind-check { @apply p-chef; }",
  );
  await writeFile(
    join(consumer, "src/app.module.scss"),
    "$gap: 17px; .content { padding: $gap; }",
  );
  await writeFile(
    join(consumer, "src/index.tsx"),
    'import { createRouter } from "@tanstack/react-router"; import { routeTree } from "./routeTree.gen"; document.documentElement.dataset.router = createRouter({ routeTree }).routeTree.id; import "./tailwind.css"; import styles from "./app.module.scss"; import { appUrl, deploymentPath, getRuntimeConfig } from "@micro-chef/runtime"; document.documentElement.dataset.runtime = getRuntimeConfig().apiUrl; import { createRoot } from "react-dom/client"; document.documentElement.dataset.server = appUrl("/api/health"); document.documentElement.dataset.api = deploymentPath("/api"); createRoot(document.getElementById("root")!).render(<p className={styles.content}>{import.meta.env.PUBLIC_TEST + import.meta.env.PUBLIC_REMOTE_TEST}</p>);',
  );
  await writeFile(join(consumer, ".env"), "PUBLIC_TEST=base\n");
  await writeFile(
    join(consumer, "src/env.d.ts"),
    "interface ImportMetaEnv { readonly MANUAL: boolean }\n",
  );
  await writeFile(
    join(consumer, ".env.smoke"),
    "PUBLIC_TEST=packed-mode-value\n",
  );
  await writeFile(
    join(consumer, "chef.config.ts"),
    `import {defineConfig,definePreset,createDefaultPreset} from '@micro-chef/cli';
import { createEnvTypesPlugin } from '@micro-chef/plugin-env-types';
import { createKubernetesEntryPointPlugin } from '@micro-chef/plugin-kubernetes-entry-point';
import { createRobotsTxtPlugin } from '@micro-chef/plugin-robots-txt';
import { createTailwindPlugin } from '@micro-chef/plugin-tailwind';
import { createStorybookPlugin } from '@micro-chef/plugin-storybook';
import { createTanStackRouterPlugin } from '@micro-chef/plugin-tanstack-router';
const company = definePreset({extends:createDefaultPreset({federation:false}),configTransformers:[async config => ({
    ...config,backends:[{from:'/api',to:'http://127.0.0.1:8080'}]
  })]});
export default defineConfig({
  app: {scope:'test',name:'packaged',entry:'./src/index.tsx'},
  preset:company,
  plugins:[createStorybookPlugin(), createEnvTypesPlugin(), createRobotsTxtPlugin(), createTailwindPlugin(), createTanStackRouterPlugin(), createKubernetesEntryPointPlugin()],
  server:{modules:["@micro-chef/server-feature-proxy","@micro-chef/server-entry-point"]},
  runtimeConfig: {apiUrl:'APP_API_URL'},
  backends:[{from:'/api',to:'{{BACKEND}}'}]
});`,
  );
  await writeFile(
    join(consumer, "chef.env.ts"),
    `import type { EnvLoader } from '@micro-chef/cli';
const load: EnvLoader = async ({ mode, target }) => ({ PUBLIC_REMOTE_TEST: 'remote-' + mode + '-' + target });
export default load;`,
  );
  await writeFile(
    join(consumer, "chef.server.ts"),
    `
import {defineServer} from '@micro-chef/cli/server';
export default defineServer({ routes(app, context) {
  return app.get('/api/health', () => ({mode: context.mode, options: context.options}));
}});`,
  );
  await command(
    [installedBin, "build", "--mode", "smoke", "--target", "kubernetes"],
    consumer,
  );
  assert.equal(
    await readFile(join(consumer, "dist/robots.txt"), "utf8"),
    "User-agent: *\nDisallow: /",
  );
  const clientTypes = await readFile(join(consumer, "src/env.d.ts"), "utf8");
  assert(clientTypes.includes("@micro-chef/cli/client"));
  assert(!clientTypes.includes("variables.d.ts"));
  assert(!(await Bun.file(join(consumer, "src/variables.d.ts")).exists()));
  assert(
    (
      await readFile(join(consumer, "src/app.module.scss.d.ts"), "utf8")
    ).includes("content"),
    "Установленный CLI должен генерировать типы Sass Modules",
  );
  assert(
    await Bun.file(join(consumer, "src/routeTree.gen.ts")).exists(),
    "Установленный TanStack Router-плагин должен генерировать дерево маршрутов",
  );
  const cssDirectory = join(consumer, "dist/static/css");
  const styles = (
    await Promise.all(
      (await readdir(cssDirectory)).map((file) =>
        readFile(join(cssDirectory, file), "utf8"),
      ),
    )
  ).join("\n");
  assert(
    styles.includes("padding:37px"),
    "Установленный Tailwind-плагин должен компилировать CSS без зависимостей приложения",
  );
  assert(!styles.includes("@apply"));
  const js = join(consumer, "dist/static/js");
  const output = (
    await Promise.all(
      (await readdir(js, { recursive: true }))
        .filter((name) => name.endsWith(".js"))
        .map((name) => readFile(join(js, name), "utf8")),
    )
  ).join("");

  assert(
    output.includes("packed-mode-value"),
    "Установленный CLI должен отключать автоматическую загрузку env в Bun",
  );
  assert(
    output.includes("remote-smoke-kubernetes"),
    "Установленный CLI должен выполнять chef.env.ts",
  );
  const entryPoint = join(consumer, "dist/index.html");
  assert(
    await Bun.file(entryPoint).exists(),
    "В режиме smoke нужен index.html",
  );
  await writeFile(
    join(consumer, ".env.example"),
    "PUBLIC_TEST=\nSERVER_TOKEN=\n",
  );
  await command(
    [installedBin, "build", "--mode", "prod", "--target", "kubernetes"],
    consumer,
  );
  assert(
    !(await Bun.file(entryPoint).exists()),
    "Установленный плагин должен удалить index.html для prod в Kubernetes",
  );
  await writeFile(
    join(consumer, "plugin.ts"),
    `
import {
  defineConfig,
  createDefaultPreset,
  definePreset,
  type ChefConfigTransformer,
  type ChefConfigTransformContext,
  type ChefConfigContext,
  type ChefTarget,
  type CspOptions,
  type CspDirectives,
  type SecurityOptions,
  type RuntimeConfigBindings,
  type ChefPreset,
  definePlugin,
  type CommandContext,
  type ResolvedChefConfig,
} from "@micro-chef/cli";

import { overrideUrls } from "@micro-chef/transformer-override-url";
import { createEnvTypesPlugin } from "@micro-chef/plugin-env-types";
import { createRobotsTxtPlugin } from "@micro-chef/plugin-robots-txt";
import { createKubernetesEntryPointPlugin } from "@micro-chef/plugin-kubernetes-entry-point";
import { createTanStackRouterPlugin, type TanStackRouterOptions } from "@micro-chef/plugin-tanstack-router";
import logo from "./logo.png";
import icon from "./icon.svg";
const images: string[] = [logo, icon];
// @ts-expect-error Обычный SVG импортируется как строка.
const imageNumber: number = icon;

declare const env: NodeJS.ProcessEnv;
const serverToken: string | undefined = env.SERVER_TOKEN;
const publicTest: string | undefined = import.meta.env.PUBLIC_TEST;
const manual: boolean = import.meta.env.MANUAL;
// @ts-expect-error Приватный ключ не объявлен в ImportMetaEnv.
import.meta.env.SERVER_TOKEN;
// @ts-expect-error Наличие ключа в примере не гарантирует значение.
const requiredValue: string = import.meta.env.PUBLIC_TEST;

const routerOptions: TanStackRouterOptions = { autoCodeSplitting: false };
const routerPlugin = createTanStackRouterPlugin(routerOptions);
import { loadAppParams, loadAppParamsForCurrentProject, type AppParams } from "@micro-chef/app-params";
const loadParams: () => Promise<AppParams> = loadAppParams;
import featureProxy from "@micro-chef/server-feature-proxy";
import entryPoint from "@micro-chef/server-entry-point";
import featureProxyRuntime from "@micro-chef/server-feature-proxy/runtime";
const featureRuntimeName: string = featureProxyRuntime().name;
import type { ServerModule } from "@micro-chef/cli/server";
const featureProxyModule: ServerModule = featureProxy;
const entryPointModule: ServerModule = entryPoint;
import type { ServerProvider } from "@micro-chef/server";
const preset: ChefPreset = createDefaultPreset({ federation: false });
const transform: ChefConfigTransformer = async (config, context: ChefConfigTransformContext) => {
  context.signal.throwIfAborted();
  const params: AppParams = await loadAppParamsForCurrentProject(config, context);
  const target: ChefTarget = context.target;
  return {...config,server:{...config.server,port:4000}};
};
const company = definePreset({extends:preset,app:{scope:'test'},configTransformers:[transform, overrideUrls]});
const targetFactory = defineConfig((context) => {
  const typed: ChefConfigContext = context;
  const target: ChefTarget = typed.target;
  return {app:{scope:'test',name:target}};
});
const directives: CspDirectives = { imgSrc: ["'self'"] as const };
const csp: CspOptions = { directives };
const security: SecurityOptions = { csp };
const runtimeConfig: RuntimeConfigBindings = {apiUrl:"APP_API_URL"};
const explicitElysia = defineConfig({
  plugins: [createRobotsTxtPlugin()],
  runtimeConfig,
  security,
  app: { scope: "test", name: "explicit" },
  preset: company,
  federation: { remotes: [{ name: "@demo/widgets", attributes: { name: "widgets" } }] },
  server: { options: { service: "health" } },
});
const provider: ServerProvider = {
  id: "consumer:server",
  async resolveBuildInputs() { return []; },
  async build(input) {
    const directory: string = input.outputDirectory;
    const sources: readonly string[] | undefined = input.inputFiles;
    const assets: readonly string[] = input.publicAssets;
  },
  async startDev(input) {
    const port: number = input.server.port;
    return { async close() {} };
  },
  async preview(input) {
    input.signal.throwIfAborted();
    return { async close() {} };
  },
};
async function typed(ctx: CommandContext<ResolvedChefConfig>) {
  const port: number = ctx.config.server.port;
}
definePlugin({
  id: "separate",
  apiVersion: 1,
  setup(api) {
    api.commands.register({
      name: "typed",
      description: "typed",
      options: {},
      load: async () => ({ run: typed }),
    });
  },
});
export default defineConfig({
  app: { scope: "test", name: "typed" },
  server: { options: { service: "typed" } },
  plugins: [
    createEnvTypesPlugin(),
    createKubernetesEntryPointPlugin(),
    definePlugin({
      id: "typed",
      apiVersion: 1,
      setup(api) {
        api.commands.register({
          name: "typed",
          description: "typed",
          options: { count: { type: "number", default: 1 } },
          load: async () => ({
            run: async (ctx, options) => {
              const count: number = options.count;
              ctx.logger.info(String(count));
            },
          }),
        });
      },
    }),
  ],
});
`,
  );
  await command(
    [
      join(
        repo,
        "node_modules/.bin",
        process.platform === "win32" ? "tsc.cmd" : "tsc",
      ),
      "--noEmit",
      "--strict",
      "--skipLibCheck",
      "--target",
      "ES2022",
      "--module",
      "Preserve",
      "--moduleResolution",
      "Bundler",
      "plugin.ts",
      "src/env.d.ts",
      "chef.env.ts",
    ],
    consumer,
  );
  await writeFile(
    join(consumer, "src/contracts.ts"),
    "export interface Product { name: string; }",
  );
  await writeFile(
    join(consumer, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "Preserve",
        moduleResolution: "Bundler",
        rootDir: "src",
        noEmit: true,
      },
      include: ["src/contracts.ts"],
    }),
  );
  await writeFile(
    join(consumer, "chef.config.ts"),
    "import {defineConfig} from '@micro-chef/cli';export default defineConfig({app: {scope:'test',name:'packaged'}, federation: {exposes: {'./contracts':'./src/contracts.ts'}}});",
  );
  await command([installedBin, "types"], consumer);
  assert(
    await Bun.file(join(consumer, "dist/@mf-types.zip")).exists(),
    "Установленный CLI должен генерировать federation-типы без сборки",
  );

  const schemaServer = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      Response.json({
        openapi: "3.0.3",
        info: { title: "Catalog", version: "1" },
        paths: {},
        components: {
          schemas: {
            Product: {
              type: "object",
              properties: { name: { type: "string" } },
            },
          },
        },
      }),
  });

  try {
    await writeFile(
      join(consumer, ".env.local"),
      `CHEF_OVERRIDE_URL_SCHEMA_API=${schemaServer.url.origin}\n`,
    );
    await writeFile(
      join(consumer, "chef.config.ts"),
      `
import { defineConfig } from '@micro-chef/cli';
import { createOpenApiPlugin } from '@micro-chef/plugin-openapi';
import { overrideUrls } from '@micro-chef/transformer-override-url';
export default defineConfig({
  app: { scope: 'test', name: 'openapi-package' },
  preset: {},
  configTransformers: [overrideUrls],
  backends: [{ from: '/api', to: '{{SCHEMA_API}}', attributes: { name: 'schema-api' } }],
  plugins: [createOpenApiPlugin({ schema: backend => backend.to + '/schema', outputDir: 'src/generated' })]
});`,
    );
    await command([installedBin, "openapi"], consumer);
    assert(
      await Bun.file(
        join(consumer, "src/generated/backend-api/types/Product.ts"),
      ).exists(),
      "Установленный OpenAPI-плагин должен генерировать типы через Kubb",
    );
  } finally {
    await schemaServer.stop(true);
  }

  createChefLogger({ scope: "micro-chef / проверка пакетов" }).success(
    `Проверено архивов: ${Object.keys(dependencies).length}. Установка, запуск CLI, режим окружения, сборка, chef types, chef openapi и декларации типов.`,
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
