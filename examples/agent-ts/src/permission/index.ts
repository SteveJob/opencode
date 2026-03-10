import { randomUUID } from "crypto"
import { bus } from "../bus"
import type { PermissionRequest } from "../tool/tool"

// ── Permission rules ───────────────────────────────────────────────────────
// A rule grants automatic permission for a specific action + optional pattern

export interface PermissionRule {
  action: PermissionRequest["action"]
  pattern?: string // glob-style; undefined = match all
}

// ── Per-session state ──────────────────────────────────────────────────────

interface PendingRequest {
  resolve: (granted: boolean) => void
  req: PermissionRequest
}

const sessionRules = new Map<string, PermissionRule[]>()
const pendingRequests = new Map<string, PendingRequest>()

// ── Public API ─────────────────────────────────────────────────────────────

/** Add a rule that auto-allows matching actions (call before agent starts). */
export function addRule(sessionId: string, rule: PermissionRule) {
  const rules = sessionRules.get(sessionId) ?? []
  rules.push(rule)
  sessionRules.set(sessionId, rules)
}

/** Remove all rules for a session. */
export function clearRules(sessionId: string) {
  sessionRules.delete(sessionId)
}

/**
 * Ask for permission. Returns immediately if a matching rule exists.
 * Otherwise publishes `permission.asked` and waits for `reply()`.
 * Throws `PermissionDeniedError` if denied.
 */
export async function ask(sessionId: string, req: PermissionRequest): Promise<void> {
  if (isAllowed(sessionId, req)) return

  const requestId = randomUUID()

  const granted = await new Promise<boolean>((resolve) => {
    pendingRequests.set(requestId, { resolve, req })
    bus.publish({ type: "permission.asked", sessionId, requestId, tool: req.action, action: req.description })
  })

  if (!granted) {
    throw new PermissionDeniedError(req)
  }
}

/** Called by the HTTP handler when the user approves or rejects a request. */
export function reply(requestId: string, granted: boolean, sessionId: string) {
  const pending = pendingRequests.get(requestId)
  if (!pending) return

  pendingRequests.delete(requestId)
  pending.resolve(granted)
  bus.publish({ type: "permission.replied", sessionId, requestId, granted })
}

export class PermissionDeniedError extends Error {
  constructor(public readonly req: PermissionRequest) {
    super(`Permission denied: ${req.action} — ${req.description}`)
    this.name = "PermissionDeniedError"
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

function isAllowed(sessionId: string, req: PermissionRequest): boolean {
  const rules = sessionRules.get(sessionId) ?? []
  return rules.some((rule) => {
    if (rule.action !== req.action) return false
    if (!rule.pattern) return true
    if (!req.pattern) return true
    return matchPattern(rule.pattern, req.pattern)
  })
}

function matchPattern(rulePattern: string, requestPattern: string): boolean {
  // Simple prefix-based matching: rule "src/**" allows "src/foo.ts"
  const base = rulePattern.replace(/\/\*\*$/, "")
  return requestPattern.startsWith(base)
}
