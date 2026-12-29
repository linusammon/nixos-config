import { mock } from "bun:test"
import { Data, Effect, Queue, Scope, Stream } from "effect"
import { clone } from "./repo.ts"

class ToolError extends Data.TaggedError("Tool.Error")<{ message: string }> {}
mock.module("@opencode/plugin/effect", () => ({ Tool: { Error: ToolError } }))

export async function load(repo = clone(), directory = repo.work, mcp: Record<string, unknown> = {}, sessionID = "session") {
  const project = directory
  const { default: plugin } = await import("../sandbox/index.ts")
  const hooks: Record<string, (event: any) => Effect.Effect<void, unknown>> = {}
  const asked: string[] = []
  const answers: string[] = []
  const events = new Map<string, Queue.Queue<{ data: unknown }>>()
  const tools = new Map<string, any>()
  const forms: any[] = []
  const history: unknown[] = []
  let form: string
  const hook = (domain: string) => (name: string, callback: (event: any) => Effect.Effect<void, unknown>) =>
    Effect.sync(() => void (hooks[`${domain}.${name}`] = callback))
  const ctx: any = {
    location: { directory: project, project: { id: "project", directory: project } },
    session: {
      get: () => Effect.succeed({ location: { directory: project } }),
      context: () => Effect.succeed(history),
      form: {
        create: (input: { title: string }) =>
          Effect.sync(() => (asked.push(input.title), forms.push(input), { id: "form" })),
        get: () =>
          Effect.sync(() => {
            form = answers.shift() ?? "deny"
            if (form === "pending") return { state: { status: "pending" } }
            return { state: { status: "answered", answer: { answer: form } } }
          }),
        cancel: () => Effect.void,
      },
    },
    mcp: {
      transform: (callback: any) =>
        Effect.sync(() => callback({ list: () => Object.entries(mcp), update: () => {}, remove: () => {} })),
    },
    shell: { hook: hook("shell") },
    permission: { hook: hook("permission") },
    tool: {
      hook: hook("tool"),
      transform: (callback: any) => Effect.sync(() => callback({ add: (added: any) => tools.set(added.name, added) })),
    },
    event: {
      subscribe: ({ types }: { types: string[] }) => {
        const queue = Effect.runSync(Queue.unbounded<{ data: unknown }>())
        for (const type of types) events.set(type, queue)
        return Stream.fromQueue(queue)
      },
    },
  }
  const scope = Effect.runSync(Scope.make())
  await Effect.runPromise(plugin.effect(ctx).pipe(Scope.provide(scope)) as Effect.Effect<void>)
  const run = <E>(name: string, event: E) => Effect.runPromise(hooks[name]!(event) as Effect.Effect<void>).then(() => event)

  let calls = 0
  let filter: string | undefined
  return {
    project,
    clone: repo,
    asked,
    answers,
    run,
    forms,
    history,
    requestAccess: (input: unknown): Promise<{ content: string }> =>
      Effect.runPromise(tools.get("request_access").execute(input, { sessionID })),
    addRepo: (input: unknown): Promise<{ content: string }> =>
      Effect.runPromise(tools.get("add_repo").execute(input, { sessionID })),
    filter: () => filter!,
    requestSync: (input: unknown = {}): Promise<{ content: string }> =>
      Effect.runPromise(tools.get("request_sync").execute(input, { sessionID })),
    requestReview: (input: unknown = {}, signal?: AbortSignal): Promise<{ content: string }> =>
      Effect.runPromise(tools.get("request_review").execute(input, { sessionID }), { signal }),
    emit: (type: string, data: unknown) => Effect.runPromise(Queue.offer(events.get(type)!, { data })),
    permission: (action: string, resources: string[], source = "call", effect = "allow") =>
      run("permission.evaluate", { sessionID, action, resources, source: { id: source }, effect, message: "" }),
    before: (toolName: string, input: unknown, id = `call${++calls}`, codemode = false) =>
      run("tool.execute.before", { tool: toolName, sessionID, id, codemode, input }),
    after: (toolName: string, id: string, metadata: Record<string, unknown> = { status: "completed" }, output?: unknown) =>
      run("tool.execute.after", { tool: toolName, sessionID, id, status: "completed", result: { metadata, output } }),
    async command(callID: string, script = "") {
      const env: Record<string, string | undefined> = { OPENCODE_SESSION_ID: sessionID, OPENCODE_CALL_ID: callID }
      await run("shell.create.before", { command: "", cwd: project, shell: "", env })
      filter = env.OPENCODE_SANDBOX_FILTER
      return env.OPENCODE_SANDBOX!
    },
    close: () => Effect.runPromise(Scope.close(scope, { _tag: "Success", value: undefined } as never)),
  }
}
