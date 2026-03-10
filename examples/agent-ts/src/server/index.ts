import express from "express"

// Initialize DB (runs CREATE TABLE IF NOT EXISTS)
import "../db"
// Register built-in tools
import "../tool"

import sessionRoutes from "./routes/session"
import eventsRouter from "./routes/events"

const app = express()
const PORT = parseInt(process.env.PORT ?? "3000", 10)

app.use(express.json())

// Routes
app.use("/sessions", sessionRoutes)
app.use("/events", eventsRouter)

// Health check
app.get("/health", (_req, res) => res.json({ ok: true }))

app.listen(PORT, () => {
  console.log(`Agent server running on http://localhost:${PORT}`)
  console.log(`  POST /sessions              — create session`)
  console.log(`  GET  /sessions              — list sessions`)
  console.log(`  POST /sessions/:id/prompt   — sync prompt`)
  console.log(`  POST /sessions/:id/prompt_async — async prompt`)
  console.log(`  GET  /events?sessionId=:id  — SSE event stream`)
})
