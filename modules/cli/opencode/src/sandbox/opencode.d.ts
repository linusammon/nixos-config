// The part of OpenCode's plugin API used here, so the plugin can be type checked without OpenCode's sources.
declare module "@opencode/plugin/effect" {
  import type { Effect } from "effect"
  export const Tool: { Error: new (input: { message: string }) => Effect.Effect<never, Error> }
}

declare module "@opencode/plugin/effect/plugin" {
  import type { Effect, Stream } from "effect"
  type Hooks<Events> = <Name extends keyof Events>(
    name: Name,
    callback: (event: Events[Name]) => Effect.Effect<void, unknown>,
  ) => Effect.Effect<void>
  type Call = { tool: string; sessionID: string; id: string; codemode: boolean; input: unknown }
  type Result = { status: "completed" | "error"; result?: { metadata?: Record<string, unknown>; output?: unknown; content?: string | unknown[] }; error?: { metadata?: Record<string, unknown> } }
  type Server = { type: "local" | "remote"; command: string[]; cwd?: string; environment?: Record<string, string> }
  type Message = { content?: Array<{ type: string; name?: string; state?: { metadata?: Record<string, unknown> } }> }
  type Form = { id: string; state: { status: "pending" | "answered" | "cancelled"; answer?: Record<string, unknown> } }

  export interface Context {
    location: { directory: string; project: { id: string; directory: string } }
    session: {
      get: (input: { sessionID: string }) => Effect.Effect<{ parentID?: string; location: { directory: string } }, unknown>
      context: (input: { sessionID: string }) => Effect.Effect<Message[], unknown>
      form: {
        create: (input: {
          sessionID: string
          title: string
          metadata: Record<string, unknown>
          fields: unknown[]
        }) => Effect.Effect<{ id: string }, unknown>
        get: (input: { sessionID: string; formID: string }) => Effect.Effect<Form, unknown>
        cancel: (input: { sessionID: string; formID: string }) => Effect.Effect<void, unknown>
      }
    }
    mcp: {
      transform: (
        callback: (editor: {
          list: () => Array<[string, Server]>
          update: (name: string, change: (server: Server) => void) => void
          remove: (name: string) => void
        }) => void,
      ) => Effect.Effect<void>
    }
    shell: {
      hook: Hooks<{ "create.before": { command: string; cwd: string; shell: string; env: Record<string, string | undefined> } }>
    }
    permission: {
      hook: Hooks<{
        evaluate: {
          sessionID: string
          action: string
          resources: string[]
          metadata?: { input?: unknown }
          source?: { id: string }
          effect: "allow" | "deny" | "ask"
          message?: string
        }
      }>
    }
    tool: {
      hook: Hooks<{ "execute.before": Call; "execute.after": Call & Result }>
      transform: (
        callback: (editor: {
          add: (tool: {
            name: string
            options: { codemode: boolean }
            description: string
            input: unknown
            execute: (input: unknown, context: { sessionID: string }) => Effect.Effect<{ content: string }, unknown>
          }) => void
        }) => void,
      ) => Effect.Effect<void>
    }
    event: { subscribe: (input: { types: string[] }) => Stream.Stream<{ data: unknown }> }
  }
}
