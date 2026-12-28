// A network namespace does not cover `AF_VSOCK`, which under WSL leads to the Windows host. This filter refuses such
// sockets, and io_uring, which can create them without the system call being filtered.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const targets = {
  x64: { audit: 0xc000003e, socket: 41 },
  arm64: { audit: 0xc00000b7, socket: 198 },
}

// Classic BPF: [code, jump if true, jump if false, constant].
function program() {
  const target = targets[process.arch as keyof typeof targets]
  if (!target) throw new Error(`Sandbox: no system call filter for ${process.arch}`)
  const [load, equal, atLeast, result] = [0x20, 0x15, 0x35, 0x06]
  const [allow, kill, refuse] = [0x7fff0000, 0x80000000, 0x00050000]
  return [
    [load, 0, 0, 4], // architecture
    [equal, 1, 0, target.audit],
    [result, 0, 0, kill],
    [load, 0, 0, 0], // system call
    [atLeast, 6, 0, 0x40000000], // x32 calls
    [equal, 5, 0, 425], // io_uring_setup
    [equal, 0, 2, target.socket],
    [load, 0, 0, 16], // first argument
    [equal, 1, 0, 40], // AF_VSOCK
    [result, 0, 0, allow],
    [result, 0, 0, refuse | 97], // EAFNOSUPPORT
    [result, 0, 0, refuse | 38], // ENOSYS
  ] as const
}

let directory: string | undefined

function write(name: string, content: Buffer) {
  directory ??= mkdtempSync(path.join(os.tmpdir(), "opencode-sandbox-filter-"))
  const file = path.join(directory, name)
  if (!existsSync(file)) writeFileSync(file, content, { mode: 0o400 })
  return file
}

export function filterFile() {
  const instructions = program()
  const bytes = Buffer.alloc(instructions.length * 8)
  instructions.forEach(([code, yes, no, constant], index) => {
    bytes.writeUInt16LE(code, index * 8)
    bytes.writeUInt8(yes, index * 8 + 2)
    bytes.writeUInt8(no, index * 8 + 3)
    bytes.writeUInt32LE(constant, index * 8 + 4)
  })
  return write("seccomp", bytes)
}

export function removeFiles() {
  if (directory) rmSync(directory, { recursive: true, force: true })
  directory = undefined
}
