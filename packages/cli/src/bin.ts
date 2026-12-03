#!/usr/bin/env -S bun --no-env-file
import { version } from "../package.json";
import { runCli } from "./application/run";
import { resolveChefConfig } from "./config";
import { prepareChefConfig } from "./configuration/transform";
import { resolveProjectPlugins } from "./preset";

process.exitCode = await runCli(process.argv.slice(2), {
  version,
  prepare: prepareChefConfig,
  resolve: resolveChefConfig,
  plugins: resolveProjectPlugins,
});
