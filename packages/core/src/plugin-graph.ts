import { ArchError } from "./errors.js";
import type { ArchPlugin } from "./plugin-types.js";

function indexPlugins(plugins: readonly ArchPlugin[]): Map<string, ArchPlugin> {
  const pluginsById = new Map<string, ArchPlugin>();

  for (const plugin of plugins) {
    if (
      !plugin ||
      typeof plugin.id !== "string" ||
      !plugin.id ||
      plugin.apiVersion !== 1 ||
      typeof plugin.setup !== "function"
    ) {
      throw new ArchError(
        `Некорректное описание плагина или apiVersion: ${plugin?.id}`,
      );
    }
    if (pluginsById.has(plugin.id)) {
      throw new ArchError(`Повторяющийся плагин: ${plugin.id}`);
    }
    for (const relationship of ["requires", "before", "after"] as const) {
      const references = plugin[relationship];
      if (
        references !== undefined &&
        (!Array.isArray(references) ||
          references.some((id) => typeof id !== "string"))
      ) {
        throw new ArchError(`Некорректное поле ${plugin.id}.${relationship}`);
      }
    }
    pluginsById.set(plugin.id, plugin);
  }
  return pluginsById;
}

/** Stable topological ordering: unrelated plugins retain their configuration order. */
export function resolvePlugins(
  plugins: readonly ArchPlugin[],
): readonly ArchPlugin[] {
  const pluginsById = indexPlugins(plugins);
  const dependencies = new Map<string, Set<string>>();
  for (const plugin of plugins) {
    dependencies.set(plugin.id, new Set());
  }

  for (const plugin of plugins) {
    const requiredBefore = dependencies.get(plugin.id);
    for (const dependencyId of plugin.requires ?? []) {
      if (!pluginsById.has(dependencyId)) {
        throw new ArchError(
          `Плагину ${plugin.id} требуется отсутствующий плагин ${dependencyId}`,
        );
      }
      requiredBefore?.add(dependencyId);
    }
    for (const dependencyId of plugin.after ?? []) {
      if (pluginsById.has(dependencyId)) {
        requiredBefore?.add(dependencyId);
      }
    }
    for (const successorId of plugin.before ?? []) {
      dependencies.get(successorId)?.add(plugin.id);
    }
  }

  const orderedPlugins: ArchPlugin[] = [];
  const registeredIds = new Set<string>();
  while (orderedPlugins.length < plugins.length) {
    const nextPlugin = plugins.find((plugin) => {
      const requiredBefore = dependencies.get(plugin.id) ?? new Set<string>();
      return (
        !registeredIds.has(plugin.id) &&
        [...requiredBefore].every((dependencyId) =>
          registeredIds.has(dependencyId),
        )
      );
    });
    if (!nextPlugin) {
      const unresolvedIds = plugins
        .filter((plugin) => !registeredIds.has(plugin.id))
        .map((plugin) => plugin.id);
      throw new ArchError(
        `Циклическая зависимость плагинов: ${unresolvedIds.join(" → ")}`,
      );
    }
    registeredIds.add(nextPlugin.id);
    orderedPlugins.push(nextPlugin);
  }
  return orderedPlugins;
}
