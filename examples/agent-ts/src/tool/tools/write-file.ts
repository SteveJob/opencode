import fs from "fs"
import path from "path"
import { z } from "zod"
import { defineTool } from "../tool"

export const writeFileTool = defineTool({
  id: "write_file",
  description: "Write or overwrite a file with the given content",
  permission: "write",
  parameters: z.object({
    path: z.string().describe("File path to write"),
    content: z.string().describe("Content to write"),
  }),
  async execute({ path: filePath, content }, ctx) {
    await ctx.ask({ action: "write", description: `Write file: ${filePath}`, pattern: filePath })

    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, content, "utf-8")

    return {
      title: `write_file: ${filePath}`,
      output: `Successfully wrote ${content.length} characters to ${filePath}`,
      metadata: { path: filePath, bytes: Buffer.byteLength(content) },
    }
  },
})
