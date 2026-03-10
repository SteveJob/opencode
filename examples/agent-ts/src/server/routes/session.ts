import { Router } from "express"
import * as sessionStore from "../../session"
import * as agent from "../../agent/agent"
import * as permission from "../../permission"

const router = Router()

// ── Sessions ───────────────────────────────────────────────────────────────

/** GET /sessions — list all sessions */
router.get("/", (_req, res) => {
  res.json(sessionStore.listSessions())
})

/** POST /sessions — create a new session */
router.post("/", (req, res) => {
  const { directory = process.cwd() } = req.body
  const s = sessionStore.createSession(directory)
  res.status(201).json(s)
})

/** GET /sessions/:id — get session + messages */
router.get("/:id", (req, res) => {
  const s = sessionStore.getSession(req.params.id)
  if (!s) return res.status(404).json({ error: "session not found" })

  const messages = sessionStore.getMessagesWithParts(req.params.id)
  res.json({ session: s, messages })
})

// ── Prompts ────────────────────────────────────────────────────────────────

/**
 * POST /sessions/:id/prompt
 * Body: { message: string, allowAll?: boolean }
 *
 * Runs the agent synchronously and returns the final assistant message.
 */
router.post("/:id/prompt", async (req, res) => {
  const s = sessionStore.getSession(req.params.id)
  if (!s) return res.status(404).json({ error: "session not found" })

  if (agent.isSessionBusy(req.params.id)) {
    return res.status(409).json({ error: "session is already running" })
  }

  const { message, allowAll } = req.body
  if (!message || typeof message !== "string") {
    return res.status(400).json({ error: "'message' is required" })
  }

  // Optionally auto-allow all permissions
  if (allowAll) {
    permission.addRule(req.params.id, { action: "read" })
    permission.addRule(req.params.id, { action: "write" })
    permission.addRule(req.params.id, { action: "bash" })
    permission.addRule(req.params.id, { action: "network" })
  }

  const abort = new AbortController()
  req.on("close", () => abort.abort())

  try {
    const result = await agent.run({
      sessionId: req.params.id,
      userText: message,
      abortSignal: abort.signal,
    })
    res.json(result)
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

/**
 * POST /sessions/:id/prompt_async
 * Body: { message: string }
 *
 * Fire-and-forget — returns 202 immediately.
 * Client subscribes to SSE /events to watch progress.
 */
router.post("/:id/prompt_async", (req, res) => {
  const s = sessionStore.getSession(req.params.id)
  if (!s) return res.status(404).json({ error: "session not found" })

  if (agent.isSessionBusy(req.params.id)) {
    return res.status(409).json({ error: "session is already running" })
  }

  const { message, allowAll } = req.body
  if (!message || typeof message !== "string") {
    return res.status(400).json({ error: "'message' is required" })
  }

  if (allowAll) {
    permission.addRule(req.params.id, { action: "read" })
    permission.addRule(req.params.id, { action: "write" })
    permission.addRule(req.params.id, { action: "bash" })
    permission.addRule(req.params.id, { action: "network" })
  }

  // Fire-and-forget
  agent
    .run({ sessionId: req.params.id, userText: message })
    .catch((err) => console.error("[agent error]", err))

  res.status(202).json({ status: "running" })
})

// ── Permissions ────────────────────────────────────────────────────────────

/**
 * POST /sessions/:id/permission/:requestId
 * Body: { granted: boolean }
 */
router.post("/:id/permission/:requestId", (req, res) => {
  const { granted } = req.body
  if (typeof granted !== "boolean") {
    return res.status(400).json({ error: "'granted' must be boolean" })
  }
  permission.reply(req.params.requestId, granted, req.params.id)
  res.json({ ok: true })
})

export default router
