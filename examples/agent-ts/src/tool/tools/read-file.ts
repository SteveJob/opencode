import fs from "fs"
import { z } from "zod"
import { defineTool } from "../tool"

export const readFileTool = defineTool({
  id: "read_file",
  description: "Read the contents of a file at a given path",
  permission: "read",
  parameters: z.object({
    path: z.string().describe("Absolute or relative file path to read"),
    offset: z.number().optional().describe("Line number to start reading from (1-indexed)"),
    limit: z.number().optional().describe("Maximum number of lines to read"),
  }),
  async execute({ path: filePath, offset, limit }, ctx) {
    await ctx.ask({ action: "read", description: `Read file: ${filePath}`, pattern: filePath })

    if (!fs.existsSync(filePath)) {
      return { title: `read_file: ${filePath}`, output: `Error: file not found: ${filePath}` }
    }

    const content = fs.readFileSync(filePath, "utf-8")
    let lines = content.split("\n")

    if (offset !== undefined) lines = lines.slice(offset - 1)
    if (limit !== undefined) lines = lines.slice(0, limit)

    const result = lines
      .map((line, i) => `${(offset ?? 1) + i}\t${line}`)
      .join("\n")

    return {
      title: `read_file: ${filePath}`,
      output: result,
      metadata: { path: filePath, lines: lines.length },
    }
  },
})
