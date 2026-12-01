#!/usr/bin/env -S bun --no-env-file
// Keep the launcher present before the first workspace build so pnpm detects Bun.
import "../dist/bin.js";
