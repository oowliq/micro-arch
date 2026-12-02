# Rsdoctor для production-сборки

Пользователь запросил Rsdoctor и выбрал поддержку только `build`.

## Контракт

`chef build --rsdoctor` включает анализ клиентской Rspack-сборки стандартного
backend. Без флага, при false, в dev, preview и help библиотека не загружается.
Флаг не добавляет поля в ChefConfig или контракты Core.

Решение исполнителя: Rsdoctor 2.0.4, ленивый импорт из `@rsdoctor/core`,
brief HTML в `<root>/.rsdoctor/rsdoctor-report.html`. Каталог отдельно от
обычного dist и исключён из Git. Отчёт не включает просмотр исходного кода;
серверная Bun-сборка не профилируется. Rsbuild logger выводит путь к отчёту.

## Подход

Плагин backend добавляется после пользовательской композиции через native
modifyRspackConfig, сохраняя пользовательские tools и плагины.
Отдельный Chef-пакет для одного opt-in флага и обязательная ручная установка
Rsdoctor в каждом приложении не нужны. Постоянное включение анализа добавило
бы накладные расходы обычным сборкам.

`disableClientServer: true` запрещает автоматическое открытие отчёта и
обеспечивает завершение SDK. В Rsdoctor 2.0.4 внутренний сервер всё равно
временно стартует при bootstrap и закрывается после записи отчёта;
это не режим работы в окружении с полностью запрещёнными локальными сокетами.

## Проверки

Реальный CLI: обычная сборка и false без отчёта; opt-in с MF и --out-dir,
путь с пробелами, существующие server/assets, завершение процесса;
build help и отказ флага в dev/preview. Общий pnpm check и отдельное
упрощение реализации. Проверка Windows остаётся за Windows CI.

Документация проверена через Context7: [Rsdoctor output](https://github.com/web-infra-dev/rsdoctor/blob/main/packages/document/docs/en/config/options/output.mdx).
