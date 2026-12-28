import { Effect } from "effect"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Prompts } from "./prompts.ts"
import { startProxy } from "./proxy.ts"

export function createNetwork(prompts: Prompts) {
  const found = Bun.which("socat")
  const socat = process.env.OPENCODE_SANDBOX_SOCAT ?? (found ? realpathSync(found) : undefined)

  const hosts = new Set<string>()
  const hostsOnce = new Set<string>()
  const asking = new Map<string, { answer: Promise<boolean>; stop: AbortController; waiting: number }>()

  const askHost = (sessionID: string, callID: string, host: string) =>
    Effect.gen(function* () {
      const key = `${yield* prompts.findRoot(sessionID)} ${host}`
      const own = `${callID} ${host}`
      if (hosts.has(key) || hostsOnce.has(own)) return true
      const answer = yield* prompts.prompt(sessionID, `Allow network: ${host}`)
      if (answer === "session") hosts.add(key)
      if (answer === "once") hostsOnce.add(own)
      prompts.tell(callID, answer, `network: ${host}`)
      return answer === "session" || answer === "once"
    })

  const sockets = mkdtempSync(path.join(os.tmpdir(), "opencode-sandbox-"))
  const proxies = new Map<string, { sessionID: string; socket: string; server: ReturnType<typeof startProxy> }>()
  let opened = 0
  const closeProxy = (callID: string) => {
    const proxy = proxies.get(callID)
    proxies.delete(callID)
    void proxy?.server.then((server) => server.close()).catch(() => {})
    for (const key of hostsOnce) if (key.startsWith(`${callID} `)) hostsOnce.delete(key)
  }

  // Started from a tool call, whose context places its prompts where the user can see them.
  const openProxy = (sessionID: string, callID: string) =>
    Effect.gen(function* () {
      const context = yield* Effect.context<never>()
      const allow = (host: string, _port: number, signal: AbortSignal) => {
        const key = `${callID} ${host}`
        let question = asking.get(key)
        if (!question) {
          const stop = new AbortController()
          const answer = Effect.runPromiseWith(context)(askHost(sessionID, callID, host), { signal: stop.signal })
            .catch(() => false)
            .finally(() => asking.delete(key))
          asking.set(key, (question = { answer, stop, waiting: 0 }))
        }
        const current = question
        current.waiting++
        const leave = () => {
          if (--current.waiting === 0) current.stop.abort()
        }
        if (signal.aborted) leave()
        else signal.addEventListener("abort", leave)
        return current.answer
      }
      const socket = path.join(sockets, `${opened++}.sock`)
      const server = startProxy({ socket, allow })
      proxies.set(callID, { sessionID, socket, server })
      server.catch(() => proxies.delete(callID))
      yield* Effect.promise(() => server)
    })

  const background = new Map<string, string>()
  const exited = new Set<string>()

  return {
    socat,
    openProxy,
    proxyFor(callID: string) {
      const proxy = proxies.get(callID)
      return proxy && socat ? { socket: proxy.socket, socat } : undefined
    },
    commandEnded(callID: string, shellID?: string) {
      if (shellID !== undefined && !exited.has(shellID)) background.set(shellID, callID)
      else closeProxy(callID)
    },
    shellExited(shellID: string) {
      exited.add(shellID)
      const callID = background.get(shellID)
      if (callID) closeProxy(callID)
      background.delete(shellID)
    },
    drop(sessionID: string) {
      for (const [callID, proxy] of proxies) if (proxy.sessionID === sessionID) closeProxy(callID)
      for (const key of hosts) if (key.startsWith(`${sessionID} `)) hosts.delete(key)
    },
    close() {
      for (const callID of proxies.keys()) closeProxy(callID)
      rmSync(sockets, { recursive: true, force: true })
    },
  }
}
