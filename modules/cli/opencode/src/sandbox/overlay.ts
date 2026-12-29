// A socket seen through an overlay is not the one a program listens on, so it cannot be connected to. A read-only mount
// would allow that.
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { contains } from "../shared/clone.ts"

export const overlay = (folder: string) => ["--overlay-src", folder, "--tmp-overlay", folder, "--remount-ro", folder]

function mountsBelow(folder: string) {
  return readFileSync("/proc/self/mountinfo", "utf8")
    .split("\n")
    .flatMap((line) => line.split(" ")[4]?.replace(/\\([0-7]{3})/g, (_, code) => String.fromCharCode(parseInt(code, 8))) ?? [])
    .filter((mount) => mount !== folder && contains(folder, mount))
}

export function unshowable(folder: string, bwrap = "bwrap") {
  const args = ["--unshare-all", "--ro-bind", "/", "/", ...overlay(folder), "--", "/bin/sh", "-c", ":"]
  const result = spawnSync(bwrap, args, { encoding: "utf8" })
  if (result.status === 0) return
  const [mount] = mountsBelow(folder)
  const reason = mount ? `there is a mount inside it, at ${mount}` : (result.stderr || String(result.error)).trim()
  return `${folder} cannot be shown to commands: ${reason}`
}
