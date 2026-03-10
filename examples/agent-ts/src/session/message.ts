import { randomUUID } from "crypto"

// ── Part types ─────────────────────────────────────────────────────────────

export type TextPart = {
  type: "text"
  text: string
}

export type ToolPart = {
  type: "tool"
  toolId: string
  callId: string
  input: unknown
  status: "pending" | "running" | "completed" | "error"
  title?: string
  output?: string
  error?: string
  metadata?: Record<string, unknown>
}

export type ReasoningPart = {
  type: "reasoning"
  text: string
}

export type Part = TextPart | ToolPart | ReasoningPart

// ── Message ────────────────────────────────────────────────────────────────

export interface MessageInfo {
  id: string
  sessionId: string
  role: "user" | "assistant"
  agent: string
  modelId?: string
  finish?: string
  inputTokens: number
  outputTokens: number
  cost: number
  error?: string
  createdAt: number
  completedAt?: number
}

export interface MessageWithParts extends MessageInfo {
  parts: Array<{ id: string } & Part>
}

export function createMessage(
  partial: Pick<MessageInfo, "sessionId" | "role" | "agent"> & Partial<MessageInfo>,
): MessageInfo {
  return {
    id: randomUUID(),
    modelId: undefined,
    finish: undefined,
    inputTokens: 0,
    outputTokens: 0,
    cost: 0,
    error: undefined,
    createdAt: Date.now(),
    completedAt: undefined,
    ...partial,
  }
}
