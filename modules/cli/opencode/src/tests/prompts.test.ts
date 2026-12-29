import { expect, test } from "bun:test"
import { load } from "./harness.ts"
import { clone } from "./repo.ts"

const text = (event: unknown) => JSON.stringify((event as { result: { content?: unknown } }).result.content ?? "")
const socketOf = (command: string) => command.match(/'([^']*\/\d+\.sock)'/)![1]!

test.each([["once", "this once"], ["session", "for this session"]])("a folder allowed %s", async (answer, words) => {
  const plugin = await load()
  plugin.answers.push(answer)
  await plugin.permission("external_directory", ["/var/empty/*"], "call", "ask")
  expect(text(await plugin.after("read", "call"))).toContain(`allowed read: /var/empty ${words}`)
  await plugin.close()
})

test("a folder asked for ahead", async () => {
  const plugin = await load()
  plugin.answers.push("once")
  const answer = await plugin.requestAccess({ path: "/var/empty", reason: "test" })
  expect((answer as { content: string }).content).toContain("this once")
  await plugin.close()
})

test("a host, on the command that connected to it", async () => {
  const plugin = await load()
  await plugin.before("shell", { command: "true" }, "one")
  plugin.answers.push("once")
  const unix = socketOf(await plugin.command("one"))
  await new Promise<void>((done) => {
    void Bun.connect({
      unix,
      socket: {
        open: (socket) => void socket.write("CONNECT host.invalid:443 HTTP/1.1\r\nHost: host.invalid:443\r\n\r\n"),
        data: () => done(),
        close: () => done(),
      },
    })
  })
  expect(text(await plugin.after("shell", "one"))).toContain("allowed network: host.invalid:443 this once")
  await plugin.close()
})

test.each([["websearch", "Allow web search"], ["docs_search", "Allow MCP tool: docs_search"]])("%s asks", async (action, title) => {
  const plugin = await load(clone(), undefined, { docs: { type: "remote", command: [] } })
  expect((await plugin.permission(action, ["query"])).effect).toBe("deny")
  expect(plugin.asked.at(-1)).toContain(title)
  plugin.answers.push("once")
  expect((await plugin.permission(action, ["query"])).effect).toBe("allow")
  await plugin.close()
})
