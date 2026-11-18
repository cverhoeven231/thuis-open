// Bundles the server and all its dependencies into a single ESM file so the
// Home Assistant add-on image only needs Node and dist/server.mjs.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: true,
  legalComments: 'none',
  // Optional native accelerators of `ws`; it falls back to JS when absent.
  external: ['bufferutil', 'utf-8-validate'],
  // Bundled CommonJS dependencies (fastify, pino, ws, …) still call require()
  // and read __dirname, which do not exist in ES modules.
  banner: {
    js: [
      "import { createRequire as __thuisCreateRequire } from 'node:module';",
      "import { fileURLToPath as __thuisFileURLToPath } from 'node:url';",
      "import { dirname as __thuisDirname } from 'node:path';",
      'const require = __thuisCreateRequire(import.meta.url);',
      'const __filename = __thuisFileURLToPath(import.meta.url);',
      'const __dirname = __thuisDirname(__filename);',
    ].join('\n'),
  },
  logLevel: 'info',
});
