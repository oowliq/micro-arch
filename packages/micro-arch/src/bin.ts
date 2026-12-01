#!/usr/bin/env -S bun --no-env-file
import { runCli } from '@micro-arch/cli';
import { validateConfig, resolveArchConfig } from './config.js';
import { createDefaultPreset } from './preset.js';
process.exitCode = await runCli(process.argv.slice(2), {
  version: '0.1.0',
  validate: validateConfig,
  resolve: resolveArchConfig,
  preset: createDefaultPreset,
});
