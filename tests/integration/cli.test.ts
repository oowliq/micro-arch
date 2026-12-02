import { test, expect } from "bun:test";
import { mkdtemp, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const bin = resolve("packages/cli/dist/bin.js");

async function run(args: string[], cwd: string) {
  const p = Bun.spawn([process.execPath, "--no-env-file", bin, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });

  return {
    code: await p.exited,
    out: await new Response(p.stdout).text(),
    err: await new Response(p.stderr).text(),
  };
}

test("global help bypasses broken config; project command and help load lazily", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef cli "));

  try {
    await writeFile(
      join(root, "chef.config.ts"),
      "throw new Error('config executed');",
    );
    const help = await run(["--help"], root);

    expect(help.code).toBe(0);
    expect(help.out).toContain("Micro Chef");
    expect(help.out).toContain("chef [");
    expect((await run(["--version"], root)).code).toBe(0);
    const marker = join(root, "handler-loaded");

    await writeFile(
      join(root, "command.ts"),
      `await Bun.write(${JSON.stringify(marker)},'yes'); export async function run(ctx,options){ console.log(ctx.config.app.name+':'+options.count); }`,
    );
    await writeFile(
      join(root, "chef.config.ts"),
      `
export default {
  app: { scope: "test", name: "fixture" },
  plugins: [
    {
      id: "test",
      apiVersion: 1,
      setup(api) {
        api.commands.register({
          name: "diagnostics",
          description: "custom diagnostic",
          options: { count: { type: "number", default: 3 } },
          load: () => import("./command.ts"),
        });
      },
    },
  ],
};
`,
    );
    expect((await run(["diagnostics", "--help"], root)).out).toContain(
      "--count",
    );
    expect(await Bun.file(marker).exists()).toBe(false);
    expect((await run(["help", "--project"], root)).out).toContain(
      "diagnostics",
    );
    const result = await run(["diagnostics", "--count", "7"], root);

    expect(result.code).toBe(0);
    expect(result.out).toContain("fixture:7");
    expect((await run(["diagnostics", "--wat"], root)).code).toBe(2);
    expect((await run(["does-not-exist"], root)).code).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("project commands stay lazy and resolve explicit root independently of cwd", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef other root "));

  try {
    await mkdir(join(root, "config"));
    await writeFile(
      join(root, "config/custom.ts"),
      `
export default async ({ root, mode }) => ({
  app: { scope: "test", name: "rooted" },
  plugins: [
    {
      id: "lazy",
      apiVersion: 1,
      setup(api) {
        api.commands.register({
          name: "inspect",
          description: "inspect",
          options: {},
          load: async () => ({
            run: async (ctx) => {
              if (
                Object.keys(require.cache).some(
                  (k) =>
                    k.replaceAll(String.fromCharCode(92), "/").includes("/@rsbuild/core/") ||
                    k.replaceAll(String.fromCharCode(92), "/").includes("/@module-federation/rsbuild-plugin/") ||
                    k.replaceAll(String.fromCharCode(92), "/").includes("/elysia/") ||
                    k.replaceAll(String.fromCharCode(92), "/").includes("/ts-morph/"),
                )
              )
                throw new Error("Backend imported");
              console.log(ctx.config.app.entry);
              console.log(mode);
            },
          }),
        });
      },
    },
  ],
});
`,
    );
    const result = await run(
      [
        "--root",
        root,
        "--config",
        "config/custom.ts",
        "inspect",
        "--mode",
        "staging",
      ],
      tmpdir(),
    );

    expect(result.code).toBe(0);
    expect(result.out).toContain(join(root, "src/index.ts"));
    expect(result.out).toContain("staging");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("plugin command option names do not override backend config and options are frozen", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-command-options-"));

  try {
    await writeFile(
      join(root, "chef.config.ts"),
      `
export default {
  app: { scope: "test", name: "x" },
  plugins: [
    {
      id: "custom",
      apiVersion: 1,
      setup(api) {
        api.commands.register({
          name: "custom",
          description: "custom",
          options: {
            port: { type: "string", default: "serial0" },
            host: { type: "number", default: 7 },
            "out-dir": { type: "boolean", default: true },
          },
          load: async () => ({
            run: async (ctx, opts) => {
              if (!Object.isFrozen(opts)) throw new Error("mutable options");
              console.log(
                JSON.stringify([
                  opts.port,
                  opts.host,
                  opts["out-dir"],
                  ctx.config.server.port,
                ]),
              );
            },
          }),
        });
      },
    },
  ],
};
`,
    );
    const r = await run(["custom"], root);

    expect(r.code).toBe(0);
    expect(r.out).toContain('["serial0",7,true,3000]');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("command conflict identifies the command and both plugin owners", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-conflict-"));

  try {
    await writeFile(
      join(root, "chef.config.ts"),
      `
export default {
  app: { scope: "test", name: "x" },
  plugins: ["first", "second"].map((id) => ({
    id,
    apiVersion: 1,
    setup(api) {
      api.commands.register({
        name: "same",
        description: "same",
        options: {},
        load: async () => ({ run: async () => {} }),
      });
    },
  })),
};
`,
    );
    const r = await run(["same"], root);

    expect(r.code).toBe(2);

    for (const word of ["same", "first", "second"]) {
      expect(r.err).toContain(word);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("custom preset replaces builtins while additional plugins join its command graph", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-custom-preset-"));

  try {
    const marker = join(root, "handler-loaded");

    await writeFile(
      join(root, "command.ts"),
      `await Bun.write(${JSON.stringify(marker)}, "loaded"); export async function run(ctx) { ctx.logger.info("preset command"); }`,
    );
    await writeFile(
      join(root, "chef.config.ts"),
      `
      const base = { id: "base", apiVersion: 1, setup(api) {
        api.commands.register({ name: "base-command", description: "Базовая команда", options: {}, load: () => import("./command.ts") });
      } };
      const extra = { id: "extra", apiVersion: 1, requires: ["base"], setup(api) {
        api.commands.register({ name: "extra-command", description: "Дополнительная команда", options: {}, load: () => import("./command.ts") });
      } };
      export default { app: { scope: "test", name: "preset" }, presets: [{plugins:[base]}], plugins: [extra] };
    `,
    );
    const help = await run(["help", "--project"], root);

    expect(help.code, help.err).toBe(0);
    expect(help.out).toContain("base-command");
    expect(help.out).toContain("extra-command");
    expect(help.out).not.toContain("preview");
    expect(await Bun.file(marker).exists()).toBe(false);
    const result = await run(["extra-command"], root);

    expect(result.code, result.err).toBe(0);
    expect(result.out).toContain("preset command");
    expect((await run(["build"], root)).err).toContain("Неизвестная команда");
    await writeFile(
      join(root, "chef.config.ts"),
      'export default {app:{scope:"test",name:"empty"},presets:[]};',
    );
    expect((await run(["help", "--project"], root)).code).toBe(0);
    expect((await run(["dev"], root)).err).toContain("Неизвестная команда");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
