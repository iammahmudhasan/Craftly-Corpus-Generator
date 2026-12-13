import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function computePromptVersionHash(): string {
  try {
    const rootDir = path.dirname(fileURLToPath(import.meta.url));
    const promptPath = path.resolve(rootDir, 'public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md');
    const normalized = fs.readFileSync(promptPath, 'utf8').replace(/\r\n/g, '\n');
    return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 12);
  } catch {
    return '';
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __PROMPT_VERSION_HASH__: JSON.stringify(computePromptVersionHash()),
  },
});
