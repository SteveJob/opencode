import { EventEmitter } from "events"

// ── Event definitions ──────────────────────────────────────────────────────

export type BusEvent =
  | { type: "message.part.updated"; sessionId: string; messageId: string; partId: string }
  | { type: "message.part.delta";   sessionId: string; messageId: string; partId: string; delta: string }
  | { type: "message.created";      sessionId: string; messageId: string }
  | { type: "message.completed";    sessionId: string; messageId: string }
  | { type: "permission.asked";     sessionId: string; requestId: string; tool: string; action: string }
  | { type: "permission.replied";   sessionId: string; requestId: string; granted: boolean }
  | { type: "session.busy";         sessionId: string }
  | { type: "session.idle";         sessionId: string }

type Handler = (event: BusEvent) => void | Promise<void>

// ── Bus ───────────────────────────────────────────────────────────────────

class Bus {
  private emitter = new EventEmitter()

  publish(event: BusEvent) {
    this.emitter.emit(event.type, event)
    this.emitter.emit("*", event)
  }

  subscribe(type: BusEvent["type"] | "*", handler: Handler) {
    this.emitter.on(type, handler)
    return () => this.emitter.off(type, handler)
  }

  once(type: BusEvent["type"]): Promise<BusEvent> {
    return new Promise((resolve) => {
      this.emitter.once(type, resolve)
    })
  }
}

export const bus = new Bus()
