const pgDumpFormat =
  "PostgreSQL plain SQL COPY, data-only, four R2 business tables";
const ownerFilteredFormat =
  "Owner-filtered Supabase CLI JSON query rendered as PostgreSQL plain SQL COPY, four R2 business tables";
export const OWNER_FILTERED_R2_SOURCE_MODE =
  "owner-filtered-supabase-cli-query-v1";

export function hasVerifiedR2ExportProvenance(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return false;
  }
  if (manifest.source_mode === undefined) {
    return (
      manifest.postgres_major === 17 &&
      /^pg_dump \(PostgreSQL\) 17\.11$/u.test(manifest.pg_dump_version) &&
      manifest.format === pgDumpFormat
    );
  }
  if (manifest.source_mode !== OWNER_FILTERED_R2_SOURCE_MODE) return false;
  return (
    manifest.postgres_major === 17 &&
    manifest.pg_dump_version === null &&
    manifest.format === ownerFilteredFormat &&
    /^[0-9a-f]{64}$/u.test(manifest.owner_snapshot_sha256_before) &&
    manifest.owner_snapshot_sha256_before ===
      manifest.owner_snapshot_sha256_after
  );
}
