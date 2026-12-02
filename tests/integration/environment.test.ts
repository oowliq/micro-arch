import { test, expect } from "bun:test";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { bin, fixture } from "./support";

async function run(
  root: string,
  args: string[],
  env: Record<string, string | undefined> = {},
) {
  const child = Bun.spawn(
    [process.execPath, "--no-env-file", bin, "--root", root, ...args],
    {
      cwd: tmpdir(),
      env: { ...process.env, ...env },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [code, out, err] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  return { code, out, err };
}

test("env is loaded before config imports and factories with file and process precedence", async () => {
  const project = await fixture("export default {};");

  try {
    await mkdir(join(project.root, "config"));
    await writeFile(
      join(project.root, "config/value.ts"),
      "export const name = process.env.CHEF_ENV_NAME;",
    );
    await writeFile(
      join(project.root, "config/custom.ts"),
      `
      import { name } from './value';
      export default async ({ mode }) => ({
        app: { scope: 'test', name }, presets: [],
        plugins: [{ id: 'env-test', apiVersion: 1, setup(api) {
          api.commands.register({ name: 'inspect', description: 'Проверка', options: {},
            load: async () => ({ run(ctx) {
              ctx.logger.info(JSON.stringify([ctx.config.app.name, mode,
                process.env.CHEF_ENV_BASE, process.env.CHEF_ENV_LOCAL,
                process.env.CHEF_ENV_MODE, process.env.CHEF_ENV_EXPANDED,
                process.env.CHEF_ENV_SHELL, process.env.CHEF_ENV_EMPTY]));
            } }) });
        } }]
      });
    `,
    );
    await writeFile(
      join(project.root, ".env"),
      "CHEF_ENV_NAME=base\nCHEF_ENV_BASE=base-only\nCHEF_ENV_LOCAL=base\nCHEF_ENV_MODE=base\nCHEF_ENV_SHELL=file\nCHEF_ENV_EMPTY=file\n",
    );
    await writeFile(
      join(project.root, ".env.local"),
      "CHEF_ENV_NAME=local\nCHEF_ENV_LOCAL=local-only\nCHEF_ENV_MODE=local\n",
    );
    await writeFile(
      join(project.root, ".env.grtfghr"),
      "CHEF_ENV_NAME=mode\nCHEF_ENV_MODE=mode-only\n",
    );
    await writeFile(
      join(project.root, ".env.grtfghr.local"),
      `CHEF_ENV_NAME=mode-local\nCHEF_ENV_EXPANDED=\${CHEF_ENV_NAME}/\${CHEF_ENV_SHELL}\n`,
    );
    const result = await run(
      project.root,
      ["inspect", "--mode", "grtfghr", "--config", "config/custom.ts"],
      {
        CHEF_ENV_SHELL: "shell",
        CHEF_ENV_EMPTY: "",
      },
    );

    expect(result.code, result.err).toBe(0);
    expect(result.out).toContain(
      '["mode-local","grtfghr","base-only","local-only","mode-only","mode-local/shell","shell",""]',
    );
  } finally {
    await project.close();
  }
});

test("global help bypasses env files while project help reports unreadable env without values", async () => {
  const project = await fixture(
    "export default {app:{scope:'test',name:'env'},presets:[]};",
  );

  try {
    await mkdir(join(project.root, ".env"));
    for (const args of [["--help"], ["--version"], ["help"]]) {
      expect((await run(project.root, args)).code).toBe(0);
    }
    const result = await run(project.root, ["help", "--project"]);

    expect(result.code).toBe(2);
    expect(result.err).toContain("Не удалось прочитать файл окружения");
    expect(result.err).toContain(".env");
  } finally {
    await project.close();
  }
});

test("remote env loads before config imports and overrides shell and local files", async () => {
  const requests: {
    mode: string | null;
    command: string | null;
    root: string | null;
    authorization: string | null;
  }[] = [];
  const service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push({
        mode: url.searchParams.get("mode"),
        command: url.searchParams.get("command"),
        root: url.searchParams.get("root"),
        authorization: request.headers.get("authorization"),
      });
      return Response.json({
        CHEF_REMOTE_NAME: "remote-app",
        CHEF_REMOTE_SHELL: "remote",
        CHEF_REMOTE_EMPTY: "",
        CHEF_REMOTE_LITERAL: "$literal",
        PUBLIC_REMOTE_MESSAGE: "public-remote",
      });
    },
  });
  const project = await fixture(`
    import { name } from './name';
    export default { app: { scope: 'test', name }, presets: [], plugins: [{ id: 'inspect', apiVersion: 1, setup(api) {
      api.commands.register({ name: 'inspect', description: 'Проверка', options: {}, load: async () => ({ run(ctx) {
        ctx.logger.info(JSON.stringify([ctx.config.app.name, process.env.CHEF_REMOTE_SHELL, process.env.CHEF_REMOTE_EMPTY, process.env.CHEF_REMOTE_LITERAL, process.env.PUBLIC_REMOTE_MESSAGE]));
      } }) });
    } }] };
  `);

  try {
    await writeFile(
      join(project.root, "name.ts"),
      "export const name = process.env.CHEF_REMOTE_NAME;",
    );
    await writeFile(
      join(project.root, ".env.staging.local"),
      "CHEF_REMOTE_NAME=local-app\nCHEF_REMOTE_TOKEN=local-token\nCHEF_REMOTE_EMPTY=local\n",
    );
    await writeFile(
      join(project.root, "chef.env.ts"),
      `
      const token = process.env.CHEF_REMOTE_TOKEN;
      export default async ({ mode, command, root, signal }) => {
        const url = new URL(${JSON.stringify(service.url.href)});
        url.searchParams.set('mode', mode); url.searchParams.set('command', command); url.searchParams.set('root', root);
        const response = await fetch(url, { signal, headers: { authorization: token } });
        if (!response.ok) throw new Error('Remote failure');
        return response.json();
      };
    `,
    );
    const result = await run(project.root, ["inspect", "--mode", "staging"], {
      CHEF_REMOTE_SHELL: "shell",
    });

    expect(result.code, result.err).toBe(0);
    expect(result.out).toContain(
      '["remote-app","remote","","$literal","public-remote"]',
    );
    expect(requests).toEqual([
      {
        mode: "staging",
        command: "inspect",
        root: project.root,
        authorization: "local-token",
      },
    ]);
  } finally {
    service.stop(true);
    await project.close();
  }
});

