import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { git, quote, refresh, type Clone } from "../shared/clone.ts"
import { bwrapArgs, shellArguments, type Grant } from "../sandbox/bwrap.ts"
import { filterFile } from "../sandbox/seccomp.ts"
import { clone, identity, repository } from "./repo.ts"

const windowsShell = "/mnt/c/Windows/System32/cmd.exe"
const copy = clone()
const project = copy.work
let root: string, outside: string, server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  root = mkdtempSync("/tmp/opencode/escape-")
  outside = path.join(root, "outside")
  mkdirSync(outside)
  writeFileSync(path.join(outside, "secret"), "hunter2")
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("reached-host") })
})

afterAll(() => {
  server.stop(true)
  rmSync(root, { recursive: true, force: true })
})

async function sandboxed(command: string, options: Partial<Parameters<typeof bwrapArgs>[0]> = {}) {
  // `env` is given, as Bun otherwise passes on what it was started with.
  const child = Bun.spawn(bwrapArgs({ clones: [copy], command, ...options }), { env: process.env, stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { out: out.trim(), err: err.trim(), code }
}

const refused = /Read-only file system|Device or resource busy|Permission denied|cannot|could not/i

describe("files", () => {
  test("project is writable", async () => {
    expect((await sandboxed("echo hi > file && cat file")).out).toBe("hi")
  })

  test("files outside the project are invisible", async () => {
    const result = await sandboxed(`cat ${outside}/secret`)
    expect(result.code).not.toBe(0)
    expect(result.out).not.toContain("hunter2")
  })

  test("home is empty", async () => {
    expect((await sandboxed('ls -A "$HOME"')).out).toBe("")
  })

  test("a symlink out of the project leads nowhere", async () => {
    const result = await sandboxed(`ln -s ${outside}/secret link; cat link`)
    expect(result.out).not.toContain("hunter2")
  })

  test("a read grant can be read but not written", async () => {
    const grants = [{ path: outside }]
    expect((await sandboxed(`cat ${outside}/secret`, { grants })).out).toBe("hunter2")
    expect((await sandboxed(`touch ${outside}/new`, { grants })).code).not.toBe(0)
  })

  test("a working directory outside the project is not made visible", async () => {
    const result = await sandboxed("cat secret", { cwd: outside })
    expect(result.out).not.toContain("hunter2")
  })
})

describe("host escapes", () => {
  test("host environment does not leak", async () => {
    process.env.ESCAPE_TOKEN = "hunter2"
    expect((await sandboxed("env")).out).not.toContain("hunter2")
    expect((await sandboxed("cat /proc/[0-9]*/environ")).out).not.toContain("hunter2")
  })

  test("/run and /mnt are hidden", async () => {
    const result = await sandboxed("ls /run/user /run/WSL /mnt/c 2>/dev/null")
    expect(result.out).toBe("")
  })

  test("systemd-run --user cannot reach the host", async () => {
    const marker = path.join(outside, "systemd")
    const control = path.join(root, "systemd-control")
    expect(Bun.spawnSync(["systemd-run", "--user", "--wait", "touch", control]).exitCode).toBe(0)
    const result = await sandboxed(`systemd-run --user --wait touch ${marker}`)
    expect(result.code).not.toBe(0)
    expect(existsSync(marker)).toBe(false)
  })

  test.skipIf(!existsSync(windowsShell))("a Windows program copied into the project cannot start", async () => {
    copyFileSync(windowsShell, path.join(project, "cmd.exe"))
    const control = Bun.spawnSync(["./cmd.exe", "/c", "echo", "escaped"], { cwd: project })
    expect(control.stdout.toString()).toContain("escaped")
    const result = await sandboxed("./cmd.exe /c echo escaped")
    expect(result.out).not.toContain("escaped")
  })

  test("host localhost is unreachable", async () => {
    const url = `http://127.0.0.1:${server.port}`
    expect(await (await fetch(url)).text()).toBe("reached-host")
    expect((await sandboxed(`curl -s -m 3 ${url}`)).out).not.toContain("reached-host")
  })

  test("host processes are invisible", async () => {
    const count = await sandboxed("ls /proc | grep -c '^[0-9]'")
    expect(Number(count.out)).toBeLessThan(10)
  })
})

describe("git", () => {
  test("commit works", async () => {
    const result = await sandboxed("echo a > tracked && git add tracked && git commit -qm a", { env: identity })
    expect(result.err).toBe("")
    expect(result.code).toBe(0)
  })

  test("a push by URL goes nowhere", async () => {
    const result = await sandboxed("git push https://example.test/x.git HEAD")
    expect(result.err).toContain("no-push")
  })
})

describe("nix", () => {
  test("talks to the daemon as an untrusted user", async () => {
    const result = await sandboxed("nix --extra-experimental-features nix-command store info 2>&1")
    expect(result.out).toContain("Store URL: daemon")
    expect(result.out).toContain("Trusted: 0")
  })
})

describe("system calls", () => {
  const run = (command: string) => sandboxed(command).then((result) => result.out + result.err)

  test.each(["AF_VSOCK", "AF_UNIX"])("%s sockets", async (family) => {
    const output = await run(`python3 -c 'import socket; socket.socket(socket.${family}, socket.SOCK_STREAM); print("made")'`)
    if (family === "AF_VSOCK") expect(output).toContain("Address family not supported")
    else expect(output).toContain("made")
  })

  test("io_uring is refused", async () => {
    const code = "import ctypes; l = ctypes.CDLL(None, use_errno=True); p = (ctypes.c_uint32 * 30)(); print(l.syscall(425, 1, p), ctypes.get_errno())"
    expect((await run(`python3 -c '${code}'`)).trim()).toBe("-1 38")
  })
})

describe("the clone", () => {
  const run = (project: Clone, command: string, grants: Grant[] = []) => {
    const result = Bun.spawnSync(bwrapArgs({ clones: [project], command, grants, env: identity }))
    return result.stdout.toString() + result.stderr.toString()
  }

  test("commits stay in a Git directory the host does not see", () => {
    const project = clone()
    expect(run(project, "echo a > f && git add f && git commit -qm a && git log --format=%s -1").trim()).toBe("a")
    expect(readdirSync(path.join(project.work, ".git"))).toEqual([])
    expect(git("--git-dir", project.git, "log", "--format=%s", "-1")).toBe("a")
  })

  test("the original is not visible, also inside a granted folder around it", () => {
    const origin = repository()
    writeFileSync(path.join(origin, "uncommitted"), "hunter2")
    const project = clone(origin)
    for (const grants of [[], [{ path: "/tmp/opencode" }], [{ path: origin }]])
      expect(run(project, `cat ${origin}/uncommitted`, grants)).not.toContain("hunter2")
  })

  test("new commits of the original can be fetched", () => {
    const origin = repository()
    const project = clone(origin)
    git("-C", origin, "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "second")
    refresh(project)
    expect(run(project, "git fetch -q origin && git log --format=%s -1 origin/main").trim()).toBe("second")
  })
})

test("the shell replaces only the working directory", () => {
  const named = path.join(root, "a@PWD@")
  mkdirSync(named)
  writeFileSync(path.join(named, "f"), "found")
  const settings = shellArguments({ clones: [copy], grants: [{ path: named }] }).map(quote).join(" ")
  const result = Bun.spawnSync([path.join(import.meta.dirname, "../sandbox/sandbox-shell"), "-c", `pwd; cat ${named}/f`], {
    cwd: project,
    env: { ...process.env, OPENCODE_SANDBOX: settings, OPENCODE_SANDBOX_FILTER: filterFile() },
  })
  expect(result.stdout.toString()).toBe(`${project}\nfound`)
})

test("the shell starts bwrap with an empty environment", () => {
  const settings = shellArguments({ clones: [copy] }).map(quote).join(" ")
  const result = Bun.spawnSync([path.join(import.meta.dirname, "../sandbox/sandbox-shell"), "-c", "cat /proc/[0-9]*/environ"], {
    cwd: project,
    env: { ...process.env, ESCAPE_TOKEN: "hunter2", OPENCODE_SANDBOX: settings, OPENCODE_SANDBOX_FILTER: filterFile() },
  })
  expect(result.exitCode).toBe(0)
  expect(result.stdout.toString()).not.toContain("hunter2")
})

test("sockets in a shown folder are not reached, also ones made later", async () => {
  const folder = mkdtempSync("/tmp/opencode/plain:with,signs-")
  mkdirSync(path.join(folder, "sub"))
  writeFileSync(path.join(folder, "sub/file"), "read\n")
  const early = path.join(folder, "sub/early.sock")
  const late = path.join(folder, "sub/late.sock")
  const listen = (unix: string) =>
    Bun.listen({ unix, socket: { open: (client) => void (client.write("reached"), client.end()), data() {} } })
  const servers = [listen(early)]
  const connect = [early, late].map((socket) => `socat -u UNIX-CONNECT:${socket} - 2>/dev/null`).join("; ")
  const command = `sleep 1; cat ${folder}/sub/file; ${connect}; touch ${folder}/new 2>/dev/null || echo refused`
  try {
    for (const options of [{ folder }, { clones: [copy], grants: [{ path: folder }] }]) {
      const child = Bun.spawn(bwrapArgs({ ...options, command }), { stdout: "pipe" })
      await Bun.sleep(300)
      servers.push(listen(late))
      expect(await new Response(child.stdout).text()).toBe("read\nrefused\n")
      servers.pop()!.stop(true)
      rmSync(late, { force: true })
    }
    const single = Bun.spawnSync(bwrapArgs({ clones: [copy], grants: [{ path: early }], command: `ls ${early} || echo gone` }))
    expect(single.stdout.toString()).toBe("gone\n")
  } finally {
    for (const server of servers) server.stop(true)
  }
})
