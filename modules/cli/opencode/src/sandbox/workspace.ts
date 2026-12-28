import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { cloneAt, clonesRoot, contains } from "../shared/clone.ts"
import { credentialFolders, grantable, realPath } from "./guard.ts"

export function workspaceAt(directory: string) {
  const cwd = realPath(directory)
  const clone = cloneAt(cwd)
  const inRepository = (folder: string): boolean =>
    existsSync(path.join(folder, ".git")) || (path.dirname(folder) !== folder && inRepository(path.dirname(folder)))
  // A plain folder is read without asking, so not one with OpenCode's logins or other sessions' clones in it.
  const hidden =
    credentialFolders().some((secrets) => contains(cwd, secrets) || contains(secrets, cwd)) ||
    contains(cwd, realPath(clonesRoot()))
  const plain = !clone && !hidden && !inRepository(cwd) && !contains(cwd, os.homedir()) && grantable(cwd)
  return {
    cwd,
    clone,
    project: clone?.work ?? cwd,
    view: { ...(clone ?? { work: cwd, readOnly: true }), temporary: process.env.OPENCODE_SANDBOX_TMP },
    usable: clone !== undefined || plain,
    unusable: `Sandbox: ${cwd} cannot be worked in. Start OpenCode in a Git repository or a folder below home.`,
  }
}

export type Workspace = ReturnType<typeof workspaceAt>
