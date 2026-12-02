import { test, expect } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createEnvironment,
  loadEnvironment,
} from "../src/application/environment";
import { loadRemoteEnvironment } from "../src/application/remote-environment";
import { runCli } from "../src/application/run";
import { resolveChefConfig } from "../src/config";
import { resolveProjectPlugins } from "../src/preset";
import { prepareChefConfig } from "../src/configuration/transform";

function context(root: string, signal = new AbortController().signal) {
  return {
    root,
    signal,
    command: "build",
    mode: "staging",
    target: "standalone" as const,
  };
}

test("remote env cleanup restores local and shell values and keeps command changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef remote env "));
  const original = process.env.CHEF_REMOTE_RESTORE;
  const environment = createEnvironment();

  process.env.CHEF_REMOTE_RESTORE = "shell";

  try {
    await writeFile(join(root, ".env"), "CHEF_REMOTE_LOCAL=local\n");
    await writeFile(
      join(root, "chef.env.ts"),
      `export default async () => ({ CHEF_REMOTE_RESTORE: 'remote', CHEF_REMOTE_LOCAL: 'remote', CHEF_REMOTE_ADDED: 'added', CHEF_REMOTE_CHANGED: 'initial' });`,
    );
    environment.apply(await loadEnvironment(root, "staging"));
    environment.apply((await loadRemoteEnvironment(context(root))) ?? {});

    expect(process.env.CHEF_REMOTE_RESTORE).toBe("remote");
    expect(process.env.CHEF_REMOTE_LOCAL).toBe("remote");
    process.env.CHEF_REMOTE_CHANGED = "changed";
    process.env.CHEF_REMOTE_LOCAL = "local";
    environment.dispose();
    expect(process.env.CHEF_REMOTE_RESTORE).toBe("shell");
    expect(process.env.CHEF_REMOTE_LOCAL).toBe("local");
    expect(process.env.CHEF_REMOTE_ADDED).toBeUndefined();
    expect(process.env.CHEF_REMOTE_CHANGED).toBe("changed");
    expect(process.env.CHEF_REMOTE_LOCAL).toBe("local");
    process.env.CHEF_REMOTE_ADDED = "added";
    environment.dispose();
    expect(process.env.CHEF_REMOTE_ADDED).toBe("added");
  } finally {
    environment.dispose();
    delete process.env.CHEF_REMOTE_ADDED;
    delete process.env.CHEF_REMOTE_CHANGED;
    delete process.env.CHEF_REMOTE_LOCAL;
    if (original === undefined) {
      delete process.env.CHEF_REMOTE_RESTORE;
    } else {
      process.env.CHEF_REMOTE_RESTORE = original;
    }
    await rm(root, { recursive: true, force: true });
  }
});

test("invalid remote entries reject the whole result before environment mutation", async () => {
  for (const invalid of [
    { "": "value" },
    { "BAD=KEY": "value" },
    { "BAD\0KEY": "value" },
    { BAD: "value\0tail" },
    { BAD: 42 },
  ]) {
    const root = await mkdtemp(join(tmpdir(), "chef-invalid-env-"));

    try {
      await writeFile(
        join(root, "chef.env.ts"),
        `export default async () => (${JSON.stringify({ CHEF_REMOTE_PARTIAL: "must-not-apply", ...invalid })});`,
      );
      await expect(loadRemoteEnvironment(context(root))).rejects.toThrow(
        "Record<string, string>",
      );
      expect(process.env.CHEF_REMOTE_PARTIAL).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("an absent remote loader is optional and an aborted result is never applied", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-abort-env-"));
  const controller = new AbortController();

  try {
    expect(await loadRemoteEnvironment(context(root))).toBeUndefined();
    await writeFile(
      join(root, "chef.env.ts"),
      `
      export default async ({ signal, root }) => {
        const aborted = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
        await Bun.write(root + '/waiting', 'yes');
        await aborted;
        return { CHEF_REMOTE_ABORTED: 'must-not-apply' };
      };
    `,
    );
    const loading = loadRemoteEnvironment(
      context(root, controller.signal),
    ).catch((error: unknown) => error);
    const deadline = Date.now() + 2000;

    while (
      !(await Bun.file(join(root, "waiting")).exists()) &&
      Date.now() < deadline
    ) {
      await Bun.sleep(10);
    }
    expect(await Bun.file(join(root, "waiting")).exists()).toBe(true);
    controller.abort(new Error("cancelled"));
    expect(await loading).toBe(controller.signal.reason);
    expect(process.env.CHEF_REMOTE_ABORTED).toBeUndefined();
  } finally {
    controller.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test("CLI restores both env layers when the project config fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-env-config-error-"));
  const original = process.env.CHEF_REMOTE_FAILURE;
  const errors: string[] = [];

  process.env.CHEF_REMOTE_FAILURE = "shell";

  try {
    await writeFile(join(root, ".env"), "CHEF_REMOTE_FAILURE_LOCAL=local\n");
    await writeFile(
      join(root, "chef.env.ts"),
      `export default async () => ({ CHEF_REMOTE_FAILURE: 'remote', CHEF_REMOTE_FAILURE_LOCAL: 'remote' });`,
    );
    await writeFile(
      join(root, "chef.config.ts"),
      `if (process.env.CHEF_REMOTE_FAILURE !== 'remote') throw new Error('not loaded'); export default {};`,
    );
    const code = await runCli(["help", "--project", "--root", root], {
      version: "test",
      prepare: prepareChefConfig,
      resolve: resolveChefConfig,
      plugins: resolveProjectPlugins,
      logger: {
        info() {},
        warn() {},
        error(message) {
          errors.push(message);
        },
      },
    });

    expect(code).toBe(2);
    expect(errors.join("\n")).toContain("app");
    expect(process.env.CHEF_REMOTE_FAILURE).toBe("shell");
    expect(process.env.CHEF_REMOTE_FAILURE_LOCAL).toBeUndefined();
  } finally {
    if (original === undefined) {
      delete process.env.CHEF_REMOTE_FAILURE;
    } else {
      process.env.CHEF_REMOTE_FAILURE = original;
    }
    await rm(root, { recursive: true, force: true });
  }
});
