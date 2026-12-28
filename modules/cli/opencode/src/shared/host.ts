import { Database } from "bun:sqlite"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { printableName } from "./clone.ts"

export type Note = { key: string; file?: string; line?: string; text: string }
export type Reply = { id: number; reply: string }
export type Round = { spec: string; commits: string[]; head: string }
export type Result = { approved: boolean; message: string }

export const describe = (note: Note, index: number) =>
  `${index + 1}. ${note.file ? `${printableName(note.file)}${note.line ? `:${note.line}` : ""}: ` : ""}${note.text}`

const lines = (output: string) => output.split("\n").filter(Boolean)

/** When the process started, as its ID may be given to another later. Empty if it is gone. */
const startOf = (pid: string) => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8")
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]!
  } catch {
    return ""
  }
}

export const identify = (pid: number) => `${pid}:${startOf(String(pid))}`

export function alive(id: string) {
  const [pid, start] = id.split(":") as [string, string?]
  return pid !== "" && existsSync(`/proc/${pid}`) && (!start || start === startOf(pid))
}

export function tryLock(file: string) {
  const database = new Database(file)
  try {
    database.run("BEGIN EXCLUSIVE")
  } catch (error) {
    database.close()
    if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error
    return
  }
  return () => database.close()
}

export function hostFiles(host: string) {
  const at = (name: string) => path.join(host, name)
  const json = <T>(name: string) => ({
    exists: () => existsSync(at(name)),
    read: () => JSON.parse(readFileSync(at(name), "utf8")) as T,
    write: (value: T) => writeFileSync(at(name), JSON.stringify(value)),
    remove: (force = false) => rmSync(at(name), { force }),
  })
  const optional = (name: string) => ({
    read: () => (existsSync(at(name)) ? readFileSync(at(name), "utf8") : undefined),
    write: (value: string) => writeFileSync(at(name), value),
  })
  const users = at("users")
  const contents = (file: string) => {
    try {
      return readFileSync(file, "utf8")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
  }
  return {
    origin: {
      read: () => readFileSync(at("origin"), "utf8"),
      write: (value: string) => writeFileSync(at("origin"), value),
      made: () => statSync(at("origin")).mtimeMs,
    },
    base: optional("base"),
    originBundle: at("origin.bundle"),
    agentBundle: at("agent.bundle"),
    comments: json<Note[]>("comments.json"),
    replies: json<Reply[]>("replies.json"),
    round: json<Round>("round.json"),
    result: json<Result>("result.json"),
    shown: json<Array<[string, string]>>("shown.json"),
    applied: {
      read: () => lines(optional("applied").read() ?? ""),
      write: (commits: string[]) => writeFileSync(at("applied"), commits.join("\n")),
    },
    reviewing: at("reviewing"),
    request: optional("request"),
    waiting: { ...optional("waiting"), remove: () => rmSync(at("waiting"), { force: true }) },
    ready: optional("ready"),
    of: optional("of"),
    users: {
      list: () => (existsSync(users) ? readdirSync(users) : []),
      has: (pid: string) => contents(path.join(users, pid)) === startOf(pid),
      alive: (pid: string) => alive(`${pid}:${contents(path.join(users, pid)) ?? ""}`),
      add: (pid: string) => {
        mkdirSync(users, { recursive: true })
        writeFileSync(path.join(users, pid), startOf(pid))
      },
      remove: (pid: string) => rmSync(path.join(users, pid)),
    },
    tuicr: at("tuicr"),
  }
}
