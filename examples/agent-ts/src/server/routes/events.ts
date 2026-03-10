import { Router, type Request, type Response } from "express"
import { bus, type BusEvent } from "../../bus"

const router = Router()

/**
 * GET /events
 * Server-Sent Events stream for all bus events.
 * Optional query: ?sessionId=xxx to filter to one session.
 *
 * Event format:
 *   data: <JSON>\n\n
 */
router.get("/", (req: Request, res: Response) => {
  const filterSession = req.query.sessionId as string | undefined

  res.setHeader("Content-Type", "text/event-stream")
  res.setHeader("Cache-Control", "no-cache")
  res.setHeader("Connection", "keep-alive")
  res.flushHeaders()

  // Helper to write an SSE event
  const send = (event: BusEvent) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`)
  }

  // Send initial ping
  res.write(`data: ${JSON.stringify({ type: "server.connected" })}\n\n`)

  // Subscribe to all events
  const unsubscribe = bus.subscribe("*", (event) => {
    if (filterSession) {
      if ("sessionId" in event && event.sessionId !== filterSession) return
    }
    send(event)
  })

  // Heartbeat every 15s to keep connection alive through proxies
  const heartbeat = setInterval(() => {
    res.write(`data: ${JSON.stringify({ type: "server.heartbeat" })}\n\n`)
  }, 15_000)

  // Cleanup on disconnect
  req.on("close", () => {
    clearInterval(heartbeat)
    unsubscribe()
  })
})

export default router
