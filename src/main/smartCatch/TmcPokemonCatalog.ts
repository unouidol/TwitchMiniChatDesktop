import catalogDocument from './smart-catch-pokemon.json';
import { normalizePokemonName } from '../../shared/smartCatch/TmcSmartCatch';

/**
 * Pokémon data used to score Smart Catch suggestions.
 *
 * `smart-catch-pokemon.json` is generated from the Android app's bundled catalogs
 * by `tools/generate-smart-catch-pokemon.mjs`; its `source` block names the
 * Android commit and the SHA-256 of both inputs. Regenerate it instead of editing it.
 */
export type TmcPokemonEntry = {
  readonly name: string;
  readonly types: readonly string[];
  readonly weightKg: number | null;
  readonly baseSpeed: number | null;
  readonly baseHp: number | null;
  readonly evolvesTwice: boolean | null;
};

type RawEntry = TmcPokemonEntry & { readonly aliases?: readonly string[] };

/**
 * Resolves a spawn name like Android `PokemonTypeDexCatalog.find`: the canonical
 * name first, then an alias that belongs to exactly one entry. An alias shared by
 * several entries resolves to nothing rather than guessing.
 */
export class TmcPokemonCatalog {
  private readonly byName = new Map<string, TmcPokemonEntry>();
  private readonly byUniqueAlias = new Map<string, TmcPokemonEntry>();

  constructor(entries: readonly RawEntry[]) {
    const aliasOwners = new Map<string, Set<TmcPokemonEntry>>();
    for (const raw of entries) {
      const key = normalizePokemonName(raw.name);
      if (!key || this.byName.has(key)) throw new Error(`Smart Catch catalog: blank or duplicate name "${raw.name}".`);
      if (raw.types.length === 0) throw new Error(`Smart Catch catalog: "${raw.name}" has no type.`);
      const entry: TmcPokemonEntry = { name: raw.name, types: raw.types, weightKg: raw.weightKg, baseSpeed: raw.baseSpeed,
        baseHp: raw.baseHp, evolvesTwice: raw.evolvesTwice };
      this.byName.set(key, entry);
      for (const alias of [key, ...(raw.aliases ?? [])]) {
        const owners = aliasOwners.get(alias) ?? new Set<TmcPokemonEntry>();
        owners.add(entry);
        aliasOwners.set(alias, owners);
      }
    }
    for (const [alias, owners] of aliasOwners) {
      const [owner] = owners;
      if (owners.size === 1 && owner) this.byUniqueAlias.set(alias, owner);
    }
  }

  find(rawName: string): TmcPokemonEntry | null {
    const key = normalizePokemonName(rawName);
    if (!key) return null;
    return this.byName.get(key) ?? this.byUniqueAlias.get(key) ?? null;
  }
}

/** The bundled catalog, built once. */
export function loadBundledPokemonCatalog(): TmcPokemonCatalog {
  return new TmcPokemonCatalog(catalogDocument.entries);
}
