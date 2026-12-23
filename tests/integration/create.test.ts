import { afterEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { templateArchive } from "../../packages/cli/tests/create-fixture";

const bin = resolve("packages/cli/dist/bin.js");
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function workspace() {
  const directory = await mkdtemp(join(tmpdir(), "chef create "));
  directories.push(directory);
  return directory;
}

async function run(
  args: string[],
  cwd: string,
  environment: Record<string, string> = {},
) {
  const child = Bun.spawn(
    [process.execPath, "--no-env-file", bin, "create", ...args],
    {
      cwd,
      env: {
        ...process.env,
        CHEF_TEMPLATES_REPOSITORY: "",
        CHEF_TEMPLATES_PATH: "",
        GL_TOKEN: "",
        ...environment,
      },
      stdin: "ignore",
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

test("create help bypasses broken config and environment without credentials", async () => {
  const root = await workspace();
  await writeFile(
    join(root, "chef.config.ts"),
    "throw new Error('config executed');",
  );
  await writeFile(
    join(root, "chef.env.ts"),
    "throw new Error('env executed');",
  );
  const result = await run(["--help"], root);
  expect(result.code).toBe(0);
  expect(result.out).toContain("--repository");
  expect(result.out).toContain("--templates-path");
  expect(result.out).toContain("CHEF_TEMPLATES_PATH");
  expect(result.out).toContain("--skip-install");
  expect(result.out).toContain("GL_TOKEN");
  expect(result.out).toContain("chef create <каталог>");
  expect(result.err).toBe("");
});

test("create reports missing repository before loading project configuration", async () => {
  const root = await workspace();
  const result = await run(["demo"], root);
  expect(result.code).toBe(2);
  expect(result.err).toContain("CHEF_TEMPLATES_REPOSITORY");
  expect(result.err).not.toContain("chef.config.ts");
});

async function gitlab(overrides: Record<string, string | Buffer> = {}) {
  const archive = await templateArchive(overrides);
  const requests: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      requests.push(request.url);
      if (request.headers.get("PRIVATE-TOKEN") !== "fixture-token") {
        return new Response("Denied", { status: 401 });
      }
      return new Response(new Uint8Array(archive));
    },
  });
  return {
    server,
    requests,
    environment: {
      GL_TOKEN: "fixture-token",
      CHEF_TEMPLATES_REPOSITORY: `${server.url.origin}/demo/templates`,
    },
  };
}

test("creates a project without loading cwd environment, renders variables and copies binary assets", async () => {
  const root = await workspace();
  await writeFile(
    join(root, "chef.config.ts"),
    "throw new Error('config executed');",
  );
  await writeFile(
    join(root, "chef.env.ts"),
    "throw new Error('env executed');",
  );
  await writeFile(join(root, ".env"), "GL_TOKEN=wrong-token\n");
  const { server, requests, environment } = await gitlab();
  try {
    const result = await run(
      [
        "my-app",
        "--ref",
        "feature/test",
        "--scope",
        "team",
        "--set",
        'description=Some "quotes" & text',
        "--skip-install",
      ],
      root,
      environment,
    );
    expect(result.code).toBe(0);
    const project = join(root, "my-app");
    expect(
      JSON.parse(await readFile(join(project, "package.json"), "utf8")),
    ).toMatchObject({ name: "my-app", description: 'Some "quotes" & text' });
    expect(await readFile(join(project, "chef.config.ts"), "utf8")).toContain(
      'scope:"team"',
    );
    expect(await readFile(join(project, "public/logo.bin"))).toEqual(
      Buffer.from([0, 128, 255]),
    );
    expect(await Bun.file(join(project, "pnpm-lock.yaml")).exists()).toBe(
      false,
    );
    expect(result.out).toContain("pnpm install");
    expect(`${result.out}${result.err}`).not.toContain("fixture-token");
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0]).searchParams.has("path")).toBe(false);
    expect(new URL(requests[0]).searchParams.get("sha")).toBe("feature/test");
  } finally {
    server.stop(true);
  }
});

