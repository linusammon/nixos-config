import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { BlockList, connect, createServer, isIP, type Socket } from "node:net"
import os from "node:os"
import path from "node:path"
import { isPrivate, startProxy } from "../sandbox/proxy.ts"
import { bwrapArgs } from "../sandbox/bwrap.ts"
import { clone } from "./repo.ts"

const copy = clone()
const project = copy.work

let root: string, server: ReturnType<typeof Bun.serve>
const asked: string[] = []
const proxies: Array<{ close: () => void }> = []

beforeAll(() => {
  root = mkdtempSync("/tmp/opencode/proxy-")
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("reached-server") })
})

afterAll(() => {
  proxies.forEach((proxy) => proxy.close())
  server.stop(true)
  rmSync(root, { recursive: true, force: true })
})

// `resolve` stands in for DNS, so a test host can lead to the local server.
async function curl(url: string, allowed: boolean, resolve?: (host: string) => Promise<string | undefined>, flags = "") {
  const socket = path.join(root, `${proxies.length}.sock`)
  const allow = async (host: string, port: number) => (asked.push(`${host}:${port}`), allowed)
  proxies.push(await startProxy({ socket, allow, resolve }))
  const proxy = { socket, socat: realpathSync(Bun.which("socat")!) }
  // `--noproxy` sends even local addresses to the proxy, as a command bent on reaching them would.
  const command = `curl -s -m 5 --noproxy "" ${flags} -w ' %{http_code}' ${url}`
  const child = Bun.spawn(bwrapArgs({ clone: copy, proxy, command }), { stdout: "pipe" })
  return (await new Response(child.stdout).text()).trim()
}

const local = async () => "127.0.0.1"

test("an allowed host is reached", async () => {
  expect(await curl(`http://example.test:${server.port}/`, true, local)).toBe("reached-server 200")
  expect(asked.at(-1)).toBe(`example.test:${server.port}`)
})

test("an allowed host is reached through a tunnel", async () => {
  const result = await curl(`http://example.test:${server.port}/`, true, local, "--proxytunnel")
  expect(result).toBe("reached-server 200")
})

test("a denied host is not reached", async () => {
  const result = await curl(`http://example.test:${server.port}/`, false, local)
  expect(result).not.toContain("reached-server")
  expect(result).toEndWith("403")
})

test("an allowed name leading to this machine is refused", async () => {
  const result = await curl(`http://localhost:${server.port}/`, true)
  expect(result).not.toContain("reached-server")
  expect(result).toEndWith("403")
})

test("a private address is refused without asking", async () => {
  const before = asked.length
  expect(await curl(`http://127.0.0.1:${server.port}/`, true)).toEndWith("403")
  expect(asked.length).toBe(before)
})

describe("private addresses", () => {
  test.each(["127.0.0.1", "10.0.0.1", "172.22.120.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "::1", "::", "::7f00:1", "64:ff9b:1::1", "2001::1", "fe80::1", "fd00::1", "fec0::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1",
    "192.88.99.1", "100::1", "2001:2::1", "2001:10::1", "2001:20::1", "2001:db8::1"])("%s", (address) =>
    expect(isPrivate(address)).toBe(true),
  )
  test.each(["1.1.1.1", "140.82.112.21", "2606:4700::1111"])("%s is public", (address) =>
    expect(isPrivate(address)).toBe(false),
  )
})

test.each(["", "--proxytunnel"])("giving up while the user is asked withdraws the question %s", async (flags) => {
  const socket = path.join(root, `${proxies.length}.sock`)
  let withdrawn = false
  const allow = (_host: string, _port: number, signal: AbortSignal) =>
    new Promise<boolean>((done) => signal.addEventListener("abort", () => ((withdrawn = true), done(false))))
  proxies.push(await startProxy({ socket, allow }))
  const proxy = { socket, socat: realpathSync(Bun.which("socat")!) }
  const command = `curl -s -m 1 ${flags} http://example.test/`
  await Bun.spawn(bwrapArgs({ clone: copy, proxy, command })).exited
  await Bun.sleep(300)
  expect(withdrawn).toBe(true)
})

