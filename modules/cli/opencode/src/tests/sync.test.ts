import { expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import path from "node:path"
import { bwrapArgs } from "../sandbox/bwrap.ts"
import { git, snapshot, snapshotRef } from "../shared/clone.ts"
import { load } from "./harness.ts"
import { clone, commit, repository } from "./repo.ts"

test("a snapshot holds uncommitted and new files, not ignored ones, and leaves the original as it was", () => {
  const origin = repository()
  const write = (name: string, text: string) => writeFileSync(path.join(origin, name), text)
  write(".gitignore", ".env\n")
  write("tracked", "old\n")
  commit(origin, "files")
  const project = clone(origin)
  write("tracked", "staged\n")
  git("-C", origin, "add", "tracked")
  write("tracked", "changed\n")
  write("new", "new\n")
  write(".env", "secret\n")
  const status = git("-C", origin, "status", "--porcelain")

  snapshot(project)

  const command = `git fetch -q origin ${snapshotRef} && git diff --name-only FETCH_HEAD~ FETCH_HEAD && git show FETCH_HEAD:tracked`
  const seen = Bun.spawnSync(bwrapArgs({ clones: [project], command }))
  expect(seen.stdout.toString()).toBe("new\ntracked\nchanged\n")
  expect(git("-C", origin, "status", "--porcelain")).toBe(status)
  expect(git("-C", origin, "for-each-ref", "refs/opencode")).toBe("")
})

test("a sync is asked for, and only a session answer is remembered", async () => {
  const plugin = await load()
  expect((await plugin.requestSync()).content).toContain("denied")
  plugin.answers.push("once", "session")
  for (let at = 0; at < 3; at++) expect((await plugin.requestSync()).content).toContain("git fetch")
  expect(plugin.asked).toHaveLength(3)
  await plugin.close()
})