test("installs with real pnpm in the generated directory", async () => {
  const root = await workspace();
  const { server, environment } = await gitlab({
    "react/files/package.json.hbs":
      '{ "name": "demo", "version": "1.0.0", "scripts": { "preinstall": "node check-env.mjs" } }',
    "react/files/check-env.mjs":
      'import {writeFileSync} from "node:fs"; writeFileSync("install-env.json", JSON.stringify({hasToken: Object.keys(process.env).some(key => key.toUpperCase() === "GL_TOKEN"), cwd:process.cwd()}));',
  });
  try {
    const result = await run(["my-app"], root, {
      ...environment,
      gL_ToKeN: "fixture-token",
    });
    expect(result.code).toBe(0);
    expect(await Bun.file(join(root, "my-app/pnpm-lock.yaml")).exists()).toBe(
      true,
    );
    expect(
      await Bun.file(join(root, "my-app/install-env.json")).json(),
    ).toEqual({ hasToken: false, cwd: join(root, "my-app") });
  } finally {
    server.stop(true);
  }
}, 30_000);

test("explicit repository overrides environment and existing directories are preserved", async () => {
  const root = await workspace();
  const { server, environment, requests } = await gitlab();
  try {
    const result = await run(
      [
        "my-app",
        "--repository",
        environment.CHEF_TEMPLATES_REPOSITORY,
        "--skip-install",
      ],
      root,
      { ...environment, CHEF_TEMPLATES_REPOSITORY: "invalid" },
    );
    expect(result.code).toBe(0);
    const previous = await readFile(join(root, "my-app/package.json"), "utf8");
    const repeated = await run(["my-app", "--skip-install"], root, environment);
    expect(repeated.code).toBe(2);
    expect(repeated.err).toContain("существует");
    expect(await readFile(join(root, "my-app/package.json"), "utf8")).toBe(
      previous,
    );
    expect(requests).toHaveLength(1);
    await mkdir(join(root, "empty"));
    expect(
      (await run(["empty", "--skip-install"], root, environment)).code,
    ).toBe(2);
  } finally {
    server.stop(true);
  }
});

