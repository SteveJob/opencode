import { z, ZodType } from "zod"

// ── Tool execution context ─────────────────────────────────────────────────

export interface ToolContext {
  sessionId: string
  messageId: string
  callId: string
  abort: AbortSignal
  /** Update the tool's title/metadata while it runs */
  setMeta(meta: { title?: string; [k: string]: unknown }): void
  /** Request a permission before proceeding. Throws if denied. */
  ask(req: PermissionRequest): Promise<void>
}

export interface PermissionRequest {
  action: "read" | "write" | "bash" | "network"
  description: string
  /** Optional pattern for rule-based auto-allow, e.g. "src/**" */
  pattern?: string
}

// ── Tool result ────────────────────────────────────────────────────────────

export interface ToolResult {
  title: string
  output: string
  metadata?: Record<string, unknown>
}

// ── Tool definition ────────────────────────────────────────────────────────

export interface ToolDefinition<TSchema extends ZodType = ZodType> {
  id: string
  description: string
  parameters: TSchema
  /** Which permission this tool requires (undefined = no prompt) */
  permission?: PermissionRequest["action"]
  execute(args: z.infer<TSchema>, ctx: ToolContext): Promise<ToolResult>
}

// Helper to define a tool with full type inference
export function defineTool<TSchema extends ZodType>(
  def: ToolDefinition<TSchema>,
): ToolDefinition<TSchema> {
  return def
}
