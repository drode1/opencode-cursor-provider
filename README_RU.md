# cursor-opencode-provider

Провайдер и плагин OpenCode для моделей Cursor. Он подключается к протоколу Cursor Connect-RPC и позволяет использовать подписку Cursor из OpenCode.

Поддерживаются OpenCode 1.x и 2.x. Для других coding agents используется слой совместимости [OCP](https://github.com/oakimov/opencode-plugin-compat).

## Возможности

- вход через браузерный OAuth PKCE или API-ключ Cursor;
- обнаружение моделей и локальный кэш каталога;
- потоковые запросы, инструменты и восстановление после сбоев;
- варианты моделей Cursor, включая Fast и длинный контекст;
- нативное сжатие контекста Cursor;
- отображение лимитов и расхода Cursor в OpenCode 2.x;
- поддержка изображений только для моделей, проверенных live-пробой.

## Требования

- [Bun](https://bun.sh) для разработки и тестов;
- [OpenCode](https://opencode.ai);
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
  "plugin": ["git+ssh://git@github.com/drode1/opencode-cursor-provider.git#v0.11.101"]
}
```

Для OpenCode 2.x в `plugins`:

```json
{
  "plugins": ["git+ssh://git@github.com/drode1/opencode-cursor-provider.git#v0.11.101"]
}
```

Чтобы обновиться или откатиться, смените тег на нужный релизный (например, `#v0.11.100`) и перезапустите OpenCode. Не удаляйте каталог плагина вручную: версионная ссылка выбирает нужную сборку.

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

Подробная документация находится в [README.md](README.md) и [индексе документов](docs/README.md).

## Лицензия

MIT.
