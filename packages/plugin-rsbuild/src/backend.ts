import { ArchError } from "@micro-arch/core";
import type { BuildContext, NativeValidator } from "./config.js";
import { prepareConfig } from "./compose-config.js";
import { validateOutputDirectory } from "./output.js";
export { composeConfig } from "./compose-config.js";

export async function createBackend(context: BuildContext) {
  const { config, nativeValidators } = await prepareConfig(context);
  const { createRsbuild } = await import("@rsbuild/core");
  const rsbuild = await createRsbuild({
    cwd: context.root,
    callerName: "micro-arch",
    config,
  });
  // Initialize native hooks before opening ports or writing assets, then check their result.
  const native = await rsbuild.initConfigs({
    action:
      context.command === "dev"
        ? "dev"
        : context.command === "preview"
          ? "preview"
          : "build",
  });
  const normalized = rsbuild.getNormalizedConfig();
  if (normalized.root !== context.root || normalized.mode !== config.mode) {
    throw new ArchError("Native hook changed protected root/mode");
  }
  if (normalized.server.strictPort !== true) {
    throw new ArchError("Native hook disabled strictPort");
  }
  for (const field of ["port", "host"] as const) {
    if (
      context.overrides[field] !== undefined &&
      normalized.server[field] !== context.overrides[field]
    ) {
      throw new ArchError(`Native hook changed CLI ${field}`);
    }
  }
  if (
    context.overrides["out-dir"] !== undefined &&
    native.some(
      (nativeConfig) => nativeConfig.output?.path !== context.config.output.dir,
    )
  ) {
    throw new ArchError("Native hook changed CLI out-dir");
  }
  const validateOutput: NativeValidator = (configs) => {
    for (const nativeConfig of configs) {
      if (!nativeConfig.output?.path) {
        throw new ArchError("Missing native output path");
      }
      validateOutputDirectory(
        context.root,
        nativeConfig.output.path,
        context.config.app.entry,
      );
      if (
        context.overrides["out-dir"] !== undefined &&
        nativeConfig.output.path !== context.config.output.dir
      ) {
        throw new ArchError("Native hook changed CLI out-dir");
      }
    }
  };
  validateOutput(native);
  // Register after native plugin setup, at the end of the compiler-creation hook phase.
  rsbuild.onBeforeCreateCompiler({
    order: "post",
    handler: ({ bundlerConfigs }) => {
      validateOutput(bundlerConfigs);
      for (const validate of nativeValidators) {
        validate(bundlerConfigs);
      }
    },
  });

  let close: (() => Promise<void>) | undefined;
  return {
    async build() {
      const result = await rsbuild.build();
      close = result.close;
    },
    async startDev() {
      const result = await rsbuild.startDevServer();
      close = () => result.server.close();
      return result;
    },
    async preview() {
      const result = await rsbuild.preview();
      close = () => result.server.close();
      return result;
    },
    async close() {
      const closeResource = close;
      close = undefined;
      await closeResource?.();
    },
  };
}
