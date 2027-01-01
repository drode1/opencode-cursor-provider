# Cursor Provider для OpenCode

<p align="center">
  <a href="README.md">English</a> |
  <a href="README_RU.md">Русский</a>
</p>

> **Дисклеймер.** Это независимый плагин. Он не связан с проектом OpenCode и компаниями Anomaly и Cursor, не одобрен и не поддерживается ими. См. также [DISCLAIMER.md](DISCLAIMER.md).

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

Это форк [oakimov/cursor-opencode-provider](https://github.com/oakimov/cursor-opencode-provider). Он устанавливается из Git по SSH и не публикуется в npm: пакет `cursor-opencode-provider` там принадлежит исходному проекту, изменений форка в нём нет. Архив каждого выпуска лежит в [GitHub Releases](https://github.com/drode1/opencode-cursor-provider/releases). Укажите тег релиза в спецификации:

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

| Хост | Как войти |
| --- | --- |
| **OpenCode 1.x** | `opencode auth login` → **cursor** |
| **OpenCode 2.x** | `/connect` → **Cursor** (переменная `CURSOR_API_KEY` тоже подходит) |

Дальше войдите через браузер (PKCE) или вставьте ключ со страницы [Cursor API Keys](https://cursor.com/dashboard/api): старый (`crsr_…`) или с отдельными правами (`grok_…`). Ключу с отдельными правами нужно разрешение [Sign in to the Cursor CLI and SDK](https://docs.grok.com/build/agents-window/security/api-keys#permissions).

После входа список моделей сохраняется в `cursor-models.json` в кэше хоста, а снимки разговоров в `cursor-conversations/`, по файлу на сессию. Снимки хранятся 24 часа, срок меняет [`CURSOR_PROVIDER_CACHE_TTL_MS`](#переменные-окружения). При запуске и перезагрузке список моделей проверяется заново. Если обновить его не удалось, остаётся последний рабочий.

### Где лежат файлы

| Что | Путь по умолчанию в OpenCode |
| --- | --- |
| Модели и снимки разговоров | `~/.cache/opencode/` |
| Расход Cursor: файл на аккаунт, без токена, и переключатель показа | `~/.cache/opencode/cursor-usage/` |
| Данные проекта (`agent-tools`, терминалы и другое) | `~/.cache/opencode/projects/<slug>/` |
| Вход (`auth.json`) | `~/.local/share/opencode/` или `$XDG_DATA_HOME/opencode/` |
| Настройки | `~/.config/opencode/` |

## Выбор модели

```bash
opencode run --model cursor/composer-2.5 "Привет от OpenCode"
```

### Варианты

Параметры Cursor (effort, thinking, fast, размер контекста) показаны как варианты модели OpenCode. В TUI их переключает `variant_cycle`, по умолчанию `ctrl+t`.

Имя варианта содержит только отличие от имени модели: `High`, `No Thinking Low`, `High 500k`. Вариант без отличий называется `Standard`. Вариант, сохранённый под старым полным именем, нужно выбрать заново: оба хоста отклонят запрос, а не запустят другой вариант.

Если Cursor добавил модели новый параметр, старый выбор работает, только пока это не может увеличить расход. В остальных случаях провайдер просит выбрать вариант снова.

### Длинный контекст и Fast

Для длинного контекста есть отдельная модель `<id>-1m` (или, например, `grok-4.7-500k`) со своим лимитом и своими вариантами. Вывод ограничен 128000 токенами у моделей 1M и 32000 у обычных. Режим Fast вынесен в `<id>-fast` и `<id>-1m-fast`.

### Изображения и режим Max

Изображения принимают только модели, которые прошли живую проверку, их список в [`src/image-input-data.ts`](src/image-input-data.ts). Исходные картинки, PDF и видео в OpenCode 2.x [включаются отдельно](docs/opencode-2.md#original-images-pdfs-and-videos).

Созданные картинки сохраняет `cursor_image_save` с разрешения хоста. Если две разные картинки пишутся в один файл, первая остаётся на месте, а для второй плагин просит разрешение на путь с суффиксом.

Режим Max следует пометкам Cursor у вариантов или `providerOptions.cursor.maxMode`. Отдельного переключателя в OpenCode нет.

### Сжатие контекста

Если контекст сжимает модель Cursor, OpenCode использует собственную команду Cursor `summarize_action`. OpenCode 2.x по умолчанию берёт модель из `agents.compaction.model`. Чтобы сессии Cursor сжимались в Cursor, а остальные выбранной моделью, задайте [`CURSOR_OPENCODE2_NATIVE_COMPACTION=1`](docs/opencode-2.md#compaction-with-another-provider) до запуска OpenCode.

### Заметки о ходе работы

Короткая заметка модели о ходе работы видна как обычный текст, даже если рассуждения скрыты. Если модель её не пометила, провайдер определяет заметку по порядку блоков и иногда принимает за неё сводку рассуждений.

### Перегрузка Cursor

Когда Cursor перегружен, провайдер повторяет запрос с теми же паузами, что и Cursor CLI: до трёх повторов, пауза не больше 30 секунд. Всё это время чат молчит, затем показывает ошибку `capacity_limit`. Остановка прерывает ожидание.

## Переменные окружения

| Переменная | Что делает |
| --- | --- |
| `CURSOR_WEBSITE_URL` | Адрес входа OAuth, по умолчанию `https://cursor.com`. OpenCode 2.x отправляет сюда и cookie сессии, если у аккаунта нет данных о расходе по плану. Указывайте только доверенный HTTPS-адрес |
| `CURSOR_API_BASE_URL` | Вход, модели и `GetServerConfig`, по умолчанию `https://api2.cursor.sh` |
| `CURSOR_GET_SERVER_CONFIG_TELEMETRY` | `1` включает телеметрию в `GetServerConfig` |
| `HTTPS_PROXY`, `NO_PROXY` | Прокси HTTP CONNECT и адреса в обход него |
| `CURSOR_ENDLESS_RETRIES` | `1` снимает ограничение числа повторов, защитные остановки остаются |
| `CURSOR_PROGRESS_CONTINUATION` | `0` отключает дополнительный запрос после незаконченной заметки |
| `CURSOR_PROVIDER_DEBUG` | `1` пишет журнал протокола, `2` пишет каждый кадр |
| `CURSOR_PROVIDER_RECOVERY_DEBUG` | Пишет только сведения о восстановлении |
| `CURSOR_PROVIDER_DEBUG_FILE` | Путь к журналу |
| `CURSOR_PROVIDER_DEBUG_LOG_MODE` | `trim` (по умолчанию) или `rotate`, см. [ротацию](docs/cache-log-runbook.md#numbered-rotation) |
| `CURSOR_PROVIDER_DEBUG_ROTATE_MAX_BYTES` | Размер для ротации, по умолчанию 50 МиБ |
| `CURSOR_PROVIDER_DEBUG_ROTATE_BACKUPS` | Сколько архивов хранить, от 1 до 100, по умолчанию 5 |
| `CURSOR_PROVIDER_CACHE_TTL_MS` | Срок хранения снимков, по умолчанию `86400000`. У всех процессов с общим кэшем он должен совпадать |
| `CURSOR_AGENT_TRANSCRIPTS_FOLDER` | Существующий каталог с записями прошлых чатов |
| `CURSOR_USAGE_UI` | OpenCode 2.x: `0` скрывает расход Cursor, `1` (по умолчанию) показывает. Переключает и `/cursor-usage` |
| `CURSOR_OPENCODE2_DEV_ENTRY` | Полный путь к собранной точке входа для локальной разработки 2.x |
| `CURSOR_OPENCODE2_USE_LOCAL_DIST` | `0` запрещает локальной сборке 2.x подставлять свой `dist/index.js` |
| `CURSOR_OPENCODE2_NATIVE_COMPACTION` | `1` оставляет сжатие сессий Cursor в Cursor |
| `CURSOR_OPENCODE2_TODOS` | `1` добавляет `todowrite` и `todoread` с хранением в памяти |
| `XDG_CACHE_HOME`, `XDG_DATA_HOME` | Корни кэша и данных входа OpenCode |

## Если что-то не работает

| Что видно | Что попробовать |
| --- | --- |
| Обрывы связи, сбой после сна | `CURSOR_PROVIDER_RECOVERY_DEBUG=1`, затем найдите в журнале `recovery:` |
| Ошибка 401 посреди сессии | Вход и ключи продлеваются сами. Если их отклонили, войдите снова |
| Отказ по содержанию похож на ошибку входа | Повторный вход не поможет: модель отказалась отвечать на это сообщение |
| Локальная сборка 2.x загружает пакет из npm | Пересоберите её, уберите `CURSOR_OPENCODE2_USE_LOCAL_DIST` и перезапустите OpenCode или задайте `CURSOR_OPENCODE2_DEV_ENTRY` |
| Пустой ответ с HTTP 200 | `CURSOR_PROVIDER_DEBUG=1` |

## Ограничения

- После незаконченной заметки провайдер может один раз сам продолжить запрос. Отключает это `CURSOR_PROGRESS_CONTINUATION=0`.
- У Auto нет цены, если она зависит от выбранной модели. У остальных моделей указаны опубликованные цены Cursor.
- Связь с разговором переживает перезапуск благодаря снимкам. Если снимок не сохранился, прежний для этой сессии больше не используется.
- PDF и видео работают только [в OpenCode 2.x](docs/opencode-2.md#original-images-pdfs-and-videos), отдельное аудио не поддерживается. Картинки из результатов инструментов ограничены 20 МиБ на продолжение.

## Разработка и проверки

```bash
bun install
bun run build
bun run typecheck
bun test
bun run test:node-http2
```

Устройство провайдера, использование из кода и список экспортов описаны в [README.md](README.md), остальные документы перечислены в [docs/README.md](docs/README.md). Модель доверия и способ сообщить об уязвимости: [SECURITY.md](SECURITY.md).

## Лицензия

MIT, см. [LICENSE](LICENSE). Проект основан на [cursor-opencode-provider](https://github.com/oakimov/cursor-opencode-provider) автора Oleksiy Akimov, уведомление об авторских правах сохранено в лицензии.
