import { stringify } from "devalue";
import { ChefError } from "@micro-chef/core";
import type { PreviewSettings, StorybookContext } from "./settings";

const missingHook = "Проверьте rsbuildFinal: chefRsbuild в .storybook/main.ts";

export function launch(
  ctx: StorybookContext,
  preview: PreviewSettings,
  args: string[],
) {
  let cli: string;
  try {
    cli = Bun.resolveSync("storybook/internal/bin/dispatcher", ctx.root);
  } catch (cause) {
    throw new ChefError(
      "Установите storybook 11 и storybook-react-rsbuild 4 в проекте",
      2,
      { cause },
    );
  }
  ctx.signal.throwIfAborted();
  const ready = Promise.withResolvers<void>();
  let configured = false;
  const child = Bun.spawn(
    ["node", cli, ...args, "--disable-telemetry", "--loglevel", "warn"],
    {
      cwd: ctx.root,
      env: {
        ...process.env,
        NODE_ENV: preview.mode,
        CHEF_STORYBOOK_SETTINGS: stringify(preview),
      },
      serialization: "json",
      ipc(message) {
        if (message === "chef:storybook:ready") {
          configured = true;
          ready.resolve();
        }
      },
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
    if (!configured) {
      throw new ChefError(missingHook);
    }
  });
  return { ready: ready.promise, exited };
}

export async function waitForPreview(child: ReturnType<typeof launch>) {
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(
    () =>
      timeout.reject(
        new ChefError(
          `Storybook не запустился за 60 секунд. ${missingHook}`,
          1,
        ),
      ),
    60000,
  );
  try {
    await Promise.race([child.ready, child.exited, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}
