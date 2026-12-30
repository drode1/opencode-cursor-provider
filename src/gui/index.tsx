/**
 * OpenCode 2.6.7+ desktop app entry (`./gui-experimental`, Psychoscript
 * `plugin.toml` + `init.js`, contract 1.23): the Cursor account's usage as a
 * composer pill on a session using a Cursor model, the pill text the TUI
 * footer's lanes, and CodexBar's cards and cost grid in the pill's popover.
 * Data comes from the server plugin's `cursor.usage` RPC (`server-rpc`
 * capability) and live `rpc.cursor.usage.changed` events.
 *
 * The desktop app evaluates one CommonJS bundle (`dist/gui-experimental/init.js`)
 * that requires only the host's virtual `@opencode/plugin` module; JSX calls the
 * host's global `__rune_jsx` factory. `/cursor-usage` flips the server's display switch (`usage-ui.ts`),
 * which the TUI follows too; the app's own switch in Settings › Extensions ›
 * Plugins unloads this plugin.
 */

import plugin, {
  type DesktopComposerPillView,
  type DesktopI18nService,
  type DesktopWindowContext,
} from "@opencode/plugin"
import { CURSOR_PROVIDER_ID } from "../shared.js"
import type { UsageState } from "../usage-cache.js"
import {
  usageStatusLine,
  usageView,
  type UsageCard,
  type UsageLine,
  type UsageMetric,
  type UsageNumberFormat,
  type UsageTone,
  type UsageView,
} from "../usage-format.js"

const CURSOR_USAGE_RPC_ID = "cursor.usage"
const CURSOR_USAGE_CHANGED_EVENT = "rpc.cursor.usage.changed"

/** The server refreshes a watched snapshot after five minutes (`USAGE_REFRESH_MS`). */
export const DESKTOP_USAGE_POLL_MS = 5 * 60_000
/** Relative reset times and the pace move with the clock. */
export const DESKTOP_USAGE_CLOCK_MS = 30_000
/** Desktop waits ten minutes by default, and one hung call would hold back every poll. */
export const DESKTOP_USAGE_TIMEOUT_S = 60
const FIRST_RETRY_MS = 1_000
const MAX_RETRY_MS = 30_000

const HEADER_TEXT = { size: 13, weight: "medium", lineHeight: 18, tracking: -0.04, color: "text-chrome" } as const
const PLAN_TEXT = { size: 13, weight: "regular", lineHeight: 18, tracking: -0.04, color: "text-muted" } as const
const CARD_TITLE = { size: 13, weight: "medium", lineHeight: 18, tracking: -0.04 } as const
const DETAIL_TEXT = { size: 12, weight: "regular", lineHeight: 16 } as const
const METRIC_LABEL = { size: 12, weight: "regular", lineHeight: 16, color: "text-muted" } as const
const METRIC_VALUE = { size: 13, lineHeight: 18, tabular: true, color: "text-chrome" } as const

type Direction = "ltr" | "rtl"

function isUsageState(value: unknown): value is UsageState {
  return !!value && typeof value === "object" && "snapshot" in value
}

/**
 * Unwraps the JSON body returned by `Server.RpcAsync("cursor.usage", "get", ...)`:
 * OpenCode's HTTP RPC endpoint wraps the method return value under `{ output }`,
 * and intermediate envelopes may nest it under `{ data: { output } }`.
 */
export function unwrapRpcUsageState(value: unknown): UsageState | undefined {
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  if ("output" in record && isUsageState(record.output)) return record.output
  const data = record.data
  if (data && typeof data === "object" && "output" in data && isUsageState((data as Record<string, unknown>).output)) {
    return (data as { output: UsageState }).output
  }
  return isUsageState(value) ? value : undefined
}

/** Unwraps `event.data` from `Server.OnEvent("rpc.cursor.usage.changed")`. */
export function unwrapEventUsageState(value: unknown): UsageState | undefined {
  if (!value || typeof value !== "object") return undefined
  if (isUsageState(value)) return value
  const nested = (value as Record<string, unknown>).data
  return isUsageState(nested) ? nested : undefined
}

function pillTone(tone: UsageTone | undefined): DesktopComposerPillView["tone"] {
  return tone === "warning" || tone === "danger" ? tone : undefined
}

