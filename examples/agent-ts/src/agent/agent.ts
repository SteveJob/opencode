import { randomUUID } from "crypto"
import { createAnthropic } from "@ai-sdk/anthropic"
import { streamText, tool as aiTool, type CoreMessage } from "ai"
import { z } from "zod"
import { registry } from "../tool"
import * as permission from "../permission"
import * as session from "../session"
import { createMessage } from "../session/message"
import type { ToolPart, TextPart } from "../session/message"
import { bus } from "../bus"

// ── Agent config ───────────────────────────────────────────────────────────

export interface AgentConfig {
  id: string
  systemPrompt: string
  modelId: string
  /** Max number of tool-call iterations before stopping */
  maxSteps: number
  /** Tools allowed for this agent (undefined = all) */
  allowedTools?: string[]
}

export const defaultAgent: AgentConfig = {
  id: "default",
  systemPrompt: `You are a helpful AI assistant with access to tools.
Use tools when needed to fulfill the user's request.
Always be concise and accurate.`,
  modelId: process.env.MODEL_ID ?? "claude-sonnet-4-6",
  maxSteps: 20,
}

// ── Session busy state ─────────────────────────────────────────────────────

const busySessions = new Set<string>()

export function isSessionBusy(sessionId: string): boolean {
  return busySessions.has(sessionId)
}

// ── Main agent loop ────────────────────────────────────────────────────────

export interface RunInput {
  sessionId: string
  userText: string
  agent?: AgentConfig
  abortSignal?: AbortSignal
}

export interface RunResult {
  messageId: string
  text: string
  inputTokens: number
  outputTokens: number
}

export async function run(input: RunInput): Promise<RunResult> {
  const { sessionId, userText, agent = defaultAgent } = input
  const abort = input.abortSignal ?? new AbortController().signal

  if (busySessions.has(sessionId)) {
    throw new Error(`Session ${sessionId} is already running`)
  }

  busySessions.add(sessionId)
  bus.publish({ type: "session.busy", sessionId })

  try {
    return await runLoop({ sessionId, userText, agent, abort })
  } finally {
    busySessions.delete(sessionId)
    bus.publish({ type: "session.idle", sessionId })
  }
}

// ── Internal loop ──────────────────────────────────────────────────────────

async function runLoop(input: {
  sessionId: string
  userText: string
  agent: AgentConfig
  abort: AbortSignal
}): Promise<RunResult> {
  const { sessionId, userText, agent, abort } = input

  // 1. Persist user message
  const userMsg = createMessage({ sessionId, role: "user", agent: agent.id })
  session.saveMessage(userMsg)
  session.savePart(userMsg.id, sessionId, randomUUID(), { type: "text", text: userText })

  // 2. Create assistant message placeholder
  const assistantMsg = createMessage({ sessionId, role: "assistant", agent: agent.id })
  session.saveMessage(assistantMsg)

  // 3. Build conversation history for the LLM
  const history = buildHistory(sessionId, userMsg.id)

  // 4. Resolve tools
  const tools = buildAiTools(agent, sessionId, assistantMsg.id, abort)

  // 5. Run the streamed agent loop
  let fullText = ""
  let inputTokens = 0
  let outputTokens = 0
  let finishReason = "unknown"

  // Text part tracking
  const textPartId = randomUUID()
  let textPartCreated = false

  const { fullStream } = streamText({
    model: buildModel(agent),
    system: agent.systemPrompt,
    messages: history,
    tools: tools as any,
    maxSteps: agent.maxSteps,
    abortSignal: abort,
  })

  for await (const chunk of fullStream) {
    switch (chunk.type) {
      case "text-delta": {
        fullText += chunk.textDelta
        if (!textPartCreated) {
          session.savePart(assistantMsg.id, sessionId, textPartId, {
            type: "text",
            text: chunk.textDelta,
          })
          textPartCreated = true
        } else {
          session.appendPartDelta(assistantMsg.id, sessionId, textPartId, chunk.textDelta)
          session.updatePart(assistantMsg.id, sessionId, textPartId, {
            type: "text",
            text: fullText,
          })
        }
        break
      }

      case "tool-call": {
        const c = chunk as any
        const toolPart: ToolPart = {
          type: "tool",
          toolId: c.toolName,
          callId: c.toolCallId,
          input: c.args,
          status: "running",
          title: `${c.toolName}(...)`,
        }
        session.savePart(assistantMsg.id, sessionId, c.toolCallId, toolPart)
        break
      }

      case "tool-result": {
        const c = chunk as any
        const parts = session.getParts(assistantMsg.id)
        const existing = parts.find((p) => p.id === c.toolCallId) as
          | (ToolPart & { id: string })
          | undefined

        if (existing) {
          session.updatePart(assistantMsg.id, sessionId, c.toolCallId, {
            ...existing,
            status: "completed",
            output: String(c.result),
          })
        }
        break
      }

      case "finish": {
        inputTokens = chunk.usage?.promptTokens ?? 0
        outputTokens = chunk.usage?.completionTokens ?? 0
        finishReason = chunk.finishReason
        break
      }

      case "error": {
        const errMsg = String((chunk as any).error)
        session.completeMessage({
          id: assistantMsg.id,
          sessionId,
          error: errMsg,
          completedAt: Date.now(),
        })
        throw new Error(errMsg)
      }
    }
  }

  // 6. Persist completion
  session.completeMessage({
    id: assistantMsg.id,
    sessionId,
    modelId: agent.modelId,
    finish: finishReason,
    inputTokens,
    outputTokens,
    completedAt: Date.now(),
  })

  return { messageId: assistantMsg.id, text: fullText, inputTokens, outputTokens }
}

