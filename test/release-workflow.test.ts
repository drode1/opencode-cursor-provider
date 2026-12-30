import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

// The archive cases spawn npm, tar and Node.
setDefaultTimeout(60_000)

const root = path.resolve(import.meta.dir, "..")
const workflow = fs.readFileSync(path.join(root, ".github/workflows/publish.yml"), "utf8")

function job(name: string): string {
  const marker = `  ${name}:\n`
  const start = workflow.indexOf(marker)
  if (start < 0) throw new Error(`missing workflow job: ${name}`)
  const body = start + marker.length
  const next = workflow.slice(body).search(/^  [a-z][a-z0-9_-]*:\n/m)
  return workflow.slice(body, next < 0 ? workflow.length : body + next)
}

const version = job("version")
const build = job("build")
const sidecar = job("sidecar")
const release = job("release")
const triggers = workflow.slice(0, workflow.indexOf("jobs:"))
const matrix = JSON.parse(fs.readFileSync(path.join(root, ".deploy/sidecar-platform-matrix.json"), "utf8")) as Array<{
  target: string
  platform: string
  runner: string
  binary: string
  rustup_host: string
  rustup_sha256: string
}>

// npm and Node would otherwise leave a compile cache in the run's TMPDIR.
const env = { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" }
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm"

// Node refuses to start a .cmd file without a shell on Windows. Quote each
// argument for cmd.exe so temporary paths with spaces still reach npm intact.
function quoteWindowsArgument(value: string) {
  if (!/[\s"&|<>^()%!]/.test(value)) return value
  return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
}

function pack(directory: string) {
  const args = ["pack", "--ignore-scripts", "--no-update-notifier", "--cache", "cache"]
  return spawnSync(npmCommand, process.platform === "win32" ? args.map(quoteWindowsArgument) : args, {
    cwd: directory,
    encoding: "utf8",
    env,
    shell: process.platform === "win32",
  })
}

function withTemp<T>(run: (directory: string) => T): T {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "release-test-"))
  try {
    return run(directory)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

describe("release workflow", () => {
  test("keeps every release check, in order, before packing", () => {
    const commands = [
      "run: bun install --frozen-lockfile", "run: bun run generate:pricing",
      "run: bun run check:pricing", "run: bun run typecheck", "run: bun run bundle:sidecar", "name: Allow user namespaces", "run: bun test",
      "run: bun run build", "npm pack --", "node scripts/verify-release-archive.mjs",
      "bun scripts/prepare-git-package.mjs", "actions/upload-artifact@",
    ]
    const positions = commands.map(command => build.indexOf(command))
    expect(positions).not.toContain(-1)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
  })

  test("builds every sidecar platform from a pinned rustup and toolchain", () => {
    expect(Object.fromEntries(matrix.map(entry => [entry.platform, entry.target]))).toEqual({
      "darwin-arm64": "aarch64-apple-darwin",
      "darwin-x64": "x86_64-apple-darwin",
      "linux-arm64": "aarch64-unknown-linux-gnu",
      "linux-x64": "x86_64-unknown-linux-gnu",
      "win32-arm64": "aarch64-pc-windows-msvc",
      "win32-x64": "x86_64-pc-windows-msvc",
    })
    for (const entry of matrix) {
      expect(entry.rustup_host).toBe(entry.target)
      expect(entry.rustup_sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(entry.binary).toBe(entry.platform.startsWith("win32-") ? "cursor-provider-sidecar.exe" : "cursor-provider-sidecar")
    }
    expect(sidecar).toContain("matrix.rustup_host")
    expect(sidecar).toContain("matrix.rustup_sha256")
    expect(sidecar).toContain("bash .deploy/setup-rust.sh")
    expect(sidecar).toContain("node .deploy/build-sidecar.mjs --release --target")
    expect(build).toContain("bash .deploy/setup-rust.sh")
    expect(build).toContain("node .deploy/restore-sidecar-modes.mjs")
    expect(build).toContain("node .deploy/verify-sidecar-layout.mjs")
  })

  test("builds a new version or a manual trial, and publishes only from main", () => {
    expect(triggers).toContain("    branches: [main]\n    paths: [package.json]\n")
    expect(version).not.toMatch(/^\s*(?:if|tags):/m)
    expect(build.match(/^\s*if:.*$/gm)).toEqual([
      "    if: github.event_name == 'workflow_dispatch' || needs.version.outputs.exists == 'false'",
    ])
    expect(release.match(/^\s*if:.*$/gm)).toEqual([
      "    if: github.event_name == 'push' && github.ref == 'refs/heads/main'",
    ])
  })

  test("tags the built package before creating the release", () => {
    expect(release).toContain('git push origin "refs/tags/$TAG"')
    expect(release.indexOf("git push origin")).toBeLessThan(release.indexOf("publish-github-release.sh"))
  })

  test("keeps every released tag reachable from main without changing its tree", () => {
    expect(release).toContain('git commit-tree "$(git write-tree)" -p "$GITHUB_SHA"')
    expect(release).toContain('git merge-base --is-ancestor "$tag_commit" "$main_commit"')
    expect(release).toContain('git commit-tree "$tree" -p "$main_commit" -p "$tag_commit"')
    expect(release).toContain('git push origin "$merge:refs/heads/main"')
  })

  test("publishes to GitHub only, with write access limited to the release job", () => {
    expect(workflow).not.toMatch(/npm publish|registry-url|registry\.npmjs|id-token|NPM_TOKEN|NODE_AUTH_TOKEN/)
    expect(version).not.toMatch(/: write|secrets\./)
    expect(build).not.toMatch(/: write|github\.token|secrets\./)
    expect(release).toContain("needs: [version, build]")
    expect(release).toContain("contents: write")
    expect(release).not.toMatch(/bun |npm /)
  })
})

// A stand-in for gh that records each call and serves the release state.
const GH = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$GH_LOG"
case "$1 $2" in
  "api --paginate") [[ -z "$GH_FAIL" ]] || exit 1; printf '%s' "$GH_DRAFTS" ;;
  "release view") printf '%s' "$GH_DIGEST" ;;
esac
`

const GH_NODE = `import { appendFileSync } from "node:fs"
const args = process.argv.slice(2)
appendFileSync(process.env.GH_LOG, args.join(" ") + "\\n")
if (args[0] === "api" && args[1] === "--paginate") {
  if (process.env.GH_FAIL) process.exit(1)
  process.stdout.write(process.env.GH_DRAFTS ?? "")
} else if (args[0] === "release" && args[1] === "view") {
  process.stdout.write(process.env.GH_DIGEST ?? "")
}
`

function publish(state: { drafts?: string; digest?: string; fail?: string; tag?: string }) {
  return withTemp(directory => {
    fs.writeFileSync(path.join(directory, "gh"), GH, { mode: 0o755 })
    const archive = path.join(directory, "pkg-1.0.0.tgz")
    fs.writeFileSync(archive, "archive")
    const log = path.join(directory, "gh.log")
    if (process.platform === "win32") {
      fs.writeFileSync(path.join(directory, "gh.mjs"), GH_NODE)
      fs.writeFileSync(path.join(directory, "gh.cmd"), `@echo off\r\n"${process.execPath}" "%~dp0gh.mjs" %*\r\n`)
    }
    const result = spawnSync("bash", ["scripts/publish-github-release.sh", state.tag ?? "v1.0.0", archive], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        GH_REPO: "owner/repo",
        GH_LOG: log,
        GH_DRAFTS: state.drafts ?? "",
        GH_DIGEST: state.digest ?? "",
        GH_FAIL: state.fail ?? "",
      },
    })
    const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : ""
    const writes = [...calls.matchAll(/^release (create|upload|edit)\b.*$/gm)]
    return { status: result.status, calls, writes: writes.map(match => match[1]), clobber: calls.includes("--clobber") }
  })
}

describe("publishing the GitHub release", () => {
  const same = `sha256:${createHash("sha256").update("archive").digest("hex")}`

  test("creates a Russian draft, attaches the archive, then publishes it", () => {
    const result = publish({})
    expect(result.status).toBe(0)
    expect(result.writes).toEqual(["create", "upload", "edit"])
    expect(result.calls).toContain("release create v1.0.0 --verify-tag --draft --title Релиз v1.0.0")
  })

  test("a rerun finishes a draft and leaves a published archive alone", () => {
    expect(publish({ drafts: "true" })).toMatchObject({ status: 0, writes: ["upload", "edit"], clobber: true })
    expect(publish({ drafts: "false", digest: same })).toMatchObject({ status: 0, writes: [] })
    expect(publish({ drafts: "false" })).toMatchObject({ status: 0, writes: ["upload"], clobber: false })
  })

  test("publishes a leftover draft with the digest of the archive it attaches", () => {
    const { calls } = publish({ drafts: "true" })
    const edit = calls.slice(calls.indexOf("release edit"))
    expect(edit).toStartWith("release edit v1.0.0 --draft=false --title Релиз v1.0.0 --notes ")
    expect(edit).toContain(`SHA-256: \`${same.slice("sha256:".length)}\``)
  })

  test("never replaces a different published archive or guesses the release state", () => {
    expect(publish({ drafts: "false", digest: "sha256:other" })).toMatchObject({ status: 1, writes: [] })
    expect(publish({ drafts: "true\nfalse" })).toMatchObject({ status: 1, writes: [] })
    expect(publish({ fail: "1" })).toMatchObject({ status: 1, writes: [] })
    expect(publish({ tag: "v1" })).toMatchObject({ status: 1, calls: "" })
  })
})

