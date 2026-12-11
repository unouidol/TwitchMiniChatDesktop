import fs from 'node:fs';
import { buildCommit, buildFlavor } from './buildIdentity.mjs';

/** Stamp only public display metadata. The dev flavor's own profile path is set by main (TmcBuildIdentity). */
export function appVersionPlugin(kind = 'dev') {
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '.').slice(0, 15) + 'Z';
  const dev = buildFlavor() === 'dev';
  const commit = buildCommit();
  const label = `v${manifest.version}${dev ? '-dev' : ''}${commit ? ` · ${commit}` : ''} · ${kind} ${stamp}`;
  const name = dev ? 'TMC desktop Dev' : 'TMC desktop';
  return {
    name: 'tmc-app-version',
    transformIndexHtml(html) {
      return html.replace('<title>TMC desktop</title>', `<title>${name} ${label}</title>`)
        .replace('<span data-tmc-app-version></span>', `<span data-tmc-app-version>${label}</span>`);
    },
  };
}
