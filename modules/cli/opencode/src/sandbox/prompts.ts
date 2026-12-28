import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"

// Prompts show text the model chose; keep it on its own line and free of control characters.
const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")

export const answered = (answer: unknown) =>
  answer === "once" ? "this once" : answer === "session" ? "for this session" : undefined

export function createPrompts(ctx: Context) {
  const roots = new Map<string, string>()
  const notes = new Map<string, string[]>()
  const note = (callID: string, text: string) => void notes.set(callID, [...(notes.get(callID) ?? []), text])

  const findRoot = (sessionID: string) =>
    Effect.gen(function* () {
      let current = sessionID
      for (;;) {
        const info = yield* ctx.session.get({ sessionID: current as never })
        if (!info.parentID) break
        current = info.parentID
      }
      roots.set(sessionID, current)
      return current
    }).pipe(Effect.orDie)

  const prompt = (sessionID: string, title: string, description?: string) =>
    Effect.gen(function* () {
      const root = yield* findRoot(sessionID)
      const form = yield* ctx.session.form.create({
        sessionID: sessionID as never,
        title: `${clean(title)}?${root === sessionID ? "" : " (subagent)"}`,
        metadata: { kind: "question", prompt: "permission" },
        fields: [
          {
            key: "answer",
            type: "string",
            title: "Decision",
            description: description && clean(description),
            required: true,
            options: [
              { value: "deny", label: "Deny" },
              { value: "once", label: "Allow once" },
              { value: "session", label: "Allow for this session" },
            ],
          },
        ],
      })
      return yield* Effect.gen(function* () {
        for (;;) {
          const { state } = yield* ctx.session.form.get({ sessionID: sessionID as never, formID: form.id })
          if (state.status !== "pending") return state.status === "answered" ? state.answer?.answer : "deny"
          yield* Effect.sleep("250 millis")
        }
      }).pipe(
        Effect.onInterrupt(() =>
          ctx.session.form.cancel({ sessionID: sessionID as never, formID: form.id }).pipe(Effect.ignore),
        ),
      )
    }).pipe(Effect.orDie)

  return {
    findRoot,
    rootOf: (id: string) => roots.get(id) ?? id,
    prompt,
    note,
    tell(callID: string, answer: unknown, what: string) {
      const words = answered(answer)
      note(callID, words ? `The user allowed ${what} ${words}.` : `The user denied ${what}.`)
    },
    takeNotes(callID: string) {
      const lines = notes.get(callID)
      notes.delete(callID)
      return lines
    },
    drop: (sessionID: string) => void roots.delete(sessionID),
  }
}

export type Prompts = ReturnType<typeof createPrompts>
