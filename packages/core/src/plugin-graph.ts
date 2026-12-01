import { ChefError } from "./errors";
import type { ChefPlugin } from "./plugin-types";

interface PluginNode {
  plugin: ChefPlugin;
  dependencies: Set<string>;
}

function indexPlugins(plugins: readonly ChefPlugin[]): Map<string, PluginNode> {
  const pluginsById = new Map<string, PluginNode>();

  for (const plugin of plugins) {
    if (
      !plugin ||
      typeof plugin.id !== "string" ||
      !plugin.id ||
      plugin.apiVersion !== 1 ||
      typeof plugin.setup !== "function"
    ) {
      throw new ChefError(
        `Некорректное описание плагина или apiVersion: ${plugin?.id}`,
      );
    }

    if (pluginsById.has(plugin.id)) {
      throw new ChefError(`Повторяющийся плагин: ${plugin.id}`);
    }

    for (const relationship of ["requires", "before", "after"] as const) {
      const references = plugin[relationship];

      if (
        references !== undefined &&
        (!Array.isArray(references) ||
          references.some((id) => typeof id !== "string"))
      ) {
        throw new ChefError(`Некорректное поле ${plugin.id}.${relationship}`);
      }
    }

    pluginsById.set(plugin.id, { plugin, dependencies: new Set() });
  }

  return pluginsById;
}

/** Stable topological ordering: unrelated plugins retain their configuration order. */
export function resolvePlugins(
  plugins: readonly ChefPlugin[],
): readonly ChefPlugin[] {
  const pluginsById = indexPlugins(plugins);

  for (const { plugin, dependencies } of pluginsById.values()) {
    for (const dependencyId of plugin.requires ?? []) {
      if (!pluginsById.has(dependencyId)) {
        throw new ChefError(
          `Плагину ${plugin.id} требуется отсутствующий плагин ${dependencyId}`,
        );
      }

      dependencies.add(dependencyId);
    }

    for (const dependencyId of plugin.after ?? []) {
      if (pluginsById.has(dependencyId)) {
        dependencies.add(dependencyId);
      }
    }

    for (const successorId of plugin.before ?? []) {
      pluginsById.get(successorId)?.dependencies.add(plugin.id);
    }
  }

  const orderedPlugins: ChefPlugin[] = [];
  const pending = [...pluginsById.values()];

  while (pending.length > 0) {
    const nextPlugin = pending.find(
      ({ dependencies }) => dependencies.size === 0,
    );

    if (!nextPlugin) {
      const unresolvedIds = pending.map(({ plugin }) => plugin.id);

      throw new ChefError(
        `Циклическая зависимость плагинов: ${unresolvedIds.join(" → ")}`,
      );
    }

    orderedPlugins.push(nextPlugin.plugin);
    pending.splice(pending.indexOf(nextPlugin), 1);

    for (const { dependencies } of pending) {
      dependencies.delete(nextPlugin.plugin.id);
    }
  }

  return orderedPlugins;
}
