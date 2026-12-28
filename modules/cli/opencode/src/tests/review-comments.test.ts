import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import path from "node:path"
import { applyReplies, notePlace, verdict } from "../review/comments.ts"
import { parseSession, reviewRange, savedSession } from "../review/tuicr.ts"
import { git, printable, printableName } from "../shared/clone.ts"
import { describe } from "../shared/host.ts"
import { commit, repository } from "./repo.ts"

test("the saved review decides", () => {
  const session = {
    updated_at: "",
    files: { a: { reviewed: true, line_comments: { "3": [{ id: "c", content: "why" }] } }, b: { reviewed: false } },
  }
  expect(verdict(session, ["a", "b", "c"]).comments).toMatchObject([{ file: "a", line: "3", text: "why" }])
  expect(verdict(session, ["a", "b", "c"]).unreviewed).toEqual(["b", "c"])
  expect(verdict(undefined, ["a"]).unreviewed).toEqual(["a"])
})

const numbered = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`)

function committed(directory: string, lines: string[]) {
  writeFileSync(path.join(directory, "f"), `${lines.join("\n")}\n`)
  return commit(directory, "f")
}

test("a line is followed through the agent's changes", () => {
  const directory = repository()
  const fork = git("-C", directory, "rev-parse", "HEAD")
  const before = committed(directory, numbered)
  const after = committed(directory, ["new", "new", ...numbered.with(19, "changed")])
  const place = notePlace(directory, fork, before, after)
  expect(place("f", 10)).toBe(12)
  expect(place("f", 20)).toBe(22)
  expect(place("gone", 1)).toBeUndefined()
})

test("a line the review does not show is not used", () => {
  const directory = repository()
  const fork = committed(directory, numbered)
  const before = committed(directory, numbered.with(4, "one"))
  const after = committed(directory, numbered.with(4, "two"))
  const place = notePlace(directory, fork, before, after)
  expect(place("f", 5)).toBe(5)
  expect(place("f", 30)).toBeUndefined()
})

test("a placed note is a line comment, and not an open one", () => {
  const comment = { id: "k", content: "why?", author: "user", side: "new" }
  const session = { updated_at: "", files: { f: { reviewed: false, line_comments: { "3": [comment] } } } }
  const { comments } = verdict(session, ["f"])
  applyReplies(session, comments, [{ id: 1, reply: "done" }], () => 7)
  expect(session.files.f.line_comments).toMatchObject({ "3": [], "7": [{ author: "agent", content: "You: why?\nAgent: done" }] })
  expect(verdict(session, ["f"]).comments).toEqual([])
})

const comment = (id: string, content: string, author = "user") => ({ id, content, author, comment_type: "note", commit_id: "old" })

const session = (range: string[]) => ({
  updated_at: "2",
  revision_spec: "spec",
  commit_range: range,
  review_comments: [comment("old", "Agent note", "agent")],
  files: {
    a: { reviewed: true, reviewed_diffs: [1], file_comments: [], line_comments: { "12": [comment("k", "why?")] } },
    b: { reviewed: true, reviewed_diffs: [2], file_comments: [], line_comments: {} },
  },
})

test("only a review saved for these exact commits counts", () => {
  const directory = mkdtempSync("/tmp/opencode/sessions-")
  mkdirSync(path.join(directory, "x"))
  writeFileSync(path.join(directory, "x/one.json"), JSON.stringify(session(["a", "b"])))
  expect(savedSession(directory, "spec", ["b", "a"])).toBeDefined()
  expect(savedSession(directory, "spec", ["a", "c"])).toBeUndefined()
})

test("replies replace the comments, and commented files are to be read again", () => {
  const saved = session(["a"])
  const { comments } = verdict(saved, ["a", "b"])
  expect(comments).toEqual([{ key: "k", file: "a", line: "12", text: "why?" }])
  applyReplies(saved, comments, [{ id: 1, reply: "now\u001b[2J\u2028\u2029reused" }])
  expect(saved.files.a.reviewed).toBe(false)
  expect(saved.files.a.reviewed_diffs).toEqual([])
  expect(saved.files.b.reviewed).toBe(true)
  expect(saved.files.a.line_comments).toEqual({ "12": [] })
  expect(saved.review_comments).toEqual([])
  const notes = saved.files.a.file_comments as Array<{ author: string; content: string }>
  // The tool hides a comment of a commit no longer in the range.
  expect((notes[0] as { commit_id?: string | null }).commit_id).toBeNull()
  expect(notes.map((note) => [note.author, note.content])).toEqual([["agent", "You (line 12): why?\nAgent: now [2J reused"]])
  expect(verdict(saved, ["a", "b"]).comments).toEqual([])
})

test("large numbers in a saved review survive rewriting it", () => {
  const text = '{"content_hash":18446744073709551557,"small":3}'
  expect(JSON.stringify(parseSession(text))).toBe(text)
})

test("a review is opened under the same name each round", () => {
  expect(reviewRange("main")).toBe("refs/heads/main..refs/agent/main")
})

test("text to be printed keeps only its newlines, and a cleaned name does not pass as another", () => {
  expect(printable("a\u001b[2J\r\n\u202eb\u2028c\u2029\rd\te")).toBe("a\ufffd[2J\n\ufffdb\ufffdc\ufffd\ufffdd e")
  expect(printableName("a\u200bb")).toBe("a\ufffdb")
  expect(printableName("a\nb")).toBe("a\ufffdb")
  expect(printableName("a ")).toBe('"a "')
  expect(describe({ key: "k", file: "a\nb", text: "why" }, 0)).toBe("1. a\ufffdb: why")
})

test("a line is followed without textconv, and a filename is no pattern", () => {
  const directory = repository()
  const fork = git("-C", directory, "rev-parse", "HEAD")
  const file = ":(exclude)f"
  const write = (lines: string[]) => (writeFileSync(path.join(directory, file), lines.join("\n")), commit(directory, "c"))
  writeFileSync(path.join(directory, ".gitattributes"), "* diff=first\n")
  git("-C", directory, "config", "diff.first.textconv", "head -n1")
  const before = write(numbered)
  const after = write(["new", ...numbered])
  expect(notePlace(directory, fork, before, after)(file, 10)).toBe(11)
})