function textColor(tone: UsageTone): DesktopColor {
  if (tone === "danger") return "status-danger-strong"
  if (tone === "warning") return "status-warning"
  return tone === "muted" ? "text-muted" : "text-chrome"
}

function barTone(tone: UsageTone): "accent" | "warning" | "danger" {
  if (tone === "danger") return "danger"
  if (tone === "warning") return "warning"
  return "accent"
}

function lineNode(line: UsageLine, dir: Direction, key: string) {
  return (
    <text key={key} {...DETAIL_TEXT} color={textColor(line.tone)} dir={dir} wrap w="full">
      {line.text}
    </text>
  )
}

/** CodexBar's card: title and reset on one row, the progress bar, then pace and daily share. */
function cardNode(card: UsageCard, dir: Direction, index: number) {
  return (
    <col key={`cursor-usage-card-${index}`} w="full" gap={4}>
      <row w="full" gap={8} align="center">
        <text {...CARD_TITLE} color={textColor(card.tone)} dir={dir} grow={1} shrink minW={0} truncate>
          {card.title}
        </text>
        {!!card.reset && (
          <text {...DETAIL_TEXT} color="text-muted" dir={dir}>
            {card.reset}
          </text>
        )}
      </row>
      <progressBar
        key={`cursor-usage-bar-${index}`}
        w="full"
        value={card.leftPercent}
        max={100}
        height={4}
        tone={barTone(card.tone)}
        label={card.title}
      />
      {card.details.map((detail, detailIndex) =>
        lineNode(detail, dir, `cursor-usage-card-${index}-detail-${detailIndex}`),
      )}
    </col>
  )
}

/** CodexBar's cost grid: two cells to a row, a muted label over its value. */
function metricsNode(metrics: readonly UsageMetric[], dir: Direction) {
  const cell = (metric: UsageMetric, key: string) => (
    <col key={key} grow={1} shrink minW={0} gap={2}>
      <text {...METRIC_LABEL} dir={dir} truncate>
        {metric.label}
      </text>
      <text {...METRIC_VALUE} weight={metric.emphasis ? "medium" : "regular"} dir={dir} truncate>
        {metric.value}
      </text>
    </col>
  )
  const rows: DesktopUiNode[] = []
  for (let index = 0; index < metrics.length; index += 2) {
    const first = metrics[index]!
    const second = metrics[index + 1]
    rows.push(
      <row key={`cursor-usage-metrics-${index}`} w="full" gap={16} align="start">
        {cell(first, `cursor-usage-metric-${index}`)}
        {second ? (
          cell(second, `cursor-usage-metric-${index + 1}`)
        ) : (
          <box key={`cursor-usage-metric-${index + 1}-pad`} grow={1} shrink minW={0} />
        )}
      </row>,
    )
  }
  return (
    <col key="cursor-usage-metrics" w="full" gap={8}>
      {rows}
    </col>
  )
}

/** The composer pill popover's content: header, lane cards, cost grid, and extra/status lines. */
export function renderUsagePopover(view: UsageView, dir: Direction, onRefresh: () => void): DesktopUiNode {
  return (
    <col key="cursor-usage" w="full" gap={12} pt={4} px={8} pb={8}>
      <row key="cursor-usage-header" w="full" gap={8} align="center">
        <row grow={1} shrink minW={0} align="center">
          <text {...HEADER_TEXT} dir={dir}>
            Cursor Usage
          </text>
          {!!view.plan && (
            <text {...PLAN_TEXT} dir={dir} truncate shrink minW={0}>
              {` · ${view.plan}`}
            </text>
          )}
        </row>
        <iconButton
          key="cursor-usage-refresh"
          icon="refresh"
          label="Refresh Cursor usage"
          help="Refresh Cursor usage"
          size="small"
          onPress={onRefresh}
        />
      </row>
      {view.cards.map((card, index) => cardNode(card, dir, index))}
      {view.metrics.length > 0 && metricsNode(view.metrics, dir)}
      {view.lines.length > 0 && (
        <col key="cursor-usage-lines" w="full" gap={4}>
          {view.lines.map((line, index) => lineNode(line, dir, `cursor-usage-line-${index}`))}
        </col>
      )}
    </col>
  )
}

