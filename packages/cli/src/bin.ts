#!/usr/bin/env -S bun --no-env-file
import { runCli } from "./application/run";
import { validateConfig, resolveArchConfig } from "./config";
import { resolveProjectPlugins } from "./preset";

process.exitCode = await runCli(process.argv.slice(2), {
  version: "0.1.0",
  validate: validateConfig,
  resolve: resolveArchConfig,
  preset: resolveProjectPlugins,
});
