// Check a release archive as a user receives it: name, version, contents and a
// real install. Needs tar, npm and access to the npm registry for dependencies.
//
//   node scripts/verify-release-archive.mjs <archive.tgz> [tag]
//
// The expected name and version come from this checkout's package.json.
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

// These load only inside the OpenCode host, which provides their UI runtime.
const HOST_ONLY = new Set(["./tui", "./gui-experimental"])

function fail(message) {
  console.error(`Release archive check failed: ${message}`)
  process.exit(1)
}

const [archiveArg, tag] = process.argv.slice(2)
if (!archiveArg) fail("usage: verify-release-archive.mjs <archive.tgz> [tag]")
const archive = path.resolve(archiveArg)
const expected = JSON.parse(fs.readFileSync("package.json", "utf8"))
if (tag !== undefined && tag !== `v${expected.version}`) {
  fail(`tag ${tag} does not match package version ${expected.version}`)
}
const filename = `${expected.name}-${expected.version}.tgz`
if (path.basename(archive) !== filename) fail(`expected ${filename}, got ${path.basename(archive)}`)

// npm and Node would otherwise leave a compile cache in TMPDIR.
const env = { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" }
const run = (command, args, cwd) => execFileSync(command, args, { cwd, env, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm"

// Node refuses to start a .cmd file without a shell on Windows. Quote each
// argument for cmd.exe so temporary paths with spaces still reach npm intact.
function quoteWindowsArgument(value) {
  if (!/[\s"&|<>^()%!]/.test(value)) return value
  return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
}

function runNpm(args, cwd) {
  const commandArgs = process.platform === "win32" ? args.map(quoteWindowsArgument) : args
  return execFileSync(npmCommand, commandArgs, {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    shell: process.platform === "win32",
  })
}

const entries = run("tar", ["-tzf", archive]).split(/\r?\n/).filter(Boolean)
const manifest = JSON.parse(run("tar", ["-xzOf", archive, "package/package.json"]))
if (manifest.name !== expected.name || manifest.version !== expected.version) {
  fail(`archive holds ${manifest.name}@${manifest.version}, expected ${expected.name}@${expected.version}`)
}

const published = ["package.json", ...expected.files]
const stray = entries.filter((entry) =>
  !published.some((item) => entry === `package/${item}` || entry.startsWith(`package/${item}/`)))
if (stray.length > 0) fail(`unexpected files: ${stray.slice(0, 10).join(", ")}`)

const targets = (value) => typeof value === "string" ? [value] : Object.values(value ?? {}).flatMap(targets)
const required = [
  ...expected.files.filter((item) => item !== "dist"),
  ...targets([manifest.main, manifest.types, manifest.exports].filter(Boolean)),
]
const missing = required.filter((item) => !entries.includes(`package/${item.replace(/^\.\//, "")}`))
if (missing.length > 0) fail(`missing files: ${[...new Set(missing)].join(", ")}`)

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "release-check-"))
try {
  fs.writeFileSync(path.join(temp, "package.json"), JSON.stringify({ private: true, type: "module" }))
  runNpm(["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-update-notifier",
    "--cache", path.join(temp, "cache"), archive], temp)
  const specifiers = Object.keys(manifest.exports)
    .filter((key) => !HOST_ONLY.has(key))
    .map((key) => manifest.name + key.slice(1))
  run(process.execPath, ["--input-type=module", "-e",
    `for (const name of ${JSON.stringify(specifiers)}) await import(name)`], temp)
  console.log(`Verified ${filename}: ${entries.length} files, installed, ${specifiers.length} entry points imported.`)
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
