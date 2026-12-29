import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { bwrapArgs } from "../sandbox/bwrap.ts"
import { load } from "./harness.ts"

test("the temporary folder is writable for commands and file tools", async () => {
  const plugin = await load()
  const temporary = process.env.OPENCODE_SANDBOX_TMP!
  const file = path.join(temporary, "file")
  expect((await plugin.permission("edit", [file])).effect).toBe("allow")
  expect(plugin.asked).toEqual([])
  expect(await plugin.command("call")).toContain(`'--bind' '${temporary}' '${temporary}'`)
  Bun.spawnSync(bwrapArgs({ clones: [plugin.clone], temporary, command: `echo kept > ${file}` }))
  expect(readFileSync(file, "utf8")).toBe("kept\n")
  await plugin.close()
})
