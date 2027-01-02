import type { ConnectGuide } from './connect.types';

const ASK = 'Mark my attendance in Craftly for today.';
const SIGN_IN = 'The browser opens: sign in to Craftly and choose what it may do.';

/** The line of a settings file, which differs only in what an app calls the address. */
const entry = (name: string, address: string) => JSON.stringify({ mcpServers: { craftly: { [name]: address } } }, null, 2);

/** Cursor asks before it adds anything. */
const cursorLink = (address: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=craftly&config=${encodeURIComponent(btoa(JSON.stringify({ url: address })))}`;

/**
 * How a member starts from the other side. Every app that speaks MCP can be connected; these are only the steps we
 * can name, and the last ones are for all the others. The apps move their menus now and then, so the steps stay short.
 */
export const guidesFor = (address: string): ConnectGuide[] => [
  {
    id: 'claude',
    label: 'Claude',
    steps: [
      { text: 'In Claude, open Settings, then Connectors, and choose Add custom connector.' },
      { text: 'Name it Craftly and paste this address:', copy: address },
      { text: 'Press Connect, sign in to Craftly and choose what Claude may do.' },
      { text: 'Ask Claude, for example:', copy: ASK },
    ],
    note: 'In a Team or Enterprise account an owner adds the connector first; then every member connects with their own account.',
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    steps: [
      { text: 'In ChatGPT on the web, open Settings, then Apps & Connectors, and switch on Developer mode under Advanced settings.' },
      { text: 'Create a new app or connector, name it Craftly, choose OAuth and paste this address:', copy: address },
      { text: 'Connect it, sign in to Craftly and choose what ChatGPT may do.' },
      { text: 'Switch Craftly on in a new chat and ask, for example:', copy: ASK },
    ],
    note: 'Whether your plan offers this, and the names of the menus, is up to OpenAI.',
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    steps: [
      { text: 'Run this once in a terminal:', copy: `claude mcp add --scope user --transport http craftly ${address}` },
      { text: 'Then sign in:', copy: 'claude mcp login craftly' },
      { text: SIGN_IN },
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    steps: [
      { text: 'Run this once in a terminal:', copy: `codex mcp add craftly --url ${address}` },
      { text: 'If it did not ask you to sign in, run this too:', copy: 'codex mcp login craftly' },
      { text: SIGN_IN },
    ],
    note: 'The Codex extension of your editor uses the same settings.',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    steps: [
      { text: 'Press the button and say yes in Cursor:', open: { label: 'Add to Cursor', href: cursorLink(address) } },
      { text: 'In the settings of Cursor, under MCP, press Connect next to craftly.' },
      { text: SIGN_IN },
    ],
    note: `By hand: put this address into the file ~/.cursor/mcp.json as "url" of a server named craftly: ${address}`,
  },
  {
    id: 'vscode',
    label: 'VS Code',
    steps: [
      { text: 'Open the Command Palette (Ctrl or Cmd, Shift and P) and choose MCP: Add Server, then HTTP.' },
      { text: 'Paste this address and name it craftly:', copy: address },
      { text: 'Start the server when VS Code asks. The browser opens: sign in to Craftly and choose what it may do.' },
    ],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    steps: [
      { text: 'In the agent panel, open the menu with the three dots, then MCP Servers, Manage MCP Servers, View raw config.' },
      { text: 'Add craftly to the file and save it:', copy: entry('serverUrl', address) },
      { text: 'Go back to Manage MCP Servers, refresh the list and sign in to craftly.' },
    ],
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    steps: [
      { text: 'Run this once in a terminal:', copy: `gemini mcp add --scope user --transport http craftly ${address}` },
      { text: 'Start gemini and type:', copy: '/mcp auth craftly' },
      { text: SIGN_IN },
    ],
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    steps: [
      { text: 'Open the MCP servers of Cascade in the settings and choose to edit the raw config.' },
      { text: 'Add craftly to the file and save it:', copy: entry('serverUrl', address) },
      { text: 'Refresh the list and sign in to craftly.' },
    ],
  },
  {
    id: 'other',
    label: 'Any other app',
    steps: [
      { text: 'Look in its settings for MCP, Connectors, Integrations or Tools, and add a remote server (also called HTTP or Streamable HTTP) with this address:', copy: address },
      { text: 'If it asks how to sign in, choose OAuth and leave client ID and secret empty. Then sign in to Craftly and choose what it may do.' },
      { text: 'If it wants a settings file instead, add this. Some apps write serverUrl or httpUrl for url:', copy: entry('url', address) },
      { text: 'If it can only start programs on the computer, give it this command (needs Node.js):', copy: `npx -y mcp-remote ${address}` },
    ],
    note: 'This is for every app that speaks MCP, the common language for connecting assistants: Grok, Perplexity, Mistral, Copilot, Cline, Zed, Warp, JetBrains, Kiro, Raycast, opencode and many more.',
  },
];
