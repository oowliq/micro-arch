import { test, expect } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createEnvironment,
  loadEnvironment as readEnvironment,
} from "../src/application/environment";

async function loadEnvironment(root: string, mode: string) {
  const environment = createEnvironment();
  environment.apply(await readEnvironment(root, mode));
  return environment.dispose;
}

test("environment cleanup releases file values and preserves inherited or subsequently changed values", async () => {
  const root = await mkdtemp(join(tmpdir(), "arch-env-lifecycle-"));
  const original = process.env.ARCH_ENV_INHERITED;
  let release: (() => void) | undefined;

  process.env.ARCH_ENV_INHERITED = "shell-$literal";

  try {
    await writeFile(
      join(root, ".env"),
      "ARCH_ENV_INHERITED=file\nARCH_ENV_RELEASE=first\nARCH_ENV_CHANGED=initial\n",
    );
    release = await loadEnvironment(root, "development");

    expect(process.env.ARCH_ENV_INHERITED).toBe("shell-$literal");
    expect(process.env.ARCH_ENV_RELEASE).toBe("first");
    process.env.ARCH_ENV_CHANGED = "changed-by-command";
    release();
    expect(process.env.ARCH_ENV_RELEASE).toBeUndefined();
    expect(process.env.ARCH_ENV_INHERITED).toBe("shell-$literal");
    expect(process.env.ARCH_ENV_CHANGED).toBe("changed-by-command");
    await writeFile(join(root, ".env"), "ARCH_ENV_RELEASE=second\n");
    release = await loadEnvironment(root, "production");
    expect(process.env.ARCH_ENV_RELEASE).toBe("second");
  } finally {
    release?.();
    delete process.env.ARCH_ENV_CHANGED;
    if (original === undefined) {
      delete process.env.ARCH_ENV_INHERITED;
    } else {
      process.env.ARCH_ENV_INHERITED = original;
    }
    await rm(root, { recursive: true, force: true });
  }
});

test("an unreadable later env file does not leave partially loaded variables", async () => {
  const root = await mkdtemp(join(tmpdir(), "arch-env-error-"));

  try {
    await writeFile(join(root, ".env"), "ARCH_ENV_PARTIAL=private-value\n");
    await mkdir(join(root, ".env.production"));
    await expect(loadEnvironment(root, "production")).rejects.toThrow(
      "Не удалось прочитать файл окружения",
    );
    expect(process.env.ARCH_ENV_PARTIAL).toBeUndefined();
    await expect(loadEnvironment(root, "local")).rejects.toThrow(
      "зарезервирован",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
