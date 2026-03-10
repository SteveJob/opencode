export { registry } from "./registry"
export { defineTool } from "./tool"
export type { ToolDefinition, ToolContext, ToolResult, PermissionRequest } from "./tool"

import { registry } from "./registry"
import { readFileTool } from "./tools/read-file"
import { writeFileTool } from "./tools/write-file"
import { bashTool } from "./tools/bash"

// Register built-in tools
registry.register(readFileTool)
registry.register(writeFileTool)
registry.register(bashTool)
