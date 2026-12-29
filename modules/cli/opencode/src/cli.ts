import { review } from "./review/main.ts"
import { acp } from "./sandbox/acp.ts"
import { cloneToReview, launch } from "./sandbox/launch.ts"
import { removeFiles } from "./sandbox/seccomp.ts"
import { printable } from "./shared/clone.ts"

const [role, ...args] = process.argv.slice(2)

try {
  if (role === "launch") process.stdout.write(launch(process.cwd(), args).map((item) => `${item}\0`).join(""))
  else if (role === "acp") await acp(args[0]!, args.slice(1))
  else if (role === "review") review(cloneToReview(process.cwd(), args[0]), args[0] === undefined)
  else throw new Error(`unknown role: ${role}`)
  removeFiles()
} catch (error) {
  console.error(printable(`sandbox: ${(error as Error).message}`))
  removeFiles()
  process.exit(1)
}
