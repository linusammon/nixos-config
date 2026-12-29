import { existsSync, realpathSync } from "node:fs"
import { createInterface } from "node:readline"
import { cloneAt, printable } from "../shared/clone.ts"
import { prepare } from "./launch.ts"
import { removeFiles } from "./seccomp.ts"

export async function acp(opencode: string, args: string[]) {
  const child = Bun.spawn([opencode, ...args], { stdin: "pipe", stdout: "inherit", stderr: "inherit" })

  for await (const line of createInterface({ input: process.stdin })) {
    let message
    try {
      message = JSON.parse(line)
      const { cwd } = message.params ?? {}
      if (typeof cwd === "string") message.params.cwd = prepare(cwd)
    } catch (error) {
      const cwd = message?.params?.cwd
      if (typeof cwd === "string" && (!existsSync(cwd) || cloneAt(realpathSync(cwd)))) message.params.cwd = "/"
      console.error(printable(`sandbox: ${error}`))
    }
    removeFiles()
    child.stdin.write(`${message ? JSON.stringify(message) : line}\n`)
    child.stdin.flush()
  }
  child.stdin.end()
  process.exit(await child.exited)
}
