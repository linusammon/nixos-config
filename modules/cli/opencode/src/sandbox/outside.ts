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
  // Tools can be called with dots in their names, which the same checks have to catch.
  const tool = name.replaceAll(".", "_")
  // Automations run shell commands without the sandbox's shell, and act outside the session.
  return blocked.includes(tool) || tool.startsWith("machine_") || tool.startsWith("automation_")
}

type Evaluate = Parameters<Parameters<Context["permission"]["hook"]>[1]>[0]

export function createOutside(ctx: Context, prompts: Prompts) {
  const servers: string[] = []
  const allowed = new Set<string>()
  return {
    removeLocalServers: ctx.mcp.transform((editor) => {
      for (const [name, server] of editor.list())
        if (server.type === "local") editor.remove(name)
        else servers.push(`${name.replace(/[^a-zA-Z0-9_-]/g, "_")}_`)
    }),
    asks: (action: string) => action === "websearch" || servers.some((prefix) => action.startsWith(prefix)),
    evaluate: (event: Evaluate) =>
      Effect.gen(function* () {
        const search = event.action === "websearch"
        const root = yield* prompts.findRoot(event.sessionID)
        const key = `${root} ${event.action}`
        const title = search ? "Allow web search" : `Allow MCP tool: ${event.action}`
        const detail = search ? event.resources.join(" ") : JSON.stringify(event.metadata?.input ?? {})
        const answer = allowed.has(key) ? "session" : yield* prompts.prompt(event.sessionID, title, detail)
        if (!allowed.has(key) && event.source) prompts.tell(event.source.id, answer, search ? "web search" : event.action)
        if (answer === "session") allowed.add(key)
        event.effect = answer === "session" || answer === "once" ? "allow" : "deny"
      }),
  }
}
