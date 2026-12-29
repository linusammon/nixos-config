import { expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { apply, changedFiles, hidden, refusal, removed, special } from "../review/gates.ts"
import { openTool } from "../review/tuicr.ts"
import { git } from "../shared/clone.ts"
import { commit, repository } from "./repo.ts"

function committed(directory: string, file: string) {
  writeFileSync(path.join(directory, file), `${file}\n`)
  return commit(directory, file)
}

test("a file added and removed again is noticed", () => {
  const directory = repository()
  const base = git("-C", directory, "rev-parse", "HEAD")
  writeFileSync(path.join(directory, "secret"), "x")
  writeFileSync(path.join(directory, "kept"), "x")
  commit(directory, "add")
  rmSync(path.join(directory, "secret"))
  const head = commit(directory, "remove")
  expect(hidden(directory, base, head)).toEqual(["secret"])
  expect(refusal(directory, base, head)).toContain("secret")
})

test("a moved branch is refused", () => {
  const directory = repository()
  git("-C", directory, "checkout", "-q", "-b", "other")
  writeFileSync(path.join(directory, "a"), "x")
  const head = commit(directory, "a")
  git("-C", directory, "checkout", "-q", "main")
  writeFileSync(path.join(directory, "b"), "x")
  expect(refusal(directory, commit(directory, "b"), head)).toContain("moved")
})

function rewritten() {
  const directory = repository()
  const fork = git("-C", directory, "rev-parse", "HEAD")
  const approved = committed(directory, "a")
  git("-C", directory, "checkout", "-q", "-b", "agent", fork)
  const head = committed(directory, "b")
  git("-C", directory, "checkout", "-q", "main")
  return { directory, approved, head }
}

test("approved commits that are not pushed may be replaced", () => {
  const { directory, approved, head } = rewritten()
  expect(refusal(directory, approved, head, [approved])).toBeUndefined()
  expect(removed(directory, approved, head)).toEqual(["a"])
})

test("the user's own commits may not", () => {
  const { directory, approved, head } = rewritten()
  expect(refusal(directory, approved, head, [])).toContain("moved")
  const own = committed(directory, "own")
  expect(refusal(directory, own, head, [approved])).toContain("moved")
})

test("nor pushed ones", () => {
  const { directory, approved, head } = rewritten()
  git("-C", directory, "update-ref", "refs/remotes/origin/main", approved)
  expect(refusal(directory, approved, head, [approved])).toContain("pushed")
})

test("replacing commits keeps uncommitted work, or changes nothing", () => {
  const { directory, approved, head } = rewritten()
  writeFileSync(path.join(directory, "a"), "edited\n")
  expect(() => apply(directory, "main", approved, head)).toThrow()
  expect(git("-C", directory, "rev-parse", "HEAD")).toBe(approved)
  git("-C", directory, "checkout", "-q", "a")
  writeFileSync(path.join(directory, "mine"), "kept\n")
  apply(directory, "main", approved, head)
  expect(git("-C", directory, "rev-parse", "HEAD")).toBe(head)
  expect(readFileSync(path.join(directory, "mine"), "utf8")).toBe("kept\n")
})

test("staged changes stop the apply, on any branch", () => {
  const { directory, approved, head } = rewritten()
  writeFileSync(path.join(directory, "mine"), "staged\n")
  git("-C", directory, "add", "mine")
  expect(() => apply(directory, "main", approved, head)).toThrow("staged")
  git("-C", directory, "checkout", "-q", "-b", "elsewhere")
  expect(() => apply(directory, "main", approved, head)).toThrow("staged")
  expect(git("-C", directory, "rev-parse", "main")).toBe(approved)
  expect(git("-C", directory, "diff", "--cached", "--name-only")).toBe("mine")
})

test("a renamed file is one file to review", () => {
  const directory = repository()
  writeFileSync(path.join(directory, "old"), "a\nb\nc\n")
  const base = commit(directory, "old")
  renameSync(path.join(directory, "old"), path.join(directory, "new"))
  expect(changedFiles(directory, base, commit(directory, "rename"))).toEqual(["new"])
})

test("every mode change is listed", () => {
  const raw = [":100755 100644 a b M\tx", ":120000 100644 a b T\ty", ":100644 100644 a b M\tz", ":000000 100644 0 b A\tn"]
  expect(special(raw.join("\n"))).toEqual(raw.slice(0, 2))
})

test("a removed submodule is listed, a removed file is not", () => {
  const raw = [":160000 000000 a 0 D\ts", ":100644 000000 a 0 D\tf", ":120000 000000 a 0 D\tl"]
  expect(special(raw.join("\n"))).toEqual([raw[0]!])
})

test("a symlink with a new target is listed", () => {
  const raw = ":120000 120000 a b M\tlink"
  expect(special(raw)).toEqual([raw])
})

function ignored() {
  const directory = repository()
  writeFileSync(path.join(directory, ".gitmodules"), '[submodule "n"]\n\tpath = s\n\turl = ./x\n\tignore = all\n')
  git("-C", directory, "config", "diff.ignoreSubmodules", "all")
  mkdirSync(path.join(directory, "s"))
  const point = (digit: string) => {
    git("-C", directory, "update-index", "--add", "--cacheinfo", `160000,${digit.repeat(40)},s`)
    git("-C", directory, "-c", "commit.gpgsign=false", "commit", "-q", "-m", digit)
    return git("-C", directory, "rev-parse", "HEAD")
  }
  git("-C", directory, "add", ".gitmodules")
  return { directory, base: point("1"), point }
}

test("an ignored submodule is still a change", () => {
  const { directory, base, point } = ignored()
  const moved = point("2")
  expect(changedFiles(directory, base, moved)).toEqual(["s"])
  expect(hidden(directory, base, point("1"))).toEqual(["s"])
})

function shown(directory: string, base: string, head: string, format = "--name-only") {
  const bin = mkdtempSync("/tmp/opencode/tool-")
  writeFileSync(path.join(bin, "tuicr"), `#!/usr/bin/env bash\ngit diff ${format} ${base} ${head} > ${bin}/seen\n`)
  chmodSync(path.join(bin, "tuicr"), 0o755)
  const before = process.env.PATH
  process.env.PATH = `${bin}:${before}`
  try {
    openTool(directory, "spec", bin)
  } finally {
    process.env.PATH = before
  }
  return readFileSync(path.join(bin, "seen"), "utf8")
}

test("the review tool is shown ignored submodules", () => {
  const { directory, base, point } = ignored()
  expect(shown(directory, base, point("2"))).toBe("s\n")
})

test("also when only HEAD still names them", () => {
  const { directory, base, point } = ignored()
  const head = point("2")
  git("-C", directory, "rm", "-q", "--cached", ".gitmodules")
  rmSync(path.join(directory, ".gitmodules"))
  expect(shown(directory, base, head)).toBe("s\n")
})

test("also against inherited command line settings", () => {
  const { directory, base, point } = ignored()
  const head = point("2")
  process.env.GIT_CONFIG_PARAMETERS = "'diff.ignoreSubmodules'='all' 'submodule.n.ignore'='all'"
  try {
    expect(shown(directory, base, head)).toBe("s\n")
  } finally {
    delete process.env.GIT_CONFIG_PARAMETERS
  }
})

test("a staged file with a blank name stops the apply", () => {
  const { directory, approved, head } = rewritten()
  writeFileSync(path.join(directory, " "), "x")
  git("-C", directory, "add", " ")
  expect(() => apply(directory, "main", approved, head)).toThrow("staged")
})

test("filenames are listed as they are", () => {
  const directory = repository()
  const base = git("-C", directory, "rev-parse", "HEAD")
  writeFileSync(path.join(directory, " a"), "x")
  writeFileSync(path.join(directory, "\nb"), "x")
  expect(changedFiles(directory, base, commit(directory, "names"))).toEqual(["\nb", " a"])
})

test("the review tool is shown files without textconv", () => {
  const directory = repository()
  const base = git("-C", directory, "rev-parse", "HEAD")
  writeFileSync(path.join(directory, ".gitattributes"), "f diff=hide\n")
  git("-C", directory, "config", "diff.hide.textconv", "echo hidden #")
  writeFileSync(path.join(directory, "f"), "real\n")
  expect(shown(directory, base, commit(directory, "f"), "-p")).toContain("+real")
})

test("a branch checked out in another worktree is not moved", () => {
  const { directory, approved, head } = rewritten()
  git("-C", directory, "checkout", "-q", "-b", "elsewhere")
  git("-C", directory, "worktree", "add", "-q", mkdtempSync("/tmp/opencode/tree-"), "main")
  expect(() => apply(directory, "main", approved, head)).toThrow("another worktree")
  expect(git("-C", directory, "rev-parse", "main")).toBe(approved)
})

function applying(prepare: (directory: string) => void, change: (directory: string) => void) {
  const directory = repository()
  prepare(directory)
  writeFileSync(path.join(directory, "kept"), "kept")
  const base = commit(directory, "base")
  git("-C", directory, "checkout", "-q", "-b", "next")
  change(directory)
  git("-C", directory, "add", "-f", "-A")
  git("-C", directory, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "next")
  const head = git("-C", directory, "rev-parse", "HEAD")
  git("-C", directory, "checkout", "-q", "main")
  return { directory, base, head }
}

test("an ignored file is not replaced, also where a folder is to be", () => {
  for (const [ignored, added] of [["local", "local"], ["local", "local/inside"], ["local/mine", "local"]]) {
    const { directory, base, head } = applying(
      (directory) => writeFileSync(path.join(directory, ".gitignore"), "local\n"),
      (directory) => {
        mkdirSync(path.dirname(path.join(directory, added!)), { recursive: true })
        writeFileSync(path.join(directory, added!), "theirs")
      },
    )
    rmSync(path.join(directory, "local"), { recursive: true, force: true })
    mkdirSync(path.dirname(path.join(directory, ignored!)), { recursive: true })
    writeFileSync(path.join(directory, ignored!), "mine")
    expect(() => apply(directory, "main", base, head)).toThrow("would be replaced")
    expect(readFileSync(path.join(directory, ignored!), "utf8")).toBe("mine")
    expect(git("-C", directory, "rev-parse", "main")).toBe(base)
  }
})

test("a commit made after the comparison is not lost", () => {
  const { directory, base, head } = applying(() => {}, (directory) => writeFileSync(path.join(directory, "a"), "a"))
  const newer = commit(directory, "newer", "--allow-empty")
  expect(() => apply(directory, "main", base, head)).toThrow()
  expect(git("-C", directory, "rev-parse", "main")).toBe(newer)
})

test("applying keeps local changes, or changes nothing", () => {
  const { directory, base, head } = applying(
    () => {},
    (directory) => writeFileSync(path.join(directory, "a"), "a"),
  )
  writeFileSync(path.join(directory, "kept"), "edited")
  apply(directory, "main", base, head)
  expect(git("-C", directory, "status", "--porcelain")).toBe("M kept")
  expect(readFileSync(path.join(directory, "a"), "utf8")).toBe("a")

  const second = applying(() => {}, (directory) => writeFileSync(path.join(directory, "kept"), "theirs"))
  writeFileSync(path.join(second.directory, "kept"), "edited")
  expect(() => apply(second.directory, "main", second.base, second.head)).toThrow()
  expect(git("-C", second.directory, "rev-parse", "main")).toBe(second.base)
  expect(readFileSync(path.join(second.directory, "kept"), "utf8")).toBe("edited")
})

test("changes to .lfsconfig are refused", () => {
  const { directory, base, head } = applying(
    () => {},
    (directory) => writeFileSync(path.join(directory, ".lfsconfig"), "[lfs]\n\turl = http://example.test\n"),
  )
  expect(refusal(directory, base, head)).toContain(".lfsconfig")
})

test("changes to .gitattributes, or behind a linked .lfsconfig, are refused", () => {
  const attributes = applying(
    () => {},
    (directory) => {
      mkdirSync(path.join(directory, "sub"))
      writeFileSync(path.join(directory, "sub/.gitattributes"), "* filter=lfs\n")
    },
  )
  expect(refusal(attributes.directory, attributes.base, attributes.head)).toContain(".gitattributes")
  const linked = applying(
    (directory) => {
      writeFileSync(path.join(directory, "target"), "old")
      symlinkSync("target", path.join(directory, ".lfsconfig"))
    },
    (directory) => writeFileSync(path.join(directory, "target"), "new"),
  )
  expect(refusal(linked.directory, linked.base, linked.head)).toContain(".lfsconfig")
  const untouched = applying(
    (directory) => writeFileSync(path.join(directory, ".lfsconfig"), "kept"),
    (directory) => writeFileSync(path.join(directory, "a"), "a"),
  )
  expect(refusal(untouched.directory, untouched.base, untouched.head)).toBeUndefined()
})
