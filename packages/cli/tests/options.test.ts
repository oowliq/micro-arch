import { test, expect } from 'bun:test';
import { parseCommandOptions } from '../src/options';
const defs = {
  port: { type: 'number' },
  verbose: { type: 'boolean', default: false },
  name: { type: 'string', required: true },
} as const;
test('parses typed values and boolean negation', () => {
  expect(parseCommandOptions(['--port=4000', '--name', 'foo', '--verbose'], defs)).toEqual({
    port: 4000,
    name: 'foo',
    verbose: true,
  });
  expect(parseCommandOptions(['--name=x', '--no-verbose'], defs).verbose).toBe(false);
});
test('rejects unknown missing invalid duplicated and positional options', () => {
  for (const args of [
    [],
    ['--name'],
    ['--name=x', '--port=no'],
    ['--name=x', '--port=Infinity'],
    ['--name=x', '--verbose=maybe'],
    ['--name=x', '--unknown'],
    ['--name=x', 'positional'],
    ['--name=x', '--name=y'],
  ])
    expect(() => parseCommandOptions(args, defs)).toThrow();
});
