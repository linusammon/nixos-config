import { expect, test } from "bun:test"
import { chmodSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cut, receipt, summary } from "../review/summary.ts"
import { git } from "../shared/clone.ts"
import { commit, repository } from "./repo.ts"

function write(directory: string, file: string, content = `${file}\n`) {
  mkdirSync(path.dirname(path.join(directory, file)), { recursive: true })
  writeFileSync(path.join(directory, file), content)
}

const rev = (directory: string, commit = "HEAD") => git("-C", directory, "rev-parse", commit)
const short = (directory: string, commit: string) => git("-C", directory, "rev-parse", "--short", commit)

function rewritten(old: (directory: string) => void, next: (directory: string) => void) {
  const directory = repository()
  const fork = rev(directory)
  old(directory)
  const base = rev(directory)
  git("-C", directory, "checkout", "-q", "-b", "agent", fork)
  next(directory)
  const head = rev(directory)
  git("-C", directory, "checkout", "-q", "main")
  return { directory, base, head }
}

const added = (file: string, message: string, content?: string) => (directory: string) => {
  write(directory, file, content)
  commit(directory, message)
}

test("an amended and a new commit", () => {
  const { directory, base, head } = rewritten(added("README.md", "docs: add README", "a\nb\n"), (directory) => {
    added("README.md", "docs: add README", "a\nc\nd\n")(directory)
    added("lint.yml", "ci: add lint step")(directory)
  })
  const text = summary(directory, base, head, 80)
  expect(text).toStartWith(`${short(directory, base)} → ${short(directory, head)}\n1 amended · 1 new · 2 files · +3 −1\n`)
  expect(text).toMatch(/AMENDED\n\n  [0-9a-f]+ → [0-9a-f]+   docs: add README\n/)
  expect(text).toContain("\n    M README.md   +2 −1\n")
  expect(text).toContain(`\n  ${short(directory, head)}   ci: add lint step\n    A lint.yml    +1`)
  expect(text).not.toContain("DROPPED")
  expect(text).not.toContain("CHECK")
  expect(text).not.toContain("uncommitted")
  expect(text).not.toContain("by ")
})

test("a subject that is not unique is not paired", () => {
  const twice = (directory: string) => {
    added("a", "same")(directory)
    added("b", "same")(directory)
  }
  const { directory, base, head } = rewritten(twice, added("c", "same"))
  const text = summary(directory, base, head, 80)
  expect(text).not.toContain("AMENDED")
  expect(text).toContain("1 new · 2 dropped")
  expect(text).toContain("DROPPED")
  expect(text).toContain("undone   a (your change, not in the review)")
})

test("bodies, other authors and binary files", () => {
  const directory = repository()
  const base = rev(directory)
  write(directory, "bin", "\0\x01")
  const body = `${"word ".repeat(30)}end\u001b[2J`
  git("-C", directory, "add", "-A")
  git(
    "-C", directory, "-c", "commit.gpgsign=false", "commit", "-q", "--author=Eve\u202e <e@x>", "-m", "subject", "-m", body,
  )
  const text = summary(directory, base, rev(directory), 40)
  expect(text).toContain("  by Eve\ufffd <e@x>")
  expect(text).toContain("A bin   binary")
  expect(text).toContain("end\ufffd[2J")
  expect(text).not.toContain("\u001b")
  const wrapped = text.split("\n").filter((line) => line.startsWith("    word"))
  expect(wrapped.length).toBeGreaterThan(3)
  expect(Math.max(...wrapped.map((line) => line.length))).toBeLessThanOrEqual(40)
})

test("modes, symlinks, renames and uncommitted files", () => {
  const directory = repository()
  write(directory, "scripts/update.sh")
  write(directory, "old")
  const base = commit(directory, "base")
  chmodSync(path.join(directory, "scripts/update.sh"), 0o755)
  symlinkSync("old", path.join(directory, "link"))
  renameSync(path.join(directory, "old"), path.join(directory, "new"))
  const head = commit(directory, "change")
  write(directory, "mine/one")
  write(directory, "mine/two")
  const text = summary(directory, base, head, 80)
  expect(text).toContain("R old → new")
  expect(text).toContain("new symlink   link\n")
  expect(text).toContain("mode change   scripts/update.sh → executable")
  expect(text).toEndWith("Your 2 uncommitted files stay as they are.")
})

test("long paths are cut in the middle", () => {
  expect(cut("abcdefghijklmnop", 10)).toBe("abc…klmnop")
  const directory = repository()
  const base = rev(directory)
  write(directory, `${"deep/".repeat(20)}file.ts`)
  const text = summary(directory, base, commit(directory, "deep"), 50)
  const line = text.split("\n").find((line) => line.includes("file.ts"))!
  expect(line).toContain("…")
  expect([...line].length).toBeLessThanOrEqual(50)
})

test("the undo command takes the branch back, checked out or not", () => {
  const directory = repository()
  const base = rev(directory)
  git("-C", directory, "branch", "other")
  added("a", "a")(directory)
  const head = rev(directory)
  const undo = (text: string) => text.split("undo   ")[1]!
  const checkedOut = receipt(directory, "main", base, head)
  expect(checkedOut).toBe(`✓ Applied 1 commit, 1 file\n  undo   git reset --keep ${short(directory, base)}`)
  Bun.spawnSync(["sh", "-c", undo(checkedOut)], { cwd: directory })
  expect(rev(directory)).toBe(base)

  git("-C", directory, "update-ref", "refs/heads/other", head)
  const elsewhere = receipt(directory, "other", base, head)
  Bun.spawnSync(["sh", "-c", undo(elsewhere)], { cwd: directory })
  expect(rev(directory, "other")).toBe(base)
})
