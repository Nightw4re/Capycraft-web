export const armoryManifestLimitVariable = 'CAPYCRAFT_ARMORY_MANIFEST_LIMIT_MIB';
export const defaultArmoryManifestLimitMiB = 64;
export const maxArmoryManifestLimitMiB = 1024;
const mebibyte = 1024 * 1024;

export type ArmoryManifestLimit = {
  /** Largest uncompressed armor.json accepted, in bytes */
  bytes: number;
  mib: number;
  /** Set when the configured value was rejected and the default applies */
  warning?: string;
};

/**
 * Reads the Armory manifest size limit from CAPYCRAFT_ARMORY_MANIFEST_LIMIT_MIB (whole MiB, 1-1024).
 * Unset or empty uses 64 MiB. An invalid value falls back to the default with a warning instead of
 * stopping the API, so a typo in .env.local never takes the site down.
 */
export function readArmoryManifestLimit(env: NodeJS.ProcessEnv = process.env): ArmoryManifestLimit {
  const raw = env[armoryManifestLimitVariable]?.trim();
  if (!raw) return { bytes: defaultArmoryManifestLimitMiB * mebibyte, mib: defaultArmoryManifestLimitMiB };
  const mib = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (Number.isSafeInteger(mib) && mib >= 1 && mib <= maxArmoryManifestLimitMiB) return { bytes: mib * mebibyte, mib };
  return {
    bytes: defaultArmoryManifestLimitMiB * mebibyte,
    mib: defaultArmoryManifestLimitMiB,
    warning: `${armoryManifestLimitVariable} must be a whole number of MiB from 1 to ${maxArmoryManifestLimitMiB}; `
      + `using the default ${defaultArmoryManifestLimitMiB} MiB.`,
  };
}

/** Human-readable size with exact bytes, for logs */
export function formatManifestSize(bytes: number) {
  return `${(bytes / mebibyte).toFixed(2)} MiB (${bytes} bytes)`;
}
