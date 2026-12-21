import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function useIsolatedRev4Database(label) {
  if (!/^[a-z0-9-]{1,32}$/u.test(label)) {
    throw new Error("Rev4 test database label is invalid.");
  }

  process.env.NODE_ENV ??= "test";
  const directory = path.resolve(process.cwd(), ".cache", "test-dbs");
  fs.mkdirSync(directory, { recursive: true });
  const databasePath = path.join(
    directory,
    `rev4-${label}-${process.pid}-${crypto.randomUUID()}.db`,
  );
  process.env.LOCAL_DB_PATH = databasePath;
  return databasePath;
}
