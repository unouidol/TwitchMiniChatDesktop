/**
 * Build flavor and commit, read once from the environment at build time.
 *
 * `TMC_BUILD_FLAVOR` is `stable` (default) or `dev`; the dev app has its own name
 * and profile and installs beside the published one, like Android's dev flavor.
 * `TMC_BUILD_COMMIT` is the full or short commit the build was made from.
 * Anything else fails the build instead of producing an app of unknown identity.
 */
export function buildFlavor(env = process.env) {
  const value = env.TMC_BUILD_FLAVOR;
  if (value === undefined || value === '' || value === 'stable') return 'stable';
  if (value === 'dev') return 'dev';
  throw new Error(`TMC_BUILD_FLAVOR must be "stable" or "dev", not ${JSON.stringify(value)}.`);
}

export function buildCommit(env = process.env) {
  const value = env.TMC_BUILD_COMMIT;
  if (value === undefined || value === '') return null;
  if (!/^[0-9a-f]{7,40}$/.test(value)) throw new Error('TMC_BUILD_COMMIT must be a hexadecimal commit hash.');
  return value.slice(0, 7);
}
