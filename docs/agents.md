# Connecting agents (MCP + Agent Skill)

Any agent that speaks the [Model Context Protocol](https://modelcontextprotocol.io)
can read and edit a board: Claude Code, Claude Desktop, Cursor, VS Code
Copilot, Codex, Gemini CLI, and others. The optional Agent Skill in
`skills/infinite-canvas-story/SKILL.md` teaches agents how to use the tools
well; it follows the open [Agent Skills](https://agentskills.io) format.

## 1. Build the server

```sh
npm install
npm run build:mcp      # writes mcp/dist/server.mjs
```

## 2. Add it to your agent

The server runs over stdio. Most clients take a JSON entry like this
(use the absolute path to your checkout):

```json
{
  "mcpServers": {
    "infinite-canvas-story": {
      "command": "node",
      "args": ["/path/to/infinite-canva/mcp/dist/server.mjs"]
    }
  }
}
```

- Claude Code: `claude mcp add infinite-canvas-story -- node /path/to/infinite-canva/mcp/dist/server.mjs`
- Claude Desktop, Cursor, Windsurf, Gemini CLI: add the `mcpServers` entry to
  the client's MCP config file.
- VS Code: same entry under `"servers"` in `.vscode/mcp.json`, with `"type": "stdio"`.
- Codex: `[mcp_servers.infinite-canvas-story]` with `command` and `args` in `~/.codex/config.toml`.

## 3. Open the board

Open the app (`npm run dev`, then http://localhost:5173). It connects to the
running MCP server by itself; the top bar shows **Agent connected**. Every
agent change is one undo step in the app.

### Hosted copy (e.g. Vercel)

The app also works when hosted, but the agent still runs on your computer.
Click **Connect agent** in the top bar (your browser may ask to allow access
to local devices) and start the MCP server with your site's address allowed:

```json
"env": { "ICS_ALLOWED_ORIGINS": "https://your-board.vercel.app" }
```

Boards live in each browser's local storage, so a hosted copy starts empty
on every device; move boards with Export / Import.

## Options

| Flag / env | Default | Meaning |
| --- | --- | --- |
| `--board <file>` / `ICS_BOARD` | none | Work on an exported `.board.json` when the app is not open (no `view_board` pictures in this mode). Created if missing. |
| `--port <n>` / `ICS_BRIDGE_PORT` | 7457 | Local bridge port. Set `VITE_ICS_BRIDGE_PORT` for the app to match. |
| `ICS_ALLOWED_ORIGINS` | localhost:5173 and :4173 | Comma-separated origins allowed to connect as the board app. |

The bridge listens on 127.0.0.1 only and accepts only the board app's origin,
so other web pages cannot drive your board. One agent session holds the
bridge at a time; a second one falls back to file mode (or explains that the
app is connected elsewhere).

## Skill

Install the skill where your agent looks for skills, for example
`~/.claude/skills/infinite-canvas-story/` for Claude Code, or your client's
skills folder. Copy the whole `skills/infinite-canvas-story` folder.

## Tools

| Tool | What it does |
| --- | --- |
| `board_overview` | Areas, story flow lines, counts, library stats. Start here. |
| `list_items` | Items filtered by type, area or tag. |
| `search_board` | Keyword search over items, areas and unplaced assets. |
| `get_item` | One item in full, with incoming and outgoing arrows. |
| `list_assets` | Library files, placed or not, with notes. |
| `view_image` | An image, GIF or video frame. |
| `view_board` | A picture of the board, an area or items (app must be open). |
| `add_note`, `add_link` | New text note or link card. |
| `add_images` | Download images/videos into the library; place them or not. |
| `place_assets` | Put library assets on the canvas. |
| `connect_items` | Arrow from one item to another, with a label. |
| `update_item` | Title, description, tags, sources, text, position, size. |
| `delete_items` | Remove items (user can undo). |
| `set_area` | Create a manual area, or rename/describe/recolor/pin one. |
| `rename_board` | Board name. |
