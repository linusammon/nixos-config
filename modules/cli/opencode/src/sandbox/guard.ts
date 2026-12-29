// Paths are compared after following symlinks, which OpenCode does not do.
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { clonesRoot, contains } from "../shared/clone.ts"
import type { Grant } from "./bwrap.ts"

export type Decision = "allow" | "ask" | "deny"

export function realPath(target: string, depth = 0): string {
  if (depth > 40) throw new Error(`Too many symlinks: ${target}`)
  try {
    return realpathSync(target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    const parent = path.dirname(target)
    if (parent === target) return target
    if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
      return realPath(path.resolve(realPath(parent, depth), readlinkSync(target)), depth + 1)
    return path.join(realPath(parent, depth), path.basename(target))
  }
}

export const credentialFolders = () =>
  [process.env.XDG_DATA_HOME, undefined].map((data) =>
    realPath(path.join(data || path.join(os.homedir(), ".local/share"), "opencode")),
  )

export function grantable(target: string) {
  if (["/tmp", "/var/tmp", os.tmpdir()].some((item) => contains(target, item))) return false
  for (const temporary of ["/tmp", os.tmpdir()])
    if (contains(temporary, target) && path.relative(temporary, target).startsWith("opencode-sandbox-")) return false
  if (contains(realPath(clonesRoot()), target)) return false
  return !["/run", "/proc", "/dev", "/sys"].some((item) => contains(item, target) || contains(target, item))
}

/** A path that is in the project by name only. OpenCode judges such a path by its name, so it is not to be used. */
export function leavesProject(target: string, project: string) {
  return contains(project, target) && !contains(project, realPath(target))
}

export function instructionLink(directory: string, project: string): string | undefined {
  for (let current = directory; contains(project, current); current = path.dirname(current)) {
    for (const name of ["AGENTS.md", "CLAUDE.md"]) {
      const file = path.join(current, name)
      if (existsSync(file) && leavesProject(file, project)) return file
    }
    if (current === project) return
  }
}

export function scan(directory: string, limit = 20000, origins: string[] = []) {
  const files: string[] = []
  const sockets: string[] = []
  const unreadable: string[] = []
  const folders = [directory]
  const hidden = [clonesRoot(), ...origins].map((item) => realPath(item))
  const env = (name: string) => /^\.env(\..+)?$/.test(name) && name !== ".env.example"
  let seen = 0
  for (const current of folders) {
    if (hidden.includes(current)) continue
    let entries
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOTDIR") unreadable.push(current)
      else if (lstatSync(current).isSocket()) sockets.push(current)
      else if (env(path.basename(current))) files.push(current)
      continue
    }
    for (const entry of entries) {
      const file = path.join(current, entry.name)
      if (entry.isDirectory()) folders.push(file)
      else if (entry.isSocket()) sockets.push(file)
      else if (env(entry.name)) files.push(file)
    }
    if ((seen += entries.length) > limit) return { files, sockets, unreadable, complete: false }
  }
  return { files, sockets, unreadable, complete: true }
}

export type View = {
  work: string
  origin?: string
  readOnly?: boolean
  temporary?: string
  added?: string[]
  originals?: string[]
}

export function decide(write: boolean, target: string, clone: View, grants: Grant[]): Decision {
  const real = realPath(target)
  const work = realPath(clone.work)
  if (clone.origin && contains(clone.origin, real)) return "deny"
  if (clone.temporary && contains(realPath(clone.temporary), real)) return "allow"
  const inGit = (folder: string) => path.relative(folder, real).split(path.sep).includes(".git")
  if (contains(work, real)) return write && (clone.readOnly || inGit(work)) ? "deny" : "allow"
  const added = clone.added?.map((folder) => realPath(folder)).find((folder) => contains(folder, real))
  if (added) return write && inGit(added) ? "deny" : "allow"
  if (clone.originals?.some((original) => contains(original, real))) return "deny"
  if (write || contains(realPath(clonesRoot()), real)) return "deny"
  if (contains("/nix/store", real) || grants.some((grant) => contains(grant.path, real))) return "allow"
  return grantable(real) ? "ask" : "deny"
}