const COMPACT_UNITS = ["", "K", "M", "B", "T"] as const

/** `1.5M`, as the TUI shows it: Desktop's own compact notation drops the fraction (`2m`). */
function compactNumber(i18n: DesktopI18nService, value: number): string {
  let scaled = value
  let unit = 0
  while (unit < COMPACT_UNITS.length - 1 && Math.round(Math.abs(scaled) * 10) >= 10_000) {
    scaled /= 1_000
    unit++
  }
  return `${i18n.Number(scaled, { maxFraction: 1 })}${COMPACT_UNITS[unit]}`
}

function desktopNumberFormat(i18n: DesktopI18nService): UsageNumberFormat {
  return {
    money: (value) => i18n.Number(value, { style: "currency", currency: "USD", maxFraction: 2 }),
    compact: (value) => compactNumber(i18n, value),
    percent: (value) => i18n.Number(value, { maxFraction: 2 }),
  }
}

function spawnAsync(fn: () => Promise<void>): void {
  if (typeof task !== "undefined" && typeof task.spawn === "function") {
    task.spawn(fn)
    return
  }
  void fn()
}

export function setupDesktopUsage(ctx: DesktopWindowContext): void {
  const Server = ctx.GetService("Server")
  const Servers = ctx.GetService("Servers")
  const Composer = ctx.GetService("Composer")
  const I18n = ctx.GetService("I18n")
  const Theme = ctx.GetService("Theme")
  const System = ctx.GetService("System")

  const changed = ctx.CreateSignal()
  const numberFormat = desktopNumberFormat(I18n)
  const currentTime = () => (typeof System?.Now === "function" ? System.Now() : Date.now())

  /** The server `state` came from; another tab can move the window to a different one. */
  let server = Servers.Current()
  /** A plugin listed only in a project answers only in that project's Location. */
  let directory = ""
  let state: UsageState = { snapshot: null }
  let reached = false
  let now = currentTime()
  let loading = false
  let loadedAt = Number.NEGATIVE_INFINITY
  let requestGen = 0
  let retryDelay = FIRST_RETRY_MS
  let retryHandle: DesktopTaskHandle | undefined
  let retryTimeout: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  const clearRetry = () => {
    if (retryHandle !== undefined) {
      if (typeof task !== "undefined" && typeof task.cancel === "function") task.cancel(retryHandle)
      retryHandle = undefined
    }
    if (retryTimeout !== undefined) {
      clearTimeout(retryTimeout)
      retryTimeout = undefined
    }
  }

  const onStateServer = () => {
    const current = Servers.Current()
    return current === null || current === server
  }

  /** Forgets the previous server's usage and any request still out for it. */
  const followServer = () => {
    if (onStateServer()) return
    server = Servers.Current()
    directory = ""
    state = { snapshot: null }
    reached = false
    loading = false
    loadedAt = Number.NEGATIVE_INFINITY
    requestGen++
    retryDelay = FIRST_RETRY_MS
    clearRetry()
    changed.Fire()
  }

  const apply = (next: UsageState | undefined): boolean => {
    if (!next) return false
    state = next
    reached = true
    retryDelay = FIRST_RETRY_MS
    clearRetry()
    changed.Fire()
    return true
  }

  const scheduleRetry = () => {
    if (disposed || retryHandle !== undefined || retryTimeout !== undefined) return
    const delayMs = retryDelay
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS)
    const runRetry = () => {
      retryHandle = undefined
      retryTimeout = undefined
      load(false)
    }
    if (typeof task !== "undefined" && typeof task.delay === "function") {
      retryHandle = task.delay(delayMs / 1000, runRetry)
    } else {
      retryTimeout = setTimeout(runRetry, delayMs)
    }
  }

  const isCursorModel = () => Composer.Model()?.providerId === CURSOR_PROVIDER_ID

  const load = (refresh = false) => {
    if (disposed) return
    followServer()
    if (!Server.IsLive() || (loading && !refresh)) return
    call("get", refresh ? { refresh: true } : {})
  }

  /** Calls the RPC and applies its answer unless a newer call or push overtook it. */
  const call = (method: "get" | "setEnabled", input: Readonly<Record<string, boolean>>) => {
    loading = true
    loadedAt = currentTime()
    const gen = ++requestGen
    let answered = false
    if (!reached || isCursorModel()) directory = Composer.Directory() || directory
    const options = {
      ...(server === null ? {} : { server }),
      ...(directory ? { directory } : {}),
      timeout: DESKTOP_USAGE_TIMEOUT_S,
    }
    spawnAsync(async () => {
      try {
        const res = await Server.RpcAsync(CURSOR_USAGE_RPC_ID, method, input, options)
        if (disposed || gen !== requestGen) return
        if (res && res.ok) {
          answered = apply(unwrapRpcUsageState(res.json))
          if (answered) return
          if (reached) {
            state = { ...state, error: "Invalid usage response" }
            changed.Fire()
          }
        } else if (reached) {
          state = { ...state, error: res?.error || "Request failed" }
          changed.Fire()
        }
      } catch (error: unknown) {
        if (disposed || gen !== requestGen) return
        if (reached) {
          const message = error instanceof Error ? error.message : String(error)
          state = { ...state, error: message }
          changed.Fire()
        }
      } finally {
        if (gen === requestGen) {
          loading = false
          // A restarted server answers `rpc.unavailable` until its plugins are loaded.
          if (!answered && (!reached || method === "get")) scheduleRetry()
        }
      }
    })
  }

  const enabled = () => state.disabled !== true
  const visible = () => reached && enabled() && onStateServer() && isCursorModel()

  ctx.AddComposerPill({
    id: "usage",
    show() {
      if (!visible()) return null
      const line = usageStatusLine(state)
      const tone = pillTone(line?.tone)
      return {
        label: line?.text ?? "Cursor usage",
        icon: "status",
        title: "Cursor usage",
        ...(tone ? { tone } : {}),
      }
    },
    renderMenu(view) {
      if (!visible()) return null
      const dir = I18n.Direction()
      const locale = I18n.Locale().id
      const theme = Theme.Current().id
      const dark = Theme.IsDark()
      return view.Memo(
        "cursor-usage-menu",
        `${changed.Version()}:${locale}:${theme}:${dark}`,
        () => renderUsagePopover(usageView(state, now, numberFormat), dir, () => load(true)),
      )
    },
  })

  ctx.AddCommand({
    id: "refresh",
    title: "Refresh Cursor usage",
    group: "Cursor",
    keywords: "cursor usage quota allowance refresh",
    enabled: () => Server.IsLive() && enabled(),
    run: () => {
      load(true)
    },
  })

  ctx.AddCommand({
    id: "toggle",
    title: "Show or hide Cursor usage",
    group: "Cursor",
    keywords: "cursor usage quota allowance toggle",
    slash: { name: "cursor-usage" },
    enabled: () => Server.IsLive(),
    run: () => {
      followServer()
      // Until this server answered, its switch is unknown.
      if (reached) call("setEnabled", { enabled: !enabled() })
    },
  })

  Server.OnEvent(CURSOR_USAGE_CHANGED_EVENT).Connect((event) => {
    if (disposed) return
    const next = unwrapEventUsageState(event?.data)
    if (!next) return
    followServer()
    if (event?.serverId && server !== null && event.serverId !== server) return
    // Supersede any in-flight poll so an older response cannot overwrite this push.
    requestGen++
    loading = false
    apply(next)
  })

  // Fires as the connection drops or returns, and as the window moves to another server.
  Server.Connected?.Connect((up) => {
    if (disposed) return
    if (!up) {
      followServer()
      return
    }
    clearRetry()
    retryDelay = FIRST_RETRY_MS
    load(false)
  })

  I18n.Changed?.Connect(() => {
    if (disposed || !reached) return
    changed.Fire()
  })

  const clock = setInterval(() => {
    if (disposed) return
    now = currentTime()
    if (reached && enabled()) changed.Fire()
    if (now - loadedAt >= DESKTOP_USAGE_POLL_MS) load(false)
  }, DESKTOP_USAGE_CLOCK_MS)

  ctx.Disposing.Connect(() => {
    disposed = true
    clearInterval(clock)
    clearRetry()
  })

  load(false)
}

export default plugin.defineWindow(setupDesktopUsage)
