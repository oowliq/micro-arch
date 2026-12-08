import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [
    starlight({
      title: "Micro Chef",
      description:
        "Подробное руководство по разработке, сборке и размещению микрофронтендов с Micro Chef.",
      locales: { root: { label: "Русский", lang: "ru" } },
      sidebar: [
        {
          label: "Начало работы",
          items: [{ autogenerate: { directory: "getting-started" } }],
        },
        {
          label: "Повседневная разработка",
          items: [{ autogenerate: { directory: "guides" } }],
        },
        {
          label: "Конфигурация и CLI",
          items: [{ autogenerate: { directory: "reference" } }],
        },
        {
          label: "Module Federation",
          items: [{ autogenerate: { directory: "federation" } }],
        },
        { label: "Сервер", items: [{ autogenerate: { directory: "server" } }] },
        {
          label: "Размещение",
          items: [{ autogenerate: { directory: "deployment" } }],
        },
        {
          label: "Устройство и жизненный цикл",
          items: [{ autogenerate: { directory: "concepts" } }],
        },
        {
          label: "Плагины и расширение",
          items: [{ autogenerate: { directory: "plugins" } }],
        },
        {
          label: "Эксплуатация",
          items: [{ autogenerate: { directory: "operations" } }],
        },
        {
          label: "Разработка Micro Chef",
          items: [{ autogenerate: { directory: "contributing" } }],
        },
      ],
    }),
  ],
});
