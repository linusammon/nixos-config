import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import type { Prompts } from "./prompts.ts"

const blocked = [
  "cd",
  "opencode_worktree_create",
  "opencode_worktree_remove",
  "classify",
  "opencode_session_search",
  "opencode_session_read",
  "opencode_session_move",
  "generate_image",
  "generate_video",
]

export function isBlocked(name: string) {
  const tool = name.replaceAll(".", "_")
  return blocked.includes(tool) || tool.startsWith("machine_") || tool.startsWith("automation_")
}

// No permission is asked for these, so each call is.
const reading = ["opencode_list_mcp_resources", "opencode_read_mcp_resource", "opencode_list_mcp_events"]

type Evaluate = Parameters<Parameters<Context["permission"]["hook"]>[1]>[0]

export function createOutside(ctx: Context, prompts: Prompts) {
  const servers: string[] = []
  const allowed = new Set<string>()
  const approve = (sessionID: string, name: string, title: string, detail: string, callID?: string) =>
    Effect.gen(function* () {
      const key = `${yield* prompts.findRoot(sessionID)} ${name}`
      if (allowed.has(key)) return true
      const answer = yield* prompts.prompt(sessionID, title, detail)
      if (callID) prompts.tell(callID, answer, name === "websearch" ? "web search" : name)
      if (answer === "session") allowed.add(key)
      return answer === "session" || answer === "once"
    })
  return {
    denied: (event: { tool: string; sessionID: string; id: string; input?: unknown }) =>
      Effect.gen(function* () {
        const name = event.tool.replaceAll(".", "_")
        if (!reading.includes(name)) return false
        return !(yield* approve(event.sessionID, name, `Allow MCP tool: ${name}`, JSON.stringify(event.input ?? {}), event.id))
      }),
    removeLocalServers: ctx.mcp.transform((editor) => {
      for (const [name, server] of editor.list())
        if (server.type === "local") editor.remove(name)
        else servers.push(`${name.replace(/[^a-zA-Z0-9_-]/g, "_")}_`)
    }),
    asks: (action: string) => action === "websearch" || servers.some((prefix) => action.startsWith(prefix)),
    evaluate: (event: Evaluate) =>
      Effect.gen(function* () {
        const search = event.action === "websearch"
        const title = search ? "Allow web search" : `Allow MCP tool: ${event.action}`
        const detail = search ? event.resources.join(" ") : JSON.stringify(event.metadata?.input ?? {})
        const allowed = yield* approve(event.sessionID, event.action, title, detail, event.source?.id)
        event.effect = allowed ? "allow" : "deny"
      }),
  }
}
