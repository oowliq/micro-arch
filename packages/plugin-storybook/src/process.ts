import { fileURLToPath } from "node:url";
import { stringify } from "devalue";
import { ChefError } from "@micro-chef/core";
import type { PreviewSettings, StorybookContext } from "./settings";

export function launch(
  ctx: StorybookContext,
  preview: PreviewSettings,
  args: ["dev" | "build", string],
) {
  try {
    Bun.resolveSync("storybook/internal/core-server", ctx.root);
  } catch (cause) {
    throw new ChefError(
      "Установите storybook 11 и storybook-react-rsbuild 4 в проекте",
      2,
      { cause },
    );
  }
  ctx.signal.throwIfAborted();
  const runner = fileURLToPath(new URL("./runner.js", import.meta.url));
  const child = Bun.spawn(
    [process.execPath, "--no-env-file", runner, ...args],
    {
      cwd: ctx.root,
      env: {
        ...process.env,
        NODE_ENV: preview.mode,
        CHEF_STORYBOOK_SETTINGS: stringify(preview),
        STORYBOOK_DISABLE_TELEMETRY: "true",
      },
      stdin: preview.mode === "development" ? "pipe" : "ignore",
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  const terminate = () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
    }
  };
  ctx.signal.addEventListener("abort", terminate, { once: true });
  ctx.onDispose(async () => {
    ctx.signal.removeEventListener("abort", terminate);
    terminate();
    const timeout = setTimeout(() => child.kill("SIGKILL"), 1500);
    try {
      await child.exited;
    } finally {
      clearTimeout(timeout);
    }
  });
  const exited = child.exited.then((code) => {
    if (ctx.signal.aborted) {
      return;
    }
    if (code !== 0 || preview.mode === "development") {
      throw new ChefError(`Storybook завершил работу (код ${code})`, 1);
    }
  });
  return { exited };
}

async function probePreview(url: string, signal: AbortSignal) {
  let status: number | undefined;
  while (!signal.aborted) {
    const response = await fetch(url, {
      signal,
      proxy: false,
      redirect: "manual",
    }).catch(() => undefined);
    if (response) {
      await response.body?.cancel();
      if (response.ok) {
        return;
      }
      status = response.status;
    }
    await Bun.sleep(150);
  }
  const detail = status
    ? `Последний ответ HTTP ${status}`
    : "Нет ответа от сервера";
  throw new ChefError(`Storybook не отдал ${url} за 60 секунд. ${detail}`, 1);
}

export async function waitForPreview(
  child: ReturnType<typeof launch>,
  url: string,
) {
  const startup = new AbortController();
  const timer = setTimeout(() => startup.abort(), 60000);
  try {
    await Promise.race([probePreview(url, startup.signal), child.exited]);
  } finally {
    clearTimeout(timer);
    startup.abort();
  }
}
