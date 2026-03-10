import { execSync } from "child_process"
import { z } from "zod"
import { defineTool } from "../tool"

const MAX_OUTPUT = 10_000

export const bashTool = defineTool({
  id: "bash",
  description: "Execute a shell command and return stdout/stderr",
  permission: "bash",
  parameters: z.object({
    command: z.string().describe("Shell command to run"),
    cwd: z.string().optional().describe("Working directory for the command"),
    timeout: z.number().optional().default(30_000).describe("Timeout in milliseconds"),
  }),
  async execute({ command, cwd, timeout }, ctx) {
    await ctx.ask({ action: "bash", description: `Run: ${command}` })

    ctx.setMeta({ title: `bash: ${command.slice(0, 60)}` })

    let output: string
    try {
      const result = execSync(command, {
        cwd,
        timeout,
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "pipe"],
      })
      output = result.slice(0, MAX_OUTPUT)
    } catch (err: any) {
      const msg = [err.stdout, err.stderr].filter(Boolean).join("\n").slice(0, MAX_OUTPUT)
      output = `Exit ${err.status ?? 1}:\n${msg}`
    }

    return {
      title: `bash: ${command.slice(0, 60)}`,
      output,
      metadata: { command, cwd },
    }
  },
})
