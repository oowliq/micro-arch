import { extensionPoint } from '@micro-arch/core';
import type { RsbuildConfig, BuildContext } from './config.js';
export const rsbuildConfigPoint = extensionPoint<RsbuildConfig, BuildContext>(
  'arch:rsbuild:config',
);
