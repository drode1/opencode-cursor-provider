# cursor-opencode-provider

Провайдер и плагин OpenCode для моделей Cursor. Он подключается к протоколу Cursor Connect-RPC и позволяет использовать подписку Cursor из OpenCode.

Поддерживаются OpenCode 1.x и 2.x. Для других coding agents используется слой совместимости [OCP](https://github.com/oakimov/opencode-plugin-compat).

## Как это выглядит

Снимки сделаны на демо-данных. Список моделей в OpenCode 2.x:

![Модели Cursor в списке моделей OpenCode 2.x, выбрана Composer 2.5](docs/screenshots/cursor-models.png)

Плашка расхода Cursor в OpenCode Desktop:

![Расход Cursor в OpenCode Desktop: сколько осталось от каждого лимита, когда он сбросится, и недавние траты](docs/screenshots/cursor-usage.png)

## Возможности

- вход через браузерный OAuth PKCE или API-ключ Cursor;
- обнаружение моделей и локальный кэш каталога;
- потоковые запросы, инструменты и восстановление после сбоев;
- варианты моделей Cursor, включая Fast и длинный контекст;
- нативное сжатие контекста Cursor;
- отображение лимитов и расхода Cursor в OpenCode 2.x;
- поддержка изображений только для моделей, проверенных live-пробой.

## Требования

- для плашки расхода Cursor: OpenCode Desktop 2.6.7 или новее (контракт GUI 1.23);
- [Bun](https://bun.sh) 1.5 или новее для разработки и тестов;
- Rust 1.100.1 с `rustfmt` и `clippy` для сборки из исходников; в релизных пакетах уже есть бинарник sidecar для платформы;
- последняя версия [OpenCode](https://opencode.ai) 1.x или 2.x (2.x проверена на 2.7.0) или хост через [OCP](https://github.com/oakimov/opencode-plugin-compat);
- активная подписка Cursor с доступом к API.

## Установка

Инструкции для хостов:

- [OpenCode 1.x](docs/opencode-1.md);
- [OpenCode 2.x](docs/opencode-2.md).

Не загружайте entrypoint для OpenCode 1.x и OpenCode 2.x одновременно.

Плагин устанавливается из Git по SSH. Укажите тег релиза в спецификации:

Для OpenCode 1.x в `opencode.json`:

```json
{
  "plugin": ["git+ssh://git@github.com/drode1/opencode-cursor-provider.git#v0.11.103"]
}
```

Для OpenCode 2.x в `plugins`:

```json
{
  "plugins": ["git+ssh://git@github.com/drode1/opencode-cursor-provider.git#v0.11.103"]
}
```

Чтобы обновиться или откатиться, смените тег на нужный релизный (например, `#v0.11.102`) и перезапустите OpenCode. Не удаляйте каталог плагина вручную: версионная ссылка выбирает нужную сборку.

OpenCode Desktop попросит разрешить плагин и его право `server-rpc`, оно нужно плашке расхода. Он спросит ещё раз, когда обновление изменит файлы плагина для Desktop. См. [лимиты расхода](docs/opencode-2.md#usage-limits).

## Вход

В OpenCode 1.x выполните:

```text
opencode auth login
```

В OpenCode 2.x откройте `/connect` и выберите **Cursor**. Также поддерживается переменная `CURSOR_API_KEY`.

После входа модели появляются в каталоге Cursor. Выбрать модель можно так:

```bash
opencode run --model cursor/composer-2.5 "Привет от OpenCode"
```

## Разработка и проверки

```bash
bun install
bun run build
bun run typecheck
bun test
bun run test:node-http2
```

Когда Cursor перегружен, провайдер повторяет запрос с теми же паузами, что и Cursor CLI: до трёх повторов, пауза не больше 30 секунд. Всё это время чат молчит, затем показывает ошибку `capacity_limit`. Остановка прерывает ожидание.

Подробная документация находится в [README.md](README.md) и [индексе документов](docs/README.md).

## Лицензия

MIT.
