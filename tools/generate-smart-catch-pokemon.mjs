// Generates src/main/smartCatch/smart-catch-pokemon.json from the Android app's
// bundled catalogs, so desktop Smart Catch resolves spawn names exactly as
// Android's PokemonTypeDexCatalog does (canonical name first, then an alias
// owned by a single entry; ambiguous aliases resolve to nothing).
//
// Usage: node tools/generate-smart-catch-pokemon.mjs <path to TwitchMiniChat checkout>
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const androidRoot = process.argv[2];
if (!androidRoot) throw new Error('Usage: node tools/generate-smart-catch-pokemon.mjs <TwitchMiniChat checkout>');
const assets = path.join(androidRoot, 'app/src/main/assets');
const catalogPath = path.join(assets, 'pcg_catalog/pcg_pokemon_catalog_v1.json');
const metadataPath = path.join(assets, 'pokemon_type_dex.json');
const catalogRaw = fs.readFileSync(catalogPath);
const metadataRaw = fs.readFileSync(metadataPath);
const catalog = JSON.parse(catalogRaw.toString('utf8'));
const metadata = JSON.parse(metadataRaw.toString('utf8'));

/** Same key as Android's PcgPokemonNameNormalizer. */
export function normalizeName(value) {
  return value.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9♀♂]+/g, ' ').trim().replace(/\s+/g, ' ');
}

const titleType = (type) => type.charAt(0) + type.slice(1).toLowerCase();
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

if (!Array.isArray(metadata.entries) || metadata.count !== metadata.entries.length) throw new Error('Metadata count mismatch');
const metadataGroups = new Map();
for (const item of metadata.entries) {
  const key = normalizeName(String(item.pcgName || '').trim());
  if (!key) throw new Error('Metadata entry with a blank PCG name');
  metadataGroups.set(key, [...(metadataGroups.get(key) || []), item]);
}
const optionalNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const optionalBoolean = (value) => (typeof value === 'boolean' ? value : null);

const seen = new Set();
const entries = catalog.pokemon.map((item) => {
  const key = normalizeName(item.displayName);
  if (!key || key !== item.normalizedName) throw new Error(`Normalized name mismatch for ${item.displayName}`);
  if (seen.has(key)) throw new Error(`Duplicate catalog name ${key}`);
  seen.add(key);
  if (!Array.isArray(item.types) || item.types.length === 0) throw new Error(`No type for ${item.displayName}`);
  const candidates = metadataGroups.get(key);
  const meta = candidates && candidates.length === 1 ? candidates[0] : null;
  const aliases = [item.displayName, item.normalizedName];
  if (meta) {
    aliases.push(meta.sourceKey, meta.displayName, meta.pcgName, ...(Array.isArray(meta.aliases) ? meta.aliases : []));
  }
  const extraAliases = [...new Set(aliases.map((alias) => normalizeName(String(alias || '').trim())))]
    .filter((alias) => alias && alias !== key);
  return {
    name: item.displayName,
    types: item.types.map(titleType),
    weightKg: meta ? optionalNumber(meta.weightKg) : null,
    baseSpeed: meta ? optionalNumber(meta.baseSpeed) : null,
    baseHp: meta ? optionalNumber(meta.baseHp) : null,
    evolvesTwice: meta ? optionalBoolean(meta.evolvesTwice) : null,
    ...(extraAliases.length ? { aliases: extraAliases } : {}),
  };
});

let androidCommit = null;
try {
  androidCommit = execFileSync('git', ['-C', androidRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  androidCommit = null;
}

const output = {
  schemaVersion: 1,
  source: {
    repository: 'unouidol/TwitchMiniChat',
    commit: androidCommit,
    catalogVersion: catalog.catalogVersion,
    catalogSha256: sha256(catalogRaw),
    metadataSha256: sha256(metadataRaw),
  },
  entries,
};
const outPath = path.join(path.dirname(new URL(import.meta.url).pathname), '../src/main/smartCatch/smart-catch-pokemon.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(output)}\n`);
console.log(`Wrote ${entries.length} entries (${entries.filter((entry) => entry.weightKg !== null).length} with statistics) to ${outPath}`);
