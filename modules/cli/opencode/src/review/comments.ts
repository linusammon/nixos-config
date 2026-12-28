import { writeFileSync } from "node:fs"
import { git } from "../shared/clone.ts"
import { hostFiles, type Note, type Reply } from "../shared/host.ts"
import { everySubmodule } from "./gates.ts"
import { savedSession, unmark, type Comment, type FileReview, type Session } from "./tuicr.ts"

const own = (comments: Comment[] = []) => comments.filter((comment) => comment.author !== "agent")

export function verdict(session: Session | undefined, changed: string[]) {
  const note = (comment: Comment, file?: string, line?: string): Note => ({
    key: comment.id,
    file,
    line,
    text: comment.content,
  })
  const comments = [
    ...own(session?.review_comments).map((comment) => note(comment)),
    ...Object.entries(session?.files ?? {}).flatMap(([file, review]) => [
      ...own(review.file_comments).map((comment) => note(comment, file)),
      ...Object.entries(review.line_comments ?? {}).flatMap(([line, items]) =>
        own(items).map((comment) => note(comment, file, line)),
      ),
    ]),
  ]
  return { comments, unreviewed: changed.filter((file) => !session?.files[file]?.reviewed) }
}

const hunks = (repository: string, context: number, before: string, after: string, file: string) =>
  [...git(
    "-C", repository, "--literal-pathspecs", "diff", everySubmodule, "--no-ext-diff", "--no-textconv",
    `-U${context}`, "--no-renames", before, after, "--", file,
  ).matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(([, from, removed, to, added]) => ({
    from: Number(from),
    removed: Number(removed ?? 1),
    to: Number(to),
    added: Number(added ?? 1),
  }))

export function notePlace(repository: string, fork: string, before: string, after: string) {
  const follow = (file: string, line: number) => {
    let offset = 0
    for (const { from, removed, to, added } of hunks(repository, 0, before, after, file)) {
      if (line < from + (removed ? 0 : 1)) break
      if (line < from + removed) return Math.max(to, 1)
      offset += added - removed
    }
    return line + offset
  }
  return (file: string, line: number) => {
    const now = follow(file, line)
    if (hunks(repository, 3, fork, after, file).some(({ to, added }) => now >= to && now < to + added)) return now
  }
}

export function applyReplies(
  session: Session,
  notes: Note[],
  replies: Reply[],
  place: (file: string, line: number) => number | undefined = () => undefined,
) {
  const answered = new Set(notes.map((note) => note.key))
  const found = new Map<string, Comment>()
  const keep = (comments: Comment[] = [], review?: FileReview) =>
    comments.filter((comment) => {
      if (comment.author === "agent") return false
      if (!answered.has(comment.id)) return true
      found.set(comment.id, comment)
      if (review) unmark(review)
      return false
    })
  session.review_comments = keep(session.review_comments)
  for (const review of Object.values(session.files)) {
    review.file_comments = keep(review.file_comments, review)
    for (const [line, items] of Object.entries(review.line_comments ?? {})) review.line_comments![line] = keep(items, review)
  }
  notes.forEach((note, index) => {
    const original = found.get(note.key)
    if (!original) return
    const reply = replies.find((item) => item.id === index + 1)?.reply ?? ""
    const review = note.file ? session.files[note.file] : undefined
    const old = /old/i.test(String(original.side ?? ""))
    const line = review && note.line && !old ? place(note.file!, Number(note.line)) : undefined
    const where = note.line && line === undefined ? ` (line ${note.line})` : ""
    const comment: Comment = {
      ...original,
      id: crypto.randomUUID(),
      author: "agent",
      line_context: null,
      side: line === undefined ? null : original.side,
      line_range: null,
      // The tool hides a comment of a commit that is no longer in the range.
      commit_id: null,
      // The agent's text is shown in a terminal.
      content: `You${where}: ${note.text}\nAgent: ${reply.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")}`,
    }
    if (review && line !== undefined) ((review.line_comments ??= {})[line] ??= []).push(comment)
    else if (review) (review.file_comments ??= []).push(comment)
    else (session.review_comments ??= []).push(comment)
  })
}

export function answerComments(host: string, origin: string, spec: string, fork: string, head: string) {
  const { comments, replies, round, tuicr } = hostFiles(host)
  const files = [comments, replies, round]
  if (!files.every((file) => file.exists())) return
  const { spec: last, commits, head: before } = round.read()
  const saved = savedSession(tuicr, last, commits)
  if (saved) {
    applyReplies(saved.session, comments.read(), replies.read(), notePlace(origin, fork, before, head))
    saved.session.revision_spec = spec
    writeFileSync(saved.file, JSON.stringify(saved.session))
  }
  for (const file of files) file.remove()
}
