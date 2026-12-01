import type { CommandDefinition } from '@micro-arch/core';
export function projectHelp(commands: Iterable<{ definition: CommandDefinition }>) {
  return [...new Set([...commands].map((c) => c.definition))]
    .map((d) => `  ${d.name.padEnd(16)} ${d.description}`)
    .join('\n');
}
export function commandHelp(d: CommandDefinition) {
  return `${d.name} — ${d.description}\n${Object.entries(d.options)
    .map(([k, v]) => `  --${k} (${v.type}) ${v.description ?? ''}`)
    .join('\n')}\nGlobal: --root --config --mode --help --debug`;
}
export const globalHelp =
  'Micro Arch\n\n  build     Build production assets\n  dev       Start development server\n  preview   Preview existing build\n\nGlobal: --root --config --mode --help --version --debug\nUse arch help --project for plugin commands (executes project config).\nConfig changes require restarting Arch.';
