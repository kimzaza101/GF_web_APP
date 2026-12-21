import { createRequire } from "node:module";

const boundary = globalThis[Symbol.for("gf.recoveryKit.moduleBoundary")];
if (!boundary) throw new Error("Recovery kit module guard must be preloaded.");

const recovery = await import("./local-portable-recovery.mjs");
const require = createRequire(import.meta.url);
const Database = require("better-sqlite3-multiple-ciphers");
const database = new Database(":memory:");
let sqliteVersion;
try {
  sqliteVersion = database
    .prepare("SELECT sqlite_version() AS version")
    .get().version;
} finally {
  database.close();
}

process.stdout.write(
  `${JSON.stringify({
    operation: "recovery-kit-import-probe",
    recoveryMainInvoked: false,
    restoreFunctionAvailable:
      typeof recovery.restorePortableRecoveryArchive === "function",
    sqliteNativeAddonLoaded: true,
    sqliteVersion,
    databaseScope: "in-memory capability probe only",
    importedModuleCount: boundary.loadedPaths.size,
    importedModulePaths: [...boundary.loadedPaths].sort(),
    outOfKitModuleImports: 0,
    archiveOrOwnerDatabaseOpened: false,
    remoteCallMade: false,
  })}\n`,
);