// ── Build LLM tools from registry ─────────────────────────────────────────

function buildAiTools(
  agent: AgentConfig,
  sessionId: string,
  messageId: string,
  abort: AbortSignal,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Record<string, any> {
  const allTools = registry.all()
  const allowed = agent.allowedTools
    ? allTools.filter((t) => agent.allowedTools!.includes(t.id))
    : allTools

  return Object.fromEntries(
    allowed.map((toolDef) => [
      toolDef.id,
      aiTool({
        description: toolDef.description,
        parameters: toolDef.parameters as z.ZodType<Record<string, unknown>>,
        execute: async (args, { toolCallId }) => {
          const ctx = {
            sessionId,
            messageId,
            callId: toolCallId,
            abort,
            setMeta(meta: { title?: string; [k: string]: unknown }) {
              const parts = session.getParts(messageId)
              const p = parts.find(
                (x) => x.type === "tool" && (x as ToolPart & { id: string }).callId === toolCallId,
              ) as (ToolPart & { id: string }) | undefined
              if (p) {
                session.updatePart(messageId, sessionId, p.id, { ...p, ...meta } as ToolPart)
              }
            },
            ask: (req: permission.PermissionRule) => permission.ask(sessionId, req as any),
          }

          try {
            const result = await toolDef.execute(args, ctx as any)
            return result.output
          } catch (err: any) {
            if (err instanceof permission.PermissionDeniedError) {
              return `Permission denied: ${err.message}`
            }
            return `Error: ${err.message}`
          }
        },
      }),
    ]),
  )
}

// ── Build conversation history ─────────────────────────────────────────────

function buildHistory(sessionId: string, upToMessageId: string): CoreMessage[] {
  const messages = session.getMessagesWithParts(sessionId)
  const result: CoreMessage[] = []

  for (const msg of messages) {
    const parts = msg.parts

    if (msg.role === "user") {
      const textParts = parts.filter((p) => p.type === "text") as Array<TextPart & { id: string }>
      if (textParts.length > 0) {
        result.push({ role: "user", content: textParts.map((p) => p.text).join("\n") })
      }
      if (msg.id === upToMessageId) break
    } else {
      // assistant — build content array with text + tool-calls
      const textParts = parts.filter((p) => p.type === "text") as Array<TextPart & { id: string }>
      const toolParts = parts.filter((p) => p.type === "tool") as Array<ToolPart & { id: string }>

      const content: any[] = []
      for (const p of textParts) {
        if (p.text) content.push({ type: "text", text: p.text })
      }
      for (const p of toolParts) {
        content.push({
          type: "tool-call",
          toolCallId: p.callId,
          toolName: p.toolId,
          args: p.input,
        })
      }
      if (content.length > 0) {
        result.push({ role: "assistant", content })
      }

      // Follow up with tool results
      const toolResults = toolParts
        .filter((p) => p.status === "completed" && p.output !== undefined)
        .map((p) => ({
          type: "tool-result" as const,
          toolCallId: p.callId,
          toolName: p.toolId,
          result: p.output!,
        }))
      if (toolResults.length > 0) {
        result.push({ role: "tool" as any, content: toolResults as any })
      }
    }
  }

  return result
}

// ── Build LLM model ────────────────────────────────────────────────────────

function buildModel(agent: AgentConfig) {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY not set")
  const anthropic = createAnthropic({ apiKey })
  return anthropic(agent.modelId)
}
