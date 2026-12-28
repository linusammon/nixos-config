import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { clonesRoot, contains, type Clone } from "../shared/clone.ts"
import { hostFiles } from "../shared/host.ts"
import { realPath, scan } from "./guard.ts"
import { filterFile } from "./seccomp.ts"

export type Grant = { path: string }

export type Options = {
  clone?: Clone
  folder?: string
  grants?: Grant[]
  temporary?: string
  env?: Record<string, string>
  bwrap?: string
  proxy?: { socket: string; socat: string }
}

const system = [
  "/nix/store",
  "/nix/var/nix/daemon-socket",
  "/run/current-system",
  "/bin",
  "/usr",
  "/etc/static",
  "/etc/profiles",
  "/etc/ssl",
  "/etc/nix",
  "/etc/passwd",
  "/etc/group",
  "/etc/hosts",
  "/etc/gitconfig",
]

const proxyPort = 3128
const proxySocket = "/tmp/proxy.sock"

function bwrapFlags({ clone, folder, grants = [], temporary, env = {}, bwrap = "bwrap", proxy }: Options) {
  const home = os.homedir()
  const root = clone?.work ?? folder
  if (!root || contains(root, home)) throw new Error(`Refusing to sandbox ${root}: it contains the home directory`)
  const { granted, hidden } = mountsFor(grants.map((grant) => grant.path), clone)
  const readOnly = (target: string) => ["--ro-bind-try", target, target]
  const variables: Record<string, string> = {
    HOME: home,
    PATH: (process.env.PATH ?? "")
      .split(":")
      .filter((entry) => /^\/(nix\/store|run\/current-system|etc\/profiles)\//.test(entry))
      .join(":"),
    TERM: "xterm-256color",
    NIX_REMOTE: "daemon",
    ...env,
    // The signing key stays outside, and a push by URL goes nowhere. The missing credentials are the real barrier.
    ...gitConfig([
      ["commit.gpgsign", "false"],
      ...["https://", "http://", "ssh://", "git://", "git@", "file://"].map((url): [string, string] => ["url.no-push://.pushInsteadOf", url]),
    ]),
    ...(proxy ? proxyVariables(proxy.socat) : {}),
  }

  return [
    bwrap,
    "--unshare-all",
    "--seccomp", "3",
    "--die-with-parent",
    "--new-session",
    "--clearenv",
    ...Object.entries(variables).flatMap(([name, value]) => ["--setenv", name, value]),
    "--proc", "/proc",
    "--dev", "/dev",
    "--tmpfs", "/tmp",
    "--tmpfs", home,
    ...system.flatMap(readOnly),
    ...granted.flatMap((item) => ["--ro-bind", item, item]),
    ...hidden.flatMap((folder) => ["--tmpfs", folder]),
    ...(temporary ? ["--bind", temporary, temporary] : []),
    ...(clone ? cloneFlags(clone) : folderFlags(root, granted)),
    ...(proxy ? ["--ro-bind", proxy.socket, proxySocket] : []),
  ]
}

function mountsFor(paths: string[], clone: Clone | undefined) {
  const clones = realPath(clonesRoot())
  // Parents first, so they do not hide their children.
  const granted = paths
    .filter((item) => existsSync(item) && !contains(clones, item) && !(clone && contains(clone.origin, item)))
    .sort((a, b) => a.length - b.length)
  const around = (folder: string) => granted.some((item) => contains(item, folder))
  // Made now if missing, so that clones made while the command runs are hidden too.
  if (around(clones)) mkdirSync(clones, { recursive: true, mode: 0o700 })
  const hidden = [clone?.origin, clones].filter((folder) => folder !== undefined && around(folder)) as string[]
  return { granted, hidden }
}

function cloneFlags(clone: Clone) {
  return [
    "--bind", clone.work, clone.work,
    "--bind", clone.common, clone.mounted,
    ...(clone.slot > 1 ? ["--ro-bind", path.join(clone.work, ".git"), path.join(clone.work, ".git")] : []),
    "--ro-bind-try", hostFiles(clone.host).originBundle, "/tmp/origin.bundle",
  ]
}

// A read-only mount does not stop a connection, so sockets are covered unless granted.
function folderFlags(folder: string, granted: string[]) {
  const sockets = scan(folder).sockets.filter((socket) => !granted.some((item) => contains(item, socket)))
  return ["--ro-bind", folder, folder, ...sockets.flatMap((socket) => ["--ro-bind", "/dev/null", socket])]
}

function instructionFiles(folder: string) {
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  const files = [
    path.join(process.env.OPENCODE_CONFIG_DIR || path.join(config, "opencode"), "AGENTS.md"),
    path.join(os.homedir(), ".claude/CLAUDE.md"),
  ]
  for (let current = folder; ; current = path.dirname(current)) {
    files.push(path.join(current, "AGENTS.md"), path.join(current, "CLAUDE.md"))
    if (current === path.dirname(current)) break
  }
  return files.filter((file) => existsSync(file)).map((file) => realPath(file))
}

function globalIgnoreName() {
  const set = spawnSync("git", ["config", "--global", "--includes", "--path", "core.excludesFile"], { cwd: "/", encoding: "utf8" })
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return set.stdout?.trim() || path.join(config, "git/ignore")
}

// What the global config's `instructions` matched. A link in the project or a clone is the agent's to choose.
function configuredFiles(named: Iterable<string>, root: string | undefined) {
  const agents = [clonesRoot(), realPath(clonesRoot()), ...(root ? [root] : [])]
  return [...named]
    .filter((file) => existsSync(file) && statSync(file).isFile())
    .filter((file) => [file, realPath(path.dirname(file))].every((item) => !agents.some((folder) => contains(folder, item))))
    .map((file) => realPath(file))
}

export type FileOptions = {
  clone?: Clone
  folder?: string
  temporary?: string
  cwd: string
  grants: () => Grant[]
  bwrap: string
  tools: string
}

export function fileSandbox({ clone, folder, temporary, cwd, grants, bwrap, tools }: FileOptions) {
  const home = os.homedir()
  const root = clone?.work ?? folder
  const shell = tools.split(":").map((folder) => path.join(folder, "bash")).find((file) => existsSync(file))!
  const ignoreName = globalIgnoreName()
  const configured = new Set<string>()
  const flags = () => {
    const ignore = existsSync(ignoreName) ? realPath(ignoreName) : undefined
    // Only above the project: what is in it is mounted anyway, and its links are the agent's to choose.
    const paths = [
      ...instructionFiles(root ? path.dirname(root) : cwd),
      ...configuredFiles(configured, root),
      ...grants().map((grant) => grant.path),
    ]
    const { granted, hidden } = mountsFor(paths, clone)
    const readOnly = (item: string) => ["--ro-bind-try", item, item]
    return [
      "--unshare-all", "--die-with-parent", "--new-session", "--clearenv",
      "--setenv", "PATH", tools, "--setenv", "LC_ALL", "C", "--setenv", "XDG_CONFIG_HOME", "/tmp/config",
      "--tmpfs", "/tmp", "--tmpfs", home,
      ...readOnly("/nix/store"),
      ...granted.flatMap(readOnly),
      ...hidden.flatMap((item) => ["--tmpfs", item]),
      ...(clone
        ? // `.git` is an empty folder, or a worktree's pointer: the Git directory is only for shell commands.
          ["--bind", clone.work, clone.work, ...readOnly(path.join(clone.work, ".git"))]
        : folder
          ? readOnly(folder)
          : []),
      ...(temporary ? ["--bind", temporary, temporary] : []),
      ...(ignore ? ["--ro-bind-try", ignore, "/tmp/config/git/ignore"] : []),
      ...hidden.flatMap((item) => ["--remount-ro", item]),
      "--remount-ro", "/", "--remount-ro", "/tmp",
      ...(granted.some((item) => contains(item, home)) ? [] : ["--remount-ro", home]),
    ]
  }

  return {
    wrap<Arg = never>([command, ...args]: ReadonlyArray<string | Arg>, cwd?: string): Array<string | Arg> {
      const name = command as string
      const program = path.isAbsolute(name) ? realPath(name) : name
      return [
        shell, "-c", started, bwrap,
        ...flags(),
        ...(path.isAbsolute(program) ? ["--ro-bind-try", program, program] : []),
        "--",
        // bwrap's own `--chdir` fails with 1, which ripgrep means as "no matches".
        "bash", "-c", 'cd -- "$1" || exit 70; shift; exec "$@"', "bash", cwd ? realPath(cwd) : "/",
        program, ...args,
      ]
    },
    allow: (file: string) => void configured.add(file),
    resolve: (file: string) => realPath(file),
    resolveEntry: (file: string) => path.join(realPath(path.dirname(file)), path.basename(file)),
  }
}

// bwrap exits with 1 also when it cannot start, which ripgrep means as "no matches". It reports an exit code only for a
// program it did run.
const started = `\
{ status=$("$0" --json-status-fd 4 "$@" 4>&1 >&3 3>&-); code=$?; } 3>&1
[[ $status == *'"exit-code"'* ]] || exit 70
exit $code`

// bwrap reads the system call filter from descriptor 3.
const open = 'exec "$@" 3<"$0"'

/** The arguments `sandbox-shell` passes on, followed there by the command. `@PWD@` becomes its working directory. */
export function shellArguments(options: Options) {
  const [bwrap, ...flags] = bwrapFlags(options)
  return [bwrap!, "--chdir", "@PWD@", ...flags, "--", "bash", "-c", init, "bash"]
}

export function bwrapArgs({ command, cwd, ...options }: Options & { command: string; cwd?: string }) {
  const [bwrap, ...flags] = bwrapFlags(options)
  const inner = ["bash", "-c", init, "bash", command]
  return ["bash", "-c", open, filterFile(), bwrap!, "--chdir", cwd ?? (options.clone?.work ?? options.folder)!, ...flags, "--", ...inner]
}

function gitConfig(entries: Array<[string, string]>): Record<string, string> {
  return Object.fromEntries([
    ["GIT_CONFIG_COUNT", String(entries.length)],
    ...entries.flatMap(([key, value], index) => [[`GIT_CONFIG_KEY_${index}`, key], [`GIT_CONFIG_VALUE_${index}`, value]]),
  ])
}

const init = `\
if [[ -n $SANDBOX_SOCAT ]]; then
  "$SANDBOX_SOCAT" TCP-LISTEN:${proxyPort},bind=127.0.0.1,fork,reuseaddr UNIX-CONNECT:${proxySocket} >/dev/null 2>&1 &
  for _ in {1..300}; do (: </dev/tcp/127.0.0.1/${proxyPort}) 2>/dev/null && break; sleep 0.01; done
  (: </dev/tcp/127.0.0.1/${proxyPort}) 2>/dev/null || { echo "sandbox: the network forwarder did not start" >&2; exit 126; }
fi
exec bash -c "$1"`

function proxyVariables(socat: string): Record<string, string> {
  const url = `http://127.0.0.1:${proxyPort}`
  return {
    SANDBOX_SOCAT: socat,
    HTTP_PROXY: url,
    HTTPS_PROXY: url,
    http_proxy: url,
    https_proxy: url,
    NO_PROXY: "localhost,127.0.0.1,::1",
    no_proxy: "localhost,127.0.0.1,::1",
    NODE_USE_ENV_PROXY: "1",
    SSL_CERT_FILE: "/etc/ssl/certs/ca-certificates.crt",
  }
}
