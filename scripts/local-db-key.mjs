import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  protectLocalDatabaseKeyHex,
  resolveLocalDatabaseKeyPath,
} from "../apps/api/dist/local-data/database-key.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const command = process.argv[2];
if (command !== "init") {
  process.stderr.write("Usage: npm run local:db-key:init\n");
  process.exitCode = 2;
} else {
  const databasePath = path.resolve(
    projectRoot,
    process.env.LOCAL_DB_PATH || path.join(".local-data", "local_secretary.db"),
  );
  const keyPath = resolveLocalDatabaseKeyPath(projectRoot);
  const databaseSidecars = [
    databasePath,
    `${databasePath}-wal`,
    `${databasePath}-shm`,
  ];
  if (databaseSidecars.some((filePath) => fs.existsSync(filePath))) {
    throw new Error(
      "Refusing to create a key beside an existing database or sidecar. Choose a new empty encrypted database path; do not use this command to migrate existing data.",
    );
  }
  if (fs.existsSync(keyPath)) {
    throw new Error(
      "Refusing to overwrite an existing local database key file.",
    );
  }

  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  const keyHex = crypto.randomBytes(32).toString("hex");
  const protectedEnvelope = protectLocalDatabaseKeyHex(keyHex, projectRoot);
  fs.writeFileSync(keyPath, protectedEnvelope, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600,
  });
  process.stdout.write(
    `Created a current-Windows-user DPAPI key file at ${keyPath}. It is not a separate recovery copy.\n`,
  );
}
