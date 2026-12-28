import { lookup } from "node:dns/promises"
import { createServer, request, type ServerResponse } from "node:http"
import { BlockList, connect, isIP, type Socket } from "node:net"
import os from "node:os"
import type { Duplex } from "node:stream"

export type ProxyOptions = {
  socket: string
  allow: (host: string, port: number, signal: AbortSignal) => Promise<boolean>
  resolve?: (host: string) => Promise<string | undefined>
}

const local = new BlockList()
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["198.51.100.0", 24], ["203.0.113.0", 24],
] as const)
  local.addSubnet(address, prefix, "ipv4")
for (const [address, prefix] of [
  // Some of these prefixes carry an IPv4 address, which may be a private one.
  ["::", 96], ["::ffff:0:0:0", 96], ["64:ff9b:1::", 48], ["2001::", 32], ["fc00::", 7], ["fec0::", 10], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2002::", 16],
  ["100::", 64], ["2001:2::", 48], ["2001:10::", 28], ["2001:20::", 28], ["2001:db8::", 32],
] as const)
  local.addSubnet(address, prefix, "ipv6")

const family = (address: string) => (isIP(address) === 6 ? "ipv6" : "ipv4")

function attached() {
  const near = new BlockList()
  for (const { cidr } of Object.values(os.networkInterfaces()).flatMap((items) => items ?? [])) {
    const [address, prefix] = cidr?.split("/") ?? []
    if (address) near.addSubnet(address, Number(prefix), family(address))
  }
  return near
}

export function isPrivate(address: string) {
  return local.check(address, family(address)) || attached().check(address, family(address))
}

export async function publicAddress(host: string) {
  const addresses = await lookup(host, { all: true }).catch(() => [])
  if (addresses.some((item) => isPrivate(item.address))) return undefined
  return addresses[0]?.address
}

export async function startProxy({ socket, allow, resolve = publicAddress }: ProxyOptions) {
  // Ask before resolving: a DNS query for an unapproved name could itself carry data out.
  async function route(name: string, port: number, client: ServerResponse | Duplex) {
    // One host, however it is written: `127.1` and `0x7f000001` are addresses, and a trailing dot changes nothing.
    const host = URL.parse(`http://${name.includes(":") ? `[${name}]` : name}`)?.hostname.replace(/^\[|\]$|\.+$/g, "")
    if (!host) return undefined
    const gone = new AbortController()
    client.once("close", () => gone.abort())
    if (isIP(host) && isPrivate(host)) return undefined
    if (!(await allow(host, port, gone.signal))) return undefined
    const address = await resolve(host)
    return gone.signal.aborted || client.destroyed ? undefined : address
  }

  const refuse = (response: ServerResponse) => response.writeHead(403).end("Blocked by the sandbox")

  const server = createServer(async (incoming, response) => {
    try {
      const url = new URL(incoming.url ?? "")
      if (url.protocol !== "http:") return refuse(response)
      const port = Number(url.port || 80)
      const address = await route(url.hostname.replace(/^\[|\]$/g, ""), port, response)
      if (!address) return refuse(response)
      const headers = { ...incoming.headers, host: url.host }
      const options = { host: address, port, method: incoming.method, path: url.pathname + url.search, headers }
      const outgoing = request(options, (reply) => {
        response.writeHead(reply.statusCode ?? 502, reply.headers)
        reply.pipe(response)
      })
      outgoing.on("error", () => response.destroy())
      response.on("close", () => outgoing.destroy())
      incoming.pipe(outgoing)
    } catch {
      refuse(response)
    }
  })

  server.on("connect", async (incoming, client: Duplex, head: Buffer) => {
    client.on("error", () => client.destroy())
    const reject = () => client.end("HTTP/1.1 403 Forbidden\r\n\r\n")
    // Reading is what notices a client that left. It sends nothing before our answer.
    const early: Buffer[] = [head]
    let held = head.length
    const keep = (data: Buffer) => {
      early.push(data)
      if ((held += data.length) > 65536) client.destroy()
    }
    const leave = () => client.destroy()
    client.on("data", keep).on("end", leave)
    try {
      const url = new URL(`tcp://${incoming.url}`)
      const port = Number(url.port)
      if (!port) return reject()
      const address = await route(url.hostname.replace(/^\[|\]$/g, ""), port, client)
      if (!address) return reject()
      const upstream = connect(port, address, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n")
        client.off("data", keep).off("end", leave)
        for (const data of early) upstream.write(data)
        upstream.pipe(client).pipe(upstream)
      })
      upstream.on("error", () => client.destroy())
      client.on("close", () => upstream.destroy())
    } catch {
      reject()
    }
  })

  const open = new Set<Socket>()
  server.on("connection", (client) => {
    open.add(client)
    client.on("close", () => open.delete(client))
  })

  await new Promise<void>((done, failed) => server.once("error", failed).listen(socket, done))
  return {
    close() {
      server.close()
      for (const client of open) client.destroy()
    },
  }
}