test("remote loader failures stop before config without leaking their contents even in debug", async () => {
  const project = await fixture("throw new Error('config-must-not-run');");

  try {
    const variants = [
      "throw new Error('remote-secret-sentinel');",
      "import './missing-remote-secret-sentinel'; export default async () => ({});",
      "export default async () => { throw new Error('remote-secret-sentinel'); };",
      "export default { token: 'remote-secret-sentinel' };",
      "export default async () => ({ TOKEN: { secret: 'remote-secret-sentinel' } });",
      "export default async () => ['remote-secret-sentinel'];",
      "export default async () => null;",
      "export default async () => ({ get TOKEN() { throw new Error('remote-secret-sentinel'); } });",
    ];
    for (const source of variants) {
      await writeFile(join(project.root, "chef.env.ts"), source);
      const result = await run(project.root, ["help", "--project", "--debug"]);

      expect(result.code).toBe(2);
      expect(result.err).toContain("chef.env.ts");
      expect(result.out + result.err).not.toContain("remote-secret-sentinel");
      expect(result.out + result.err).not.toContain("config-must-not-run");
    }
    for (const args of [["--help"], ["--version"], ["help"]]) {
      expect((await run(project.root, args)).code).toBe(0);
    }
  } finally {
    await project.close();
  }
});

test("a broken chef.env.ts link fails instead of silently using local env", async () => {
  const project = await fixture(
    "export default {app:{scope:'test',name:'local'},presets:[]};",
  );

  try {
    const target = join(project.root, "loader-target");
    await mkdir(target);
    await symlink(
      target,
      join(project.root, "chef.env.ts"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await rm(target, { recursive: true });
    const result = await run(project.root, ["help", "--project"]);

    expect(result.code).toBe(2);
    expect(result.err).toContain("chef.env.ts");
  } finally {
    await project.close();
  }
});