describe("release archive check", () => {
  const manifest = {
    name: "release-fixture",
    version: "1.0.0",
    private: true,
    type: "module",
    exports: { ".": "./dist/index.js" },
    files: ["dist"],
  }

  function verify(options: { tag?: string; entry?: string; archived?: object }) {
    return withTemp(directory => {
      fs.mkdirSync(path.join(directory, "dist"))
      fs.writeFileSync(path.join(directory, "dist/index.js"), options.entry ?? "export default 1\n")
      fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({ ...manifest, ...options.archived }))
      const packed = pack(directory)
      expect(packed.status, packed.stderr).toBe(0)
      fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify(manifest))
      const script = path.join(root, "scripts/verify-release-archive.mjs")
      const archive = packed.stdout.trim().split("\n").at(-1)!
      return spawnSync("node", [script, archive, options.tag ?? "v1.0.0"], { cwd: directory, encoding: "utf8", env })
    })
  }

  test("installs the archive and imports its entry points", () => {
    const result = verify({})
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain("release-fixture-1.0.0.tgz")
  })

  test("rejects a wrong tag, version, missing export or entry that does not load", () => {
    expect(verify({ tag: "v1.0.1" }).stderr).toContain("does not match")
    expect(verify({ archived: { version: "1.0.1" } }).stderr).toContain("expected release-fixture-1.0.0.tgz")
    expect(verify({ archived: { exports: { ".": "./dist/absent.js" } } }).stderr).toContain("missing files")
    expect(verify({ entry: 'import "absent-dependency"\n' }).status).not.toBe(0)
  })
})
