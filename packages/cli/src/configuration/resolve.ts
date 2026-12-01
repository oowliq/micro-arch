import { resolve } from "node:path";
import type { ConfigContext } from "@micro-arch/core";
import { validateOutputDirectory } from "@micro-arch/plugin-rsbuild";
import { parseConfig } from "./validation.js";
import type { ArchConfig, ResolvedArchConfig } from "./types.js";

function freezeConfiguration<Value>(value: Value): Value {
  if (value !== null && typeof value === "object") {
    for (const nestedValue of Object.values(value)) {
      freezeConfiguration(nestedValue);
    }
    Object.freeze(value);
  }

  return value;
}

function applyCommandOverrides(
  input: ArchConfig,
  overrides: Readonly<Record<string, unknown>>,
): unknown {
  return {
    ...input,
    server: {
      ...input.server,
      ...(overrides.port === undefined ? {} : { port: overrides.port }),
      ...(overrides.host === undefined ? {} : { host: overrides.host }),
    },
    output: {
      ...input.output,
      ...(overrides["out-dir"] === undefined
        ? {}
        : { dir: overrides["out-dir"] }),
    },
  };
}

export function resolveArchConfig(
  input: ArchConfig,
  overrides: Readonly<Record<string, unknown>>,
  context: ConfigContext,
): ResolvedArchConfig {
  const configuration = parseConfig(applyCommandOverrides(input, overrides));
  const entryPath = resolve(context.root, configuration.app.entry);
  const outputDirectory = resolve(context.root, configuration.output.dir);

  validateOutputDirectory(context.root, outputDirectory, entryPath);

  // Plugin instances intentionally do not become part of the immutable command config.
  return freezeConfiguration({
    basePath: configuration.basePath,
    backends: configuration.backends,
    app: { ...configuration.app, entry: entryPath },
    server: configuration.server,
    output: {
      ...configuration.output,
      dir: outputDirectory,
      assetPrefix: configuration.output.assetPrefix ?? "auto",
    },
    federation: configuration.federation,
    rsbuild: configuration.rsbuild,
  });
}