test("installation does not modify a surrounding pnpm workspace", async () => {
  const root = await workspace();
  await writeFile(
    join(root, "package.json"),
    '{"name":"parent-workspace","private":true}',
  );
  await writeFile(join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");
  const originalLockfile = "lockfileVersion: '9.0'\nimporters:\n  .: {}\n";
  await writeFile(join(root, "pnpm-lock.yaml"), originalLockfile);
  const { server, environment } = await gitlab();
  try {
    const result = await run(["apps/my-app"], root, environment);
    expect(result.code).toBe(0);
    expect(await readFile(join(root, "pnpm-lock.yaml"), "utf8")).toBe(
      originalLockfile,
    );
    expect(
      await Bun.file(join(root, "apps/my-app/pnpm-lock.yaml")).exists(),
    ).toBe(true);
  } finally {
    server.stop(true);
  }
}, 30_000);

test("noninteractive missing values, unknown variables and invalid HBS leave no project", async () => {
  const root = await workspace();
  const { server, environment } = await gitlab({
    "react/template.json": JSON.stringify({ name: "React" }),
  });
  try {
    for (const args of [
      [],
      ["--scope", "demo", "--set", "unknown=value"],
      ["--scope", "demo", "--set", "scope=other"],
    ]) {
      const result = await run(
        ["my-app", "--skip-install", ...args],
        root,
        environment,
      );
      expect(result.code).toBe(2);
      expect(await readdir(root)).not.toContain("my-app");
      expect(await Bun.file(join(root, "my-app/package.json")).exists()).toBe(
        false,
      );
    }
  } finally {
    server.stop(true);
  }
});

test("installation failure preserves generated files and explains retry", async () => {
  const root = await workspace();
  const { server, environment } = await gitlab({
    "react/files/package.json.hbs":
      '{"name":"demo","packageManager":"invalid-package-manager"}',
  });
  try {
    const result = await run(["my-app"], root, environment);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("pnpm install");
    expect(await Bun.file(join(root, "my-app/chef.config.ts")).exists()).toBe(
      true,
    );
  } finally {
    server.stop(true);
  }
}, 30_000);

test.skipIf(process.platform === "win32")(
  "SIGTERM during installation preserves the generated project",
  async () => {
    const root = await workspace();
    const { server, environment } = await gitlab({
      "react/files/package.json.hbs":
        '{"name":"demo","scripts":{"preinstall":"node wait.mjs"}}',
      "react/files/wait.mjs":
        'import {writeFileSync} from "node:fs"; writeFileSync("install-started", "yes"); setTimeout(() => {}, 3000);',
    });
    const child = Bun.spawn(
      [process.execPath, "--no-env-file", bin, "create", "my-app"],
      {
        cwd: root,
        env: { ...process.env, CHEF_TEMPLATES_PATH: "", ...environment },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const output = Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    try {
      const marker = Bun.file(join(root, "my-app/install-started"));
      const deadline = Date.now() + 5000;
      while (
        !(await marker.exists()) &&
        child.exitCode === null &&
        Date.now() < deadline
      ) {
        await Bun.sleep(25);
      }
      expect(await marker.exists()).toBe(true);
      child.kill("SIGTERM");
      expect(await child.exited).toBe(143);
      expect(await Bun.file(join(root, "my-app/chef.config.ts")).exists()).toBe(
        true,
      );
      const [stdout] = await output;
      expect(stdout).not.toContain("Запуск проекта");
    } finally {
      if (child.exitCode === null) {
        child.kill("SIGKILL");
      }
      await child.exited;
      await output;
      server.stop(true);
    }
  },
  15_000,
);

test("create requests a nested GitLab directory from env alongside ref", async () => {
  const root = await workspace();
  const { server, requests, environment } = await gitlab();
  try {
    const result = await run(["demo", "--ref", "v1", "--skip-install"], root, {
      ...environment,
      CHEF_TEMPLATES_PATH: "tools/app templates/",
    });
    expect(result.code).toBe(0);
    expect(requests).toHaveLength(1);
    const query = new URL(requests[0]).searchParams;
    expect(query.get("path")).toBe("tools/app templates");
    expect(query.get("sha")).toBe("v1");
  } finally {
    server.stop(true);
  }
});

test("explicit templates path overrides env and scopes prefixed archives", async () => {
  const root = await workspace();
  const { server, requests, environment } = await gitlab({
    "tools/templates/react/template.json": '{"name":"Nested"}',
    "tools/templates/react/files/package.json": '{"name":"nested"}',
    "tools/templates/react/files/chef.config.ts": "export default {};",
  });
  try {
    const result = await run(
      [
        "demo",
        "--templates-path",
        "tools/templates",
        "--template",
        "react",
        "--scope",
        "demo",
        "--skip-install",
      ],
      root,
      { ...environment, CHEF_TEMPLATES_PATH: "other" },
    );
    expect(result.code).toBe(0);
    expect(new URL(requests[0]).searchParams.get("path")).toBe(
      "tools/templates",
    );
    expect(await Bun.file(join(root, "demo/package.json")).json()).toEqual({
      name: "nested",
    });
  } finally {
    server.stop(true);
  }
});

test("create rejects unsafe template directories before requesting GitLab", async () => {
  const root = await workspace();
  const { server, requests, environment } = await gitlab();
  try {
    for (const path of ["/absolute", "a/../b", "a//b", "C:\\templates"]) {
      const result = await run(
        ["demo", "--templates-path", path, "--skip-install"],
        root,
        environment,
      );
      expect(result.code).toBe(2);
      expect(result.err).toContain("--templates-path");
    }
    expect(requests).toHaveLength(0);
    expect(await readdir(root)).toEqual([]);
  } finally {
    server.stop(true);
  }
});
