import { ArchError } from './errors.js';
import { globalFlags, type CommandDefinition, type OptionDefinitions } from './commands.js';
import type { ExtensionPoint, Contributor } from './extensions.js';
import type { Hook, HookName } from './hooks.js';
export interface PluginAPI {
  commands: {
    register<const D extends OptionDefinitions, T = unknown>(
      command: CommandDefinition<D, T>,
    ): void;
  };
  extensions: {
    contribute<T, C>(point: ExtensionPoint<T, C>, contributor: Contributor<T, C>): void;
  };
  hooks: { register(name: HookName, hook: Hook): void };
}
export interface ArchPlugin {
  id: string;
  apiVersion: 1;
  requires?: readonly string[];
  before?: readonly string[];
  after?: readonly string[];
  setup(api: PluginAPI): void;
}
export const definePlugin = (plugin: ArchPlugin): ArchPlugin => plugin;
export function resolvePlugins(plugins: readonly ArchPlugin[]): readonly ArchPlugin[] {
  const map = new Map<string, ArchPlugin>();
  for (const p of plugins) {
    if (
      !p ||
      typeof p.id !== 'string' ||
      !p.id ||
      p.apiVersion !== 1 ||
      typeof p.setup !== 'function'
    )
      throw new ArchError(`Invalid plugin metadata / apiVersion: ${p?.id}`);
    if (map.has(p.id)) throw new ArchError(`Duplicate plugin: ${p.id}`);
    for (const key of ['requires', 'before', 'after'] as const)
      if (
        p[key] !== undefined &&
        (!Array.isArray(p[key]) || p[key]!.some((x) => typeof x !== 'string'))
      )
        throw new ArchError(`Invalid ${p.id}.${key}`);
    map.set(p.id, p);
  }
  const edges = new Map(plugins.map((p) => [p.id, new Set<string>()]));
  for (const p of plugins) {
    for (const id of p.requires ?? []) {
      if (!map.has(id)) throw new ArchError(`${p.id} requires missing plugin ${id}`);
      edges.get(p.id)!.add(id);
    }
    for (const id of p.after ?? []) if (map.has(id)) edges.get(p.id)!.add(id);
    for (const id of p.before ?? []) if (map.has(id)) edges.get(id)!.add(p.id);
  }
  const result: ArchPlugin[] = [];
  const done = new Set<string>();
  while (result.length < plugins.length) {
    const next = plugins.find(
      (p) => !done.has(p.id) && [...edges.get(p.id)!].every((id) => done.has(id)),
    );
    if (!next)
      throw new ArchError(
        `Plugin dependency cycle: ${plugins
          .filter((p) => !done.has(p.id))
          .map((p) => p.id)
          .join(' → ')}`,
      );
    done.add(next.id);
    result.push(next);
  }
  return result;
}
export function createRegistry() {
  let sealed = false;
  const commands = new Map<string, { owner: string; definition: CommandDefinition }>();
  const contributions = new Map<string, Array<{ owner: string; run: Contributor<any, any> }>>();
  const hooks: Record<HookName, Hook[]> = {
    beforeCommand: [],
    afterCommand: [],
    onCommandError: [],
  };
  const check = () => {
    if (sealed) throw new ArchError('Plugin registration is closed');
  };
  return {
    commands,
    hooks,
    api(owner: string): PluginAPI {
      return {
        commands: {
          register(def) {
            check();
            const names = [def.name, ...(def.aliases ?? [])];
            for (const name of names) {
              if (!/^[a-z][a-z0-9:-]*$/.test(name) || ['help', 'version'].includes(name))
                throw new ArchError(`Invalid command ${name} (${owner})`);
              if (['build', 'dev', 'preview'].includes(name) && owner !== 'arch:rsbuild')
                throw new ArchError(`Reserved command ${name} (${owner})`);
              const previous = commands.get(name);
              if (previous)
                throw new ArchError(`Command ${name} conflicts: ${previous.owner} and ${owner}`);
            }
            if (new Set(names).size !== names.length)
              throw new ArchError(`Duplicate alias (${owner})`);
            for (const [name, opt] of Object.entries(def.options)) {
              if (globalFlags.has(name) || !/^[a-z][a-z0-9-]*$/.test(name))
                throw new ArchError(`Reserved/invalid option ${name} (${owner})`);
              if (
                !['boolean', 'string', 'number'].includes(opt.type) ||
                (opt.default !== undefined && typeof opt.default !== opt.type)
              )
                throw new ArchError(`Invalid option ${name} (${owner})`);
            }
            const definition = Object.freeze({
              ...def,
              options: Object.freeze(
                Object.fromEntries(
                  Object.entries(def.options).map(([k, v]) => [k, Object.freeze({ ...v })]),
                ),
              ),
            }) as unknown as CommandDefinition;
            for (const name of names) commands.set(name, { owner, definition });
          },
        },
        extensions: {
          contribute(point, run) {
            check();
            const list = contributions.get(point.id) ?? [];
            list.push({ owner, run });
            contributions.set(point.id, list);
          },
        },
        hooks: {
          register(name, hook) {
            check();
            hooks[name].push(hook);
          },
        },
      };
    },
    seal() {
      sealed = true;
    },
    async apply<T, C>(point: ExtensionPoint<T, C>, value: T, context: C): Promise<T> {
      for (const item of contributions.get(point.id) ?? []) {
        try {
          value = await item.run(value, context);
        } catch (cause) {
          throw new ArchError(`Extension ${point.id} failed (${item.owner})`, 1, { cause });
        }
      }
      return value;
    },
  };
}
export type Registry = ReturnType<typeof createRegistry>;
