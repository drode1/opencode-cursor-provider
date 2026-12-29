// Turn a verified release archive into the tree that a `v*` tag points to.
// OpenCode installs a Git plugin without running its build, so the tag has to
// hold the built package: no scripts, no dev dependencies.
//
//   bun scripts/prepare-git-package.mjs <archive.tgz> <empty-dir>
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const [archive, out] = process.argv.slice(2)
if (!archive || !out) throw new Error("usage: prepare-git-package.mjs <archive.tgz> <empty-dir>")
fs.mkdirSync(out, { recursive: true })
if (fs.readdirSync(out).length > 0) throw new Error(`${out} is not empty`)
execFileSync("tar", ["-xzf", path.resolve(archive), "--strip-components=1", "-C", out])

const file = path.join(out, "package.json")
const manifest = JSON.parse(fs.readFileSync(file, "utf8"))
delete manifest.scripts
delete manifest.devDependencies
// The desktop host does not support this composer pill.
fs.rmSync(path.join(out, manifest.exports["./gui-experimental"]))
delete manifest.exports["./gui-experimental"]
fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`)

// One file for the server entry makes OpenCode start faster.
const entry = manifest.exports["./server"].import
const bundled = `${entry}.bundled`
execFileSync("bun", ["build", entry, "--target=node", "--format=esm", "--packages=external", "--outfile", bundled], { cwd: out, stdio: "inherit" })
fs.renameSync(path.join(out, bundled), path.join(out, entry))
console.log(`Prepared ${manifest.name}@${manifest.version} in ${out}`)