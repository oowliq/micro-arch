import { ArchError, type OptionDefinitions, type Options } from '@micro-arch/core';
export function parseCommandOptions<const D extends OptionDefinitions>(
  args: readonly string[],
  defs: D,
): Options<D> {
  const result: Record<string, unknown> = {};
  const seen = new Set<string>();
  for (const [key, d] of Object.entries(defs)) if (d.default !== undefined) result[key] = d.default;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith('--')) throw new ArchError(`Unexpected argument: ${arg}`);
    const split = arg.indexOf('=');
    let key = arg.slice(2, split < 0 ? undefined : split);
    let value = split < 0 ? undefined : arg.slice(split + 1);
    let negative = false;
    if (key.startsWith('no-') && !defs[key]) {
      negative = true;
      key = key.slice(3);
    }
    const d = Object.hasOwn(defs, key) ? defs[key] : undefined;
    if (!d) throw new ArchError(`Unknown option --${key}`);
    if (seen.has(key)) throw new ArchError(`Duplicate option --${key}`);
    seen.add(key);
    if (negative && d.type !== 'boolean')
      throw new ArchError(`--no-${key} requires a boolean option`);
    if (d.type === 'boolean') {
      if (negative && value !== undefined) throw new ArchError(`Invalid --no-${key}`);
      if (value !== undefined && !['true', 'false'].includes(value))
        throw new ArchError(`Invalid boolean --${key}`);
      result[key] = negative ? false : value !== 'false';
    } else {
      if (value === undefined) {
        value = args[++i];
        if (value === undefined || value.startsWith('--'))
          throw new ArchError(`Missing value --${key}`);
      }
      if (d.type === 'number') {
        if (!value.trim() || !Number.isFinite(Number(value)))
          throw new ArchError(`Invalid number --${key}`);
        result[key] = Number(value);
      } else result[key] = value;
    }
  }
  for (const [key, d] of Object.entries(defs))
    if (d.required && result[key] === undefined) throw new ArchError(`Required option --${key}`);
  return Object.freeze(result) as Options<D>;
}
