import { parseCommandOptions } from './options.js';
const globals = {
  root: { type: 'string' },
  config: { type: 'string' },
  mode: { type: 'string' },
  help: { type: 'boolean' },
  version: { type: 'boolean' },
  debug: { type: 'boolean' },
  project: { type: 'boolean' },
} as const;
export function bootstrap(argv: readonly string[]) {
  const globalArgs: string[] = [];
  const remaining: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    let token = argv[i]!;
    if (token === '-h') token = '--help';
    if (token === '-v') token = '--version';
    const key = token.slice(2).split('=')[0]!;
    if (token.startsWith('--') && Object.hasOwn(globals, key)) {
      globalArgs.push(token);
      if (globals[key as keyof typeof globals].type === 'string' && !token.includes('=')) {
        if (argv[i + 1] !== undefined) globalArgs.push(argv[++i]!);
      }
    } else remaining.push(token);
  }
  return {
    globals: parseCommandOptions(globalArgs, globals),
    command: remaining[0],
    args: remaining.slice(1),
  };
}
