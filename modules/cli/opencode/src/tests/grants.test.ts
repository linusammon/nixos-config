import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createGrants } from "../sandbox/grants.ts"
import { scan } from "../sandbox/guard.ts"
import "./repo.ts"

const a = { path: "/a", mode: "read" as const }
const b = { path: "/b", mode: "write" as const }

test("one call can be allowed several folders once", () => {
  const grants = createGrants()
  grants.addOnce("call", "root", a)
  grants.addOnce("call", "root", b)
  expect(grants.forCalls("root", "call")).toEqual([a, b])
  expect(grants.forCalls("root", "another")).toEqual([])
  grants.release("call")
  expect(grants.forCalls("root", "call")).toEqual([])
})

test.each(["execute", "shell", "read", "grep"])("what was allowed ahead goes to the next %s call only", (tool) => {
  const grants = createGrants()
  grants.addNext("session", "session", a)
  grants.addNext("session", "session", b)
  grants.claim("session", "other", "question")
  grants.claim("session", "first", tool)
  grants.claim("session", "second", tool)
  expect(grants.forCalls("session", "first")).toEqual([a, b])
  expect(grants.forCalls("session", "second")).toEqual([])
  grants.release("first")
  expect(grants.forCalls("session", "first")).toEqual([])
})

test("dropping a session forgets its grants", () => {
  const grants = createGrants()
  grants.addSession("root", a)
  grants.drop("root")
  expect(grants.forCalls("root")).toEqual([])
})

test("env files are found however deep", () => {
  const directory = mkdtempSync("/tmp/opencode/env-")
  const deep = path.join(directory, "a/b/c/d/e/f/node_modules")
  mkdirSync(deep, { recursive: true })
  writeFileSync(path.join(deep, ".env"), "x")
  expect(scan(directory)).toMatchObject({ files: [path.join(deep, ".env")], complete: true })
  expect(scan(directory, 3).complete).toBe(false)
})

test("the hidden original is not listed", () => {
  const directory = mkdtempSync("/tmp/opencode/env-")
  const origin = path.join(directory, "repo")
  mkdirSync(origin)
  writeFileSync(path.join(origin, ".env"), "x")
  expect(scan(directory, undefined, [origin]).files).toEqual([])
})
