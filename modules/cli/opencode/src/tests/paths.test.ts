import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { decide, grantable, instructionLink, leavesProject } from "../sandbox/guard.ts"
import "./repo.ts"

let root: string, project: string, outside: string

beforeAll(() => {
  root = mkdtempSync("/tmp/opencode/guard-")
  project = path.join(root, "project")
  outside = path.join(root, "outside")
  mkdirSync(project)
  mkdirSync(outside)
  writeFileSync(path.join(outside, "secret"), "hunter2")
  symlinkSync(path.join(outside, "secret"), path.join(project, "link"))
  symlinkSync(path.join(outside, "missing"), path.join(project, "dangling"))
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

const clone = () => ({ work: project, origin: path.join(root, "origin") })
const check = (write: boolean, name: string) => decide(write, path.resolve(project, name), clone(), [])

test("project files are allowed", () => expect(check(true, "src/new.ts")).toBe("allow"))
test("a link out of the project asks", () => expect(check(false, "link")).toBe("ask"))
test("writing through a dangling link is denied", () => expect(check(true, "dangling")).toBe("deny"))
test("secrets are asked for like anything else", () => expect(check(false, path.join(os.homedir(), ".ssh/id_ed25519"))).toBe("ask"))
test("home can be asked for", () => expect(check(false, os.homedir())).toBe("ask"))

test.each([".git/HEAD", ".git/config", ".git", "sub/.git/config"])("writing %s is denied", (name) =>
  expect(check(true, name)).toBe("deny"),
)

test("a read grant does not allow writing, and never shows the original", () => {
  const grants = [{ path: root }]
  expect(decide(false, path.join(outside, "secret"), clone(), grants)).toBe("allow")
  expect(decide(true, path.join(outside, "secret"), clone(), grants)).toBe("deny")
  expect(decide(false, path.join(root, "origin/file"), clone(), grants)).toBe("deny")
})

test("a relative link is followed from where its directory really is", () => {
  mkdirSync(path.join(outside, "sub"))
  symlinkSync(path.join(outside, "sub"), path.join(project, "dir"))
  symlinkSync("../missing", path.join(outside, "sub/link"))
  expect(check(true, "dir/link")).toBe("deny")
})

test.each(["/", "/tmp", "/dev", "/sys/class", "/var/tmp", path.join(os.tmpdir(), "opencode-sandbox-x")])(
  "%s is never offered",
  (target) => expect(grantable(target)).toBe(false),
)

test("a very deep new path is still judged", () => expect(check(true, "d/".repeat(60) + "f")).toBe("allow"))

test("a link out of the project is not used by its name", () => {
  expect(leavesProject(path.join(project, "link"), project)).toBe(true)
  expect(leavesProject(path.join(project, "src"), project)).toBe(false)
})

test("an instruction file linking out of the project is noticed from below it", () => {
  mkdirSync(path.join(project, "deep/er"), { recursive: true })
  symlinkSync(path.join(outside, "secret"), path.join(project, "deep/AGENTS.md"))
  expect(instructionLink(path.join(project, "deep/er"), project)).toBe(path.join(project, "deep/AGENTS.md"))
  expect(instructionLink(project, project)).toBeUndefined()
})


test.each(["", "x", "x/host", "x/host/origin", "x/git", "x/git/config"])("clones/%s is never offered", (item) =>
  expect(grantable(path.join(realpathSync(process.env.OPENCODE_SANDBOX_CLONES!), item))).toBe(false),
)

test("a folder around the clones can be asked for", () => {
  const clones = realpathSync(process.env.OPENCODE_SANDBOX_CLONES!)
  expect(grantable(path.dirname(clones))).toBe(true)
})

test("another clone's files are never offered", () =>
  expect(grantable(path.join(realpathSync(process.env.OPENCODE_SANDBOX_CLONES!), "x/work"))).toBe(false))

test("a grant around the clones does not show them", () => {
  const clones = realpathSync(process.env.OPENCODE_SANDBOX_CLONES!)
  const grants = [{ path: path.dirname(clones) }]
  expect(decide(false, path.join(clones, "x/work/file"), clone(), grants)).toBe("deny")
})
