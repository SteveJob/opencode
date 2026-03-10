import { ToolDefinition } from "./tool"

class ToolRegistry {
  private tools = new Map<string, ToolDefinition>()

  register(tool: ToolDefinition) {
    this.tools.set(tool.id, tool)
  }

  get(id: string): ToolDefinition | undefined {
    return this.tools.get(id)
  }

  all(): ToolDefinition[] {
    return Array.from(this.tools.values())
  }
}

export const registry = new ToolRegistry()
