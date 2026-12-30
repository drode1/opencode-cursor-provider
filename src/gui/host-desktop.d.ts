/**
 * Minimal ambient declarations for what OpenCode 2.6.7+ Desktop
 * (Psychoscript contract 1.23) gives `./gui-experimental` (`plugin.toml` +
 * `init.js`): the virtual `@opencode/plugin` module and the JSX elements, which the
 * global `__rune_jsx` factory builds. The desktop app owns them at runtime; this
 * package neither bundles nor depends on `@opencode/plugin`. They follow the
 * package's own `gui-experimental/opencode.d.ts`, narrowed to what is used here.
 */

declare module "@opencode/plugin" {
  export interface DesktopSignal<TArgs extends readonly unknown[] = readonly []> {
    Connect(handler: (...args: TArgs) => void): unknown
  }

  export interface DesktopScriptSignal extends DesktopSignal<readonly []> {
    Fire(): void
    Version(): number
  }

  export interface DesktopView {
    Memo<T>(key: string, version: string, build: () => T): T
  }

  export interface DesktopServerResponse<T = unknown> {
    readonly ok: boolean
    readonly status: number
    readonly json?: T
    readonly text: string
    readonly error?: string
  }

  export interface DesktopServerRequestOptions {
    /** The window's active server when omitted. */
    readonly server?: string
    /** The Location whose plugins answer; the server's own directory when omitted. */
    readonly directory?: string
    /** Seconds, 1 to 300. */
    readonly timeout?: number
  }

  export interface DesktopServerService {
    IsLive(): boolean
    RpcAsync<T = unknown, TInput = unknown>(
      rpcId: string,
      method: string,
      input?: TInput,
      options?: DesktopServerRequestOptions,
    ): Promise<DesktopServerResponse<T>>
    OnEvent<T = unknown>(prefix: string): DesktopSignal<[{ readonly data: T; readonly serverId?: string }]>
    readonly Connected?: DesktopSignal<[boolean]>
  }

  export interface DesktopServersService {
    /** The server the window works with; `null` when it is not one this plugin may use. */
    Current(): string | null
  }

  export interface DesktopComposerService {
    Directory(): string
    Model(): { readonly providerId: string } | null | undefined
  }

  export interface DesktopI18nService {
    Number(
      value: number,
      format?: {
        readonly style?: "decimal" | "currency" | "percent"
        readonly notation?: "standard" | "compact"
        readonly currency?: string
        readonly maxFraction?: number
      },
    ): string
    Direction(): "ltr" | "rtl"
    Locale(): { readonly id: string }
    readonly Changed?: DesktopSignal<readonly []>
  }

  export interface DesktopThemeService {
    Current(): { readonly id: string }
    IsDark(): boolean
  }

  export interface DesktopSystemService {
    Now(): number
  }

  export interface DesktopComposerPillView {
    readonly label: string
    readonly icon?: string
    readonly tone?: "success" | "warning" | "danger" | "accent"
    readonly title?: string
  }

  export interface DesktopWindowContext {
    GetService(name: "Server"): DesktopServerService
    GetService(name: "Servers"): DesktopServersService
    GetService(name: "Composer"): DesktopComposerService
    GetService(name: "I18n"): DesktopI18nService
    GetService(name: "Theme"): DesktopThemeService
    GetService(name: "System"): DesktopSystemService
    CreateSignal(): DesktopScriptSignal
    AddComposerPill(spec: {
      readonly id: string
      readonly show: (props: { readonly sessionId: string; readonly directory: string }) => DesktopComposerPillView | null | undefined
      readonly renderMenu?: (view: DesktopView, props: { readonly sessionId: string; readonly directory: string }) => unknown
    }): unknown
    AddCommand(spec: {
      readonly id: string
      readonly title: string
      readonly keywords?: string
      readonly group?: string
      readonly slash?: { readonly name: string }
      readonly enabled?: boolean | (() => boolean)
      readonly run: (input?: string) => unknown
    }): unknown
    readonly Disposing: DesktopSignal<[string?]>
  }

  const plugin: {
    defineWindow(setup: (ctx: DesktopWindowContext) => void): { readonly __half?: "window" | "app"; readonly __setup?: (ctx: DesktopWindowContext) => void }
  }

  export default plugin
}

/** A node that the host's element factory returned. */
interface DesktopUiNode {
  readonly __node?: never
}

type DesktopUiChild = DesktopUiNode | string | boolean | null | undefined | readonly DesktopUiChild[]

/** Semantic color tokens of the app's theme. */
type DesktopColor = "text-chrome" | "text-muted" | "status-warning" | "status-danger-strong"

interface DesktopNodeProps {
  readonly key?: string
  readonly w?: number | "full"
  readonly minW?: number
  readonly grow?: number
  readonly shrink?: boolean
  readonly dir?: "ltr" | "rtl"
  /** The accessible name. */
  readonly label?: string
}

interface DesktopBoxProps extends DesktopNodeProps {
  readonly gap?: number
  readonly px?: number
  readonly pt?: number
  readonly pb?: number
  readonly align?: "start" | "center" | "end"
  readonly children?: DesktopUiChild
}

interface DesktopTextProps extends DesktopNodeProps {
  readonly size?: number
  readonly weight?: "regular" | "medium"
  readonly lineHeight?: number
  readonly tracking?: number
  readonly tabular?: boolean
  readonly color?: DesktopColor
  readonly wrap?: boolean
  readonly truncate?: boolean
  readonly children?: string
}

interface DesktopProgressBarProps extends DesktopNodeProps {
  readonly value: number
  readonly max?: number
  readonly height?: number
  readonly tone?: "accent" | "warning" | "danger"
}

interface DesktopIconButtonProps extends DesktopNodeProps {
  readonly icon: "refresh"
  readonly label: string
  readonly help?: string
  readonly size?: "small"
  readonly onPress: () => void
}

declare namespace JSX {
  type Element = DesktopUiNode
  interface ElementChildrenAttribute {
    children: unknown
  }
  interface IntrinsicElements {
    col: DesktopBoxProps
    row: DesktopBoxProps
    box: DesktopBoxProps
    text: DesktopTextProps
    progressBar: DesktopProgressBarProps
    iconButton: DesktopIconButtonProps
  }
}

/** The host's element factory. `tsconfig.json` names it as `jsxFactory`. */
declare function __rune_jsx(tag: string, props: object | null, ...children: DesktopUiChild[]): DesktopUiNode

interface DesktopTaskHandle {}

declare const task:
  | {
      spawn<A extends unknown[], R = unknown>(callback: (...args: A) => R, ...args: A): DesktopTaskHandle
      delay(seconds: number, callback: () => void): DesktopTaskHandle
      cancel(handle: DesktopTaskHandle): void
    }
  | undefined
