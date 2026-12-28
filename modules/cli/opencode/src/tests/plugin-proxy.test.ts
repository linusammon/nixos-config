import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { load } from "./harness.ts"

let plugin: Awaited<ReturnType<typeof load>>

beforeEach(async () => {
  plugin = await load()
})
afterEach(() => plugin.close())

const socketOf = (command: string) => command.match(/'([^']*\/\d+\.sock)'/)?.[1]

test("a command's proxy is closed when it ends", async () => {
  await plugin.before("shell", { command: "true" }, "one")
  const socket = socketOf(await plugin.command("one"))!
  expect(existsSync(socket)).toBe(true)
  await plugin.after("shell", "one")
  await Bun.sleep(50)
  expect(existsSync(socket)).toBe(false)
})

test("a background command keeps its proxy until it exits", async () => {
  await plugin.before("shell", { command: "true" }, "one")
  const socket = socketOf(await plugin.command("one"))!
  await plugin.after("shell", "one", { status: "running", shellID: "sh_1" })
  expect(existsSync(socket)).toBe(true)
  await plugin.emit("shell.exited", { id: "sh_1" })
  await Bun.sleep(50)
  expect(existsSync(socket)).toBe(false)
})
