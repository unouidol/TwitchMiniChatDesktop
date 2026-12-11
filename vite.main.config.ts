import { defineConfig } from 'vite';
import { buildCommit, buildFlavor } from './build/buildIdentity.mjs';

// https://vitejs.dev/config
export default defineConfig({
  // Read by src/main/config/TmcBuildIdentity.ts; fixed in the bundle at build time.
  define: {
    'process.env.TMC_BUILD_FLAVOR': JSON.stringify(buildFlavor()),
    'process.env.TMC_BUILD_COMMIT': JSON.stringify(buildCommit()),
  },
});
