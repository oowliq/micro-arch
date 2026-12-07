import { execa } from "execa";
import { ChefError } from "@micro-chef/core";

export async function installDependencies(
  directory: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (key.toUpperCase() === "GL_TOKEN") {
      delete environment[key];
    }
  }

  const result = await execa("pnpm", ["install", "--ignore-workspace"], {
    cwd: directory,
    env: environment,
    extendEnv: false,
    stdio: "inherit",
    buffer: false,
    cancelSignal: signal,
    forceKillAfterDelay: 3_000,
    reject: false,
  });
  if (signal.aborted) {
    throw new ChefError(
      "Установка отменена. Проект сохранён; повторите pnpm install в его каталоге",
      130,
    );
  }
  if (result.failed) {
    throw new ChefError(
      "Не удалось выполнить pnpm install. Проект сохранён; проверьте доступность pnpm и повторите pnpm install в каталоге проекта",
      1,
    );
  }
}
