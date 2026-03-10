import { randomUUID } from "crypto"
import { db } from "../db"
import { bus } from "../bus"
import type { MessageInfo, MessageWithParts, Part } from "./message"

// ── Session types ──────────────────────────────────────────────────────────

export interface SessionInfo {
  id: string
  title: string
  directory: string
  createdAt: number
  updatedAt: number
}

// ── Prepared statements ────────────────────────────────────────────────────

const stmts = {
  insertSession: db.prepare<[string, string, string, number, number]>(
    "INSERT INTO sessions(id, title, directory, created_at, updated_at) VALUES(?, ?, ?, ?, ?)",
  ),
  getSession: db.prepare<[string], any>("SELECT * FROM sessions WHERE id = ?"),
  listSessions: db.prepare<[], any>("SELECT * FROM sessions ORDER BY updated_at DESC"),
  updateSessionTitle: db.prepare<[string, number, string]>(
    "UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?",
  ),
  insertMessage: db.prepare<[string, string, string, string, number]>(
    "INSERT INTO messages(id, session_id, role, agent, created_at) VALUES(?, ?, ?, ?, ?)",
  ),
  updateMessage: db.prepare<[string | undefined | null, string | undefined | null, number, number, number, number | undefined, string | undefined | null, string]>(
    "UPDATE messages SET finish=?, model_id=?, input_tokens=?, output_tokens=?, cost=?, completed_at=?, error=? WHERE id=?",
  ),
  getMessages: db.prepare<[string], any>(
    "SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC",
  ),
  insertPart: db.prepare<[string, string, string, string, string, number, number]>(
    "INSERT INTO parts(id, message_id, session_id, type, data, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)",
  ),
  updatePart: db.prepare<[string, number, string]>(
    "UPDATE parts SET data = ?, updated_at = ? WHERE id = ?",
  ),
  getParts: db.prepare<[string], any>(
    "SELECT * FROM parts WHERE message_id = ? ORDER BY created_at ASC",
  ),
}

// ── Session CRUD ───────────────────────────────────────────────────────────

export function createSession(directory: string): SessionInfo {
  const session: SessionInfo = {
    id: randomUUID(),
    title: "New Session",
    directory,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  stmts.insertSession.run(session.id, session.title, session.directory, session.createdAt, session.updatedAt)
  return session
}

export function getSession(id: string): SessionInfo | null {
  const row = stmts.getSession.get(id)
  if (!row) return null
  return rowToSession(row)
}

export function listSessions(): SessionInfo[] {
  return stmts.listSessions.all().map(rowToSession)
}

function rowToSession(row: any): SessionInfo {
  return {
    id: row.id,
    title: row.title,
    directory: row.directory,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// ── Message persistence ────────────────────────────────────────────────────

export function saveMessage(msg: MessageInfo) {
  stmts.insertMessage.run(msg.id, msg.sessionId, msg.role, msg.agent, msg.createdAt)
  bus.publish({ type: "message.created", sessionId: msg.sessionId, messageId: msg.id })
}

export function completeMessage(msg: Partial<MessageInfo> & Pick<MessageInfo, "id">) {
  stmts.updateMessage.run(
    msg.finish ?? undefined,
    msg.modelId ?? undefined,
    msg.inputTokens ?? 0,
    msg.outputTokens ?? 0,
    msg.cost ?? 0,
    msg.completedAt ?? Date.now(),
    msg.error ?? undefined,
    msg.id,
  )
  if (msg.sessionId) {
    bus.publish({ type: "message.completed", sessionId: msg.sessionId, messageId: msg.id })
  }
}

export function getMessages(sessionId: string): MessageInfo[] {
  return stmts.getMessages.all(sessionId).map((row: any) => ({
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    agent: row.agent,
    modelId: row.model_id ?? undefined,
    finish: row.finish ?? undefined,
    inputTokens: row.input_tokens ?? 0,
    outputTokens: row.output_tokens ?? 0,
    cost: row.cost ?? 0,
    error: row.error ?? undefined,
    createdAt: row.created_at,
    completedAt: row.completed_at ?? undefined,
  }))
}

// ── Part persistence ───────────────────────────────────────────────────────

export function savePart(
  messageId: string,
  sessionId: string,
  partId: string,
  part: Part,
): void {
  const now = Date.now()
  stmts.insertPart.run(partId, messageId, sessionId, part.type, JSON.stringify(part), now, now)
  bus.publish({ type: "message.part.updated", sessionId, messageId, partId })
}

export function updatePart(
  messageId: string,
  sessionId: string,
  partId: string,
  part: Part,
): void {
  stmts.updatePart.run(JSON.stringify(part), Date.now(), partId)
  bus.publish({ type: "message.part.updated", sessionId, messageId, partId })
}

export function appendPartDelta(
  messageId: string,
  sessionId: string,
  partId: string,
  delta: string,
): void {
  bus.publish({ type: "message.part.delta", sessionId, messageId, partId, delta })
}

export function getParts(messageId: string): Array<{ id: string } & Part> {
  return stmts.getParts.all(messageId).map((row: any) => ({
    id: row.id,
    ...JSON.parse(row.data),
  }))
}

export function getMessagesWithParts(sessionId: string): MessageWithParts[] {
  const messages = getMessages(sessionId)
  return messages.map((msg) => ({
    ...msg,
    parts: getParts(msg.id),
  }))
}
