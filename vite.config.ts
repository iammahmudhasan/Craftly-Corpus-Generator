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

/** One id per build: the Vercel commit, else the local commit, else the build time. */
function computeAppBuildId(): string {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (sha) return sha.slice(0, 12);
  try {
    const head = fs.readFileSync('.git/HEAD', 'utf8').trim();
    const ref = head.startsWith('ref: ') ? fs.readFileSync(`.git/${head.slice(5)}`, 'utf8').trim() : head;
    if (/^[0-9a-f]{12,}$/.test(ref)) return `${ref.slice(0, 12)}-${Date.now().toString(36)}`;
  } catch {
    // no git checkout
  }
  return `t${Date.now().toString(36)}`;
}

const APP_BUILD_ID = computeAppBuildId();

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      // Open tabs compare their baked-in id with this file to notice a new deploy (src/features/appUpdate).
      name: 'craftly-app-version',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'app-version.json', source: JSON.stringify({ build: APP_BUILD_ID }) });
      },
    },
  ],
  // A recorder loads its sound encoder only where the browser has none.
  worker: { format: 'es' },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change seldom, the workspace often: kept apart, a release does not download them again.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/, priority: 2 },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/, priority: 2 },
            { name: 'locks', test: /node_modules[\\/]@noble[\\/]/, priority: 2 },
          ],
        },
      },
    },
  },
  define: {
    __PROMPT_VERSION_HASH__: JSON.stringify(computePromptVersionHash()),
    __APP_BUILD_ID__: JSON.stringify(APP_BUILD_ID),
  },
});