test("every trailing dot is dropped from a host", async () => {
  const socket = path.join(root, `${proxies.length}.sock`)
  const hosts: string[] = []
  proxies.push(await startProxy({ socket, allow: async (host) => (hosts.push(host), false) }))
  for (const head of ["CONNECT example.test..:443", "GET http://example.test../"])
    await new Promise<void>((done) => {
      void Bun.connect({
        unix: socket,
        socket: {
          open: (client) => void client.write(`${head} HTTP/1.1\r\nHost: example.test\r\n\r\n`),
          data: () => done(),
          close: () => done(),
        },
      })
    })
  expect(hosts).toEqual(["example.test", "example.test"])
})

test("the firewall refuses what the proxy does", () => {
  const nix = readFileSync(path.join(import.meta.dirname, "../../opencode.nix"), "utf8")
  const list = new BlockList()
  for (const [, family, set] of nix.matchAll(/(ip6?) daddr \{ ([^}]*) \} reject/g))
    for (const range of set!.split(",")) {
      const [address, prefix] = range.trim().split("/")
      list.addSubnet(address!, Number(prefix), family === "ip6" ? "ipv6" : "ipv4")
    }
  const source = readFileSync(path.join(import.meta.dirname, "../sandbox/proxy.ts"), "utf8")
  for (const [, address] of source.matchAll(/\["([0-9a-f.:]+)", \d+\]/g))
    expect([address, list.check(address!, isIP(address!) === 6 ? "ipv6" : "ipv4")]).toEqual([address, true])
})

test("the addresses of this machine and the subnets it is on are private", () => {
  const spy = spyOn(os, "networkInterfaces").mockReturnValue({
    eth0: [{ cidr: "93.184.216.34/24" }, { cidr: "2a00:1450:4001:80b::5/64" }],
  } as never)
  try {
    for (const address of ["93.184.216.34", "93.184.216.1", "::ffff:93.184.216.1", "2a00:1450:4001:80b::1"])
      expect([address, isPrivate(address)]).toEqual([address, true])
    expect(isPrivate("93.184.217.1")).toBe(false)
  } finally {
    spy.mockRestore()
  }
})

async function held() {
  const connections: Socket[] = []
  const target = createServer((socket) => connections.push(socket))
  await new Promise<void>((done) => target.listen(0, "127.0.0.1", done))
  const socket = path.join(root, `${proxies.length}.sock`)
  let release!: () => void
  const released = new Promise<void>((done) => (release = done))
  let asking!: () => void
  const resolving = new Promise<void>((done) => (asking = done))
  const resolve = async () => (asking(), await released, "127.0.0.1")
  const proxy = await startProxy({ socket, allow: async () => true, resolve })
  proxies.push(proxy)
  const send = (method: string) => {
    const { port } = target.address() as { port: number }
    const name = method === "CONNECT" ? `example.test:${port}` : `http://example.test:${port}/`
    const client = connect(socket, () => client.write(`${method} ${name} HTTP/1.1\r\nHost: example.test\r\n\r\n`))
    client.on("error", () => {})
    return client
  }
  return { connections, target, proxy, release, resolving, send }
}

test.each(["CONNECT", "GET"])("a client that left while the name was resolved is not connected %s", async (method) => {
  const { connections, target, release, resolving, send } = await held()
  const client = send(method)
  await resolving
  client.destroy()
  await Bun.sleep(100)
  release()
  await Bun.sleep(200)
  expect(connections.length).toBe(0)
  target.close()
})

test.each(["CONNECT", "GET"])("closing the proxy closes what it connected %s", async (method) => {
  const { connections, target, proxy, release, send } = await held()
  release()
  send(method)
  await Bun.sleep(200)
  expect(connections.length).toBe(1)
  let closed = false
  connections[0]!.on("close", () => (closed = true)).on("error", () => {}).resume()
  proxy.close()
  await Bun.sleep(200)
  expect(closed).toBe(true)
  target.close()
})
