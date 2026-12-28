import type { Grant } from "./bwrap.ts"

const users = ["execute", "shell", "read", "edit", "write", "patch", "grep", "glob"]

export function createGrants() {
  const session = new Map<string, Grant[]>()
  const once = new Map<string, { root: string; grants: Grant[] }>()
  const pending = (sessionID: string) => `next:${sessionID}`

  function addOnce(key: string, root: string, grant: Grant) {
    once.set(key, { root, grants: [...(once.get(key)?.grants ?? []), grant] })
  }

  return {
    addSession: (root: string, grant: Grant) => void session.set(root, [...(session.get(root) ?? []), grant]),
    addOnce,
    addNext: (sessionID: string, root: string, grant: Grant) => addOnce(pending(sessionID), root, grant),
    claim(sessionID: string, callID: string, tool: string) {
      const next = once.get(pending(sessionID))
      if (!next || !users.includes(tool)) return
      once.delete(pending(sessionID))
      for (const grant of next.grants) addOnce(callID, next.root, grant)
    },
    release: (callID: string) => void once.delete(callID),
    forCalls: (root: string, ...calls: Array<string | undefined>): Grant[] => [
      ...(session.get(root) ?? []),
      ...calls.flatMap((callID) => {
        const item = callID ? once.get(callID) : undefined
        return item?.root === root ? item.grants : []
      }),
    ],
    all: (): Grant[] => [...session.values(), ...[...once.values()].map((item) => item.grants)].flat(),
    drop(sessionID: string) {
      session.delete(sessionID)
      once.delete(pending(sessionID))
      for (const [key, item] of once) if (item.root === sessionID) once.delete(key)
    },
  }
}
