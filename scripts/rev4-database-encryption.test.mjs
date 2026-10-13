import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const projectRoot = process.cwd();
const databaseDirectory = path.join(projectRoot, ".cache", "test-dbs");
fs.mkdirSync(databaseDirectory, { recursive: true });

const { LocalDatabase } =
  await import("../apps/api/dist/local-data/database.js");
const { LocalFileRepository } =
  await import("../apps/api/dist/local-data/local-file.repository.js");
const { protectLocalDatabaseKeyHex, readLocalDatabaseKeyHex } =
  await import("../apps/api/dist/local-data/database-key.js");

function testDatabasePath() {
  return path.join(
    databaseDirectory,
    `rev4-encryption-${process.pid}-${crypto.randomUUID()}.db`,
  );
}

function cleanupDatabase(databasePath) {
  for (const filePath of [
    databasePath,
    `${databasePath}-wal`,
    `${databasePath}-shm`,
  ]) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
}

function withDatabaseKeyEnvironment(keyHex, keyFilePath, run) {
  const previous = {
    key: process.env.LOCAL_DB_KEY_HEX,
    keyPath: process.env.LOCAL_DB_KEY_PATH,
    encryptionRequired: process.env.LOCAL_DB_ENCRYPTION_REQUIRED,
    nodeEnv: process.env.NODE_ENV,
  };
  process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "true";
  process.env.LOCAL_DB_KEY_PATH = keyFilePath;
  process.env.NODE_ENV = "test";
  if (keyHex === undefined) delete process.env.LOCAL_DB_KEY_HEX;
  else process.env.LOCAL_DB_KEY_HEX = keyHex;
  try {
    return run();
  } finally {
    for (const [name, value] of [
      ["LOCAL_DB_KEY_HEX", previous.key],
      ["LOCAL_DB_KEY_PATH", previous.keyPath],
      ["LOCAL_DB_ENCRYPTION_REQUIRED", previous.encryptionRequired],
      ["NODE_ENV", previous.nodeEnv],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test("local System database encrypts SQLite pages and keeps FTS5/WAL usable", () => {
  const databasePath = testDatabasePath();
  const keyFilePath = `${databasePath}.dpapi`;
  const keyHex = crypto.randomBytes(32).toString("hex");
  let localDatabase;
  let plaintextPath;
  try {
    withDatabaseKeyEnvironment(keyHex, keyFilePath, () => {
      localDatabase = new LocalDatabase(databasePath);
      assert.equal(
        String(
          localDatabase.db.pragma("journal_mode", { simple: true }),
        ).toLowerCase(),
        "wal",
      );
      assert.equal(
        Number(localDatabase.db.pragma("secure_delete", { simple: true })),
        1,
      );
      localDatabase.db
        .prepare(
          `INSERT INTO notes
             (id, user_id, title, content, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(
          crypto.randomUUID(),
          crypto.randomUUID(),
          "Encrypted fixture",
          "encrypted searchable fixture",
          new Date().toISOString(),
          new Date().toISOString(),
        );
      const indexed = localDatabase.db
        .prepare(
          "SELECT COUNT(*) AS count FROM notes_fts WHERE notes_fts MATCH ?",
        )
        .get("encrypted");
      assert.equal(indexed?.count, 1);
      const header = fs
        .readFileSync(databasePath)
        .subarray(0, 16)
        .toString("binary");
      assert.notEqual(header, "SQLite format 3\0");
      localDatabase.db.close();
      localDatabase = undefined;
    });

    withDatabaseKeyEnvironment(
      crypto.randomBytes(32).toString("hex"),
      keyFilePath,
      () => {
        assert.throws(
          () => new LocalDatabase(databasePath),
          /cannot be opened with its configured key/u,
        );
      },
    );

    plaintextPath = testDatabasePath();
    const plaintext = new DatabaseSync(plaintextPath);
    plaintext.exec("CREATE TABLE plaintext_probe (value TEXT)");
    plaintext.close();
    withDatabaseKeyEnvironment(keyHex, `${plaintextPath}.dpapi`, () => {
      assert.throws(
        () => new LocalDatabase(plaintextPath),
        /database is plaintext/u,
      );
    });
    cleanupDatabase(plaintextPath);

    const missingKeyPath = testDatabasePath();
    withDatabaseKeyEnvironment(undefined, `${missingKeyPath}.dpapi`, () => {
      assert.throws(
        () => new LocalDatabase(missingKeyPath),
        /DPAPI key file is missing/u,
      );
    });
  } finally {
    if (localDatabase?.db.open) localDatabase.db.close();
    cleanupDatabase(databasePath);
    if (plaintextPath) cleanupDatabase(plaintextPath);
  }
});

test("opaque local file BLOBs are encrypted at rest and round-trip exactly", () => {
  const databasePath = testDatabasePath();
  const keyHex = crypto.randomBytes(32).toString("hex");
  const ownerId = crypto.randomUUID();
  const marker = Buffer.from(
    "synthetic-private-file-payload-" + crypto.randomUUID(),
  );
  let localDatabase;
  try {
    withDatabaseKeyEnvironment(keyHex, `${databasePath}.dpapi`, () => {
      localDatabase = new LocalDatabase(databasePath);
      const files = new LocalFileRepository(localDatabase);
      const item = files.create(ownerId, "opaque.bin", marker);
      assert.equal(item.size_bytes, marker.length);
      assert.deepEqual(files.getContent(ownerId, item.id)?.content, marker);
      localDatabase.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      localDatabase.db.close();
      localDatabase = undefined;
    });
    const persistedBytes = Buffer.concat(
      [databasePath, `${databasePath}-wal`].flatMap((filePath) =>
        fs.existsSync(filePath) ? [fs.readFileSync(filePath)] : [],
      ),
    );
    assert.equal(persistedBytes.includes(marker), false);
    assert.notEqual(
      fs.readFileSync(databasePath).subarray(0, 16).toString("binary"),
      "SQLite format 3\0",
    );
  } finally {
    if (localDatabase?.db.open) localDatabase.db.close();
    cleanupDatabase(databasePath);
  }
});

test("non-test local database paths require encryption by default", () => {
  const databaseDirectoryPath = path.join(
    projectRoot,
    ".cache",
    `rev4-encryption-policy-${process.pid}-${crypto.randomUUID()}`,
  );
  const databasePath = path.join(databaseDirectoryPath, "local.db");
  const previous = {
    key: process.env.LOCAL_DB_KEY_HEX,
    keyPath: process.env.LOCAL_DB_KEY_PATH,
    encryptionRequired: process.env.LOCAL_DB_ENCRYPTION_REQUIRED,
    nodeEnv: process.env.NODE_ENV,
  };
  try {
    delete process.env.LOCAL_DB_KEY_HEX;
    process.env.LOCAL_DB_KEY_PATH = path.join(
      databaseDirectoryPath,
      "missing.dpapi",
    );
    delete process.env.LOCAL_DB_ENCRYPTION_REQUIRED;
    process.env.NODE_ENV = "development";
    assert.throws(
      () => new LocalDatabase(databasePath),
      /requires encryption/u,
    );
    assert.equal(fs.existsSync(databasePath), false);
    process.env.LOCAL_DB_KEY_HEX = crypto.randomBytes(32).toString("hex");
    process.env.NODE_ENV = "production";
    assert.throws(
      () => new LocalDatabase(databasePath),
      /DPAPI-protected key file; raw key environment variables are disabled/u,
    );
    assert.equal(fs.existsSync(databasePath), false);
  } finally {
    for (const [name, value] of [
      ["LOCAL_DB_KEY_HEX", previous.key],
      ["LOCAL_DB_KEY_PATH", previous.keyPath],
      ["LOCAL_DB_ENCRYPTION_REQUIRED", previous.encryptionRequired],
      ["NODE_ENV", previous.nodeEnv],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (fs.existsSync(databaseDirectoryPath)) {
      const resolved = path.resolve(databaseDirectoryPath);
      assert.equal(path.dirname(resolved), path.join(projectRoot, ".cache"));
      assert.match(path.basename(resolved), /^rev4-encryption-policy-/u);
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  }
});

test("pairing and session-admin CLIs can operate on an encrypted System database", () => {
  const databasePath = testDatabasePath();
  const keyHex = crypto.randomBytes(32).toString("hex");
  const ownerId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();
  const accessTokenHash = crypto.randomBytes(32).toString("hex");
  const refreshTokenHash = crypto.randomBytes(32).toString("hex");
  const previousDatabasePath = process.env.LOCAL_DB_PATH;

  try {
    process.env.LOCAL_DB_PATH = databasePath;
    withDatabaseKeyEnvironment(keyHex, `${databasePath}.dpapi`, () => {
      const database = new LocalDatabase(databasePath);
      database.db
        .prepare(
          `INSERT INTO rev4_device_sessions
             (session_id, owner_id, device_id, access_token_hash,
              access_expires_at, refresh_token_hash, refresh_expires_at,
              created_at, last_refreshed_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
        )
        .run(
          sessionId,
          ownerId,
          deviceId,
          accessTokenHash,
          new Date(Date.now() + 60_000).toISOString(),
          refreshTokenHash,
          new Date(Date.now() + 3_600_000).toISOString(),
          new Date().toISOString(),
        );
      database.db.close();

      const childEnvironment = {
        ...process.env,
        LOCAL_DB_PATH: databasePath,
        LOCAL_OWNER_ID: ownerId,
        NODE_ENV: "test",
      };
      const pairingOutput = execFileSync(
        process.execPath,
        ["scripts/create-local-pairing-code.mjs"],
        { cwd: projectRoot, env: childEnvironment, encoding: "utf8" },
      );
      const pairingCode = pairingOutput.match(/Pairing code: (\d{6})/u)?.[1];
      assert.ok(pairingCode);

      const pairingDatabase = new LocalDatabase(databasePath);
      const pairing = pairingDatabase.db
        .prepare(
          "SELECT code_hash FROM rev4_device_pairings WHERE owner_id = ?",
        )
        .get(ownerId);
      assert.equal(
        pairing?.code_hash,
        crypto.createHash("sha256").update(pairingCode).digest("hex"),
      );
      pairingDatabase.db.close();

      const listOutput = execFileSync(
        process.execPath,
        ["scripts/manage-local-device-sessions.mjs", "list"],
        { cwd: projectRoot, env: childEnvironment, encoding: "utf8" },
      );
      assert.match(listOutput, new RegExp(sessionId, "u"));
      assert.equal(listOutput.includes(accessTokenHash), false);
      assert.equal(listOutput.includes(refreshTokenHash), false);

      const dryRunOutput = execFileSync(
        process.execPath,
        ["scripts/manage-local-device-sessions.mjs", "revoke", sessionId],
        { cwd: projectRoot, env: childEnvironment, encoding: "utf8" },
      );
      assert.match(dryRunOutput, /DRY RUN/u);

      const revokeOutput = execFileSync(
        process.execPath,
        [
          "scripts/manage-local-device-sessions.mjs",
          "revoke",
          sessionId,
          "--confirm",
        ],
        { cwd: projectRoot, env: childEnvironment, encoding: "utf8" },
      );
      assert.match(revokeOutput, /Revoked session/u);
      const checkDatabase = new LocalDatabase(databasePath);
      const revoked = checkDatabase.db
        .prepare(
          "SELECT revoked_at FROM rev4_device_sessions WHERE session_id = ?",
        )
        .get(sessionId);
      assert.equal(typeof revoked?.revoked_at, "string");
      checkDatabase.db.close();
    });
  } finally {
    if (previousDatabasePath === undefined) delete process.env.LOCAL_DB_PATH;
    else process.env.LOCAL_DB_PATH = previousDatabasePath;
    cleanupDatabase(databasePath);
  }
});

test(
  "Windows DPAPI key files round-trip without storing the database key in plaintext",
  { skip: process.platform !== "win32" },
  () => {
    const keyPath = path.join(
      databaseDirectory,
      `rev4-key-${process.pid}-${crypto.randomUUID()}.dpapi`,
    );
    const keyHex = crypto.randomBytes(32).toString("hex");
    try {
      const protectedFile = protectLocalDatabaseKeyHex(keyHex, projectRoot);
      assert.ok(!protectedFile.includes(keyHex));
      fs.writeFileSync(keyPath, protectedFile, {
        encoding: "utf8",
        flag: "wx",
      });
      assert.equal(readLocalDatabaseKeyHex(keyPath, projectRoot), keyHex);
    } finally {
      if (fs.existsSync(keyPath)) fs.unlinkSync(keyPath);
    }
  },
);

test(
  "the key initializer protects a new database key and refuses an existing database",
  { skip: process.platform !== "win32" },
  () => {
    const databasePath = testDatabasePath();
    const keyFilePath = `${databasePath}.dpapi`;
    const previousDatabasePath = process.env.LOCAL_DB_PATH;
    const childEnvironment = { ...process.env };
    childEnvironment.LOCAL_DB_PATH = databasePath;
    childEnvironment.LOCAL_DB_KEY_PATH = keyFilePath;
    childEnvironment.LOCAL_DB_ENCRYPTION_REQUIRED = "true";
    childEnvironment.NODE_ENV = "production";
    delete childEnvironment.LOCAL_DB_KEY_HEX;

    try {
      const initOutput = execFileSync(
        process.execPath,
        ["scripts/local-db-key.mjs", "init"],
        { cwd: projectRoot, env: childEnvironment, encoding: "utf8" },
      );
      assert.match(initOutput, /current-Windows-user DPAPI key file/u);
      const keyHex = readLocalDatabaseKeyHex(keyFilePath, projectRoot);
      assert.match(keyHex, /^[0-9a-f]{64}$/u);
      assert.equal(
        fs.readFileSync(keyFilePath, "utf8").includes(keyHex),
        false,
      );

      process.env.LOCAL_DB_PATH = databasePath;
      withDatabaseKeyEnvironment(undefined, keyFilePath, () => {
        const localDatabase = new LocalDatabase(databasePath);
        try {
          assert.notEqual(
            fs.readFileSync(databasePath).subarray(0, 16).toString("binary"),
            "SQLite format 3\0",
          );
        } finally {
          localDatabase.db.close();
        }
      });

      const databaseHashBeforeRefusal = crypto
        .createHash("sha256")
        .update(fs.readFileSync(databasePath))
        .digest("hex");
      const refusal = spawnSync(
        process.execPath,
        ["scripts/local-db-key.mjs", "init"],
        {
          cwd: projectRoot,
          env: childEnvironment,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        },
      );
      assert.equal(refusal.status, 1);
      assert.match(refusal.stderr, /existing database or sidecar/u);
      assert.equal(
        crypto
          .createHash("sha256")
          .update(fs.readFileSync(databasePath))
          .digest("hex"),
        databaseHashBeforeRefusal,
      );
    } finally {
      if (previousDatabasePath === undefined) delete process.env.LOCAL_DB_PATH;
      else process.env.LOCAL_DB_PATH = previousDatabasePath;
      cleanupDatabase(databasePath);
      if (fs.existsSync(keyFilePath)) fs.unlinkSync(keyFilePath);
    }
  },
);

test(
  "SQLCipher snapshots stay encrypted through the DPAPI backup and restore path",
  { skip: process.platform !== "win32" },
  () => {
    const databasePath = testDatabasePath();
    const backupPath = `${databasePath}.backup.dpapi`;
    const restoredPath = testDatabasePath();
    const tempRoot = path.join(
      databaseDirectory,
      `rev4-sqlcipher-backup-tmp-${process.pid}-${crypto.randomUUID()}`,
    );
    const wrapperTempRoot = `${tempRoot}-dpapi`;
    const keyHex = crypto.randomBytes(32).toString("hex");
    const keyFilePath = `${databasePath}.dpapi`;
    const marker = `SQLCipher backup fixture ${crypto.randomUUID()}`;
    const previousDatabasePath = process.env.LOCAL_DB_PATH;

    try {
      process.env.LOCAL_DB_PATH = databasePath;
      fs.writeFileSync(
        keyFilePath,
        protectLocalDatabaseKeyHex(keyHex, projectRoot),
        { encoding: "utf8", flag: "wx" },
      );
      withDatabaseKeyEnvironment(undefined, keyFilePath, () => {
        const source = new LocalDatabase(databasePath);
        source.db
          .prepare(
            `INSERT INTO notes
               (id, user_id, title, content, version, created_at, updated_at)
             VALUES (?, ?, ?, ?, 1, ?, ?)`,
          )
          .run(
            crypto.randomUUID(),
            crypto.randomUUID(),
            "Backup marker",
            marker,
            new Date().toISOString(),
            new Date().toISOString(),
          );
        source.db.close();

        const childEnvironment = {
          ...process.env,
          LOCAL_DB_PATH: databasePath,
          PYTHON_EXECUTABLE: process.env.PYTHON_EXECUTABLE || "python",
        };
        const backupOutput = execFileSync(
          process.execPath,
          ["scripts/local-sqlite-backup.mjs", "backup", backupPath, tempRoot],
          { cwd: projectRoot, env: childEnvironment, encoding: "utf8" },
        );
        assert.equal(JSON.parse(backupOutput).encryptedSnapshot, true);
        const backupBytes = fs.readFileSync(backupPath);
        assert.equal(
          backupBytes.includes(Buffer.from("SQLite format 3\0")),
          false,
        );
        assert.equal(backupBytes.includes(Buffer.from(marker)), false);

        const restoreOutput = execFileSync(
          process.execPath,
          [
            "scripts/local-sqlite-backup.mjs",
            "restore",
            backupPath,
            restoredPath,
            tempRoot,
          ],
          { cwd: projectRoot, env: childEnvironment, encoding: "utf8" },
        );
        assert.equal(JSON.parse(restoreOutput).encryptedSnapshot, true);

        const restored = new LocalDatabase(restoredPath);
        try {
          const row = restored.db
            .prepare("SELECT content FROM notes WHERE content = ?")
            .get(marker);
          assert.equal(row?.content, marker);
          assert.notEqual(
            fs.readFileSync(restoredPath).subarray(0, 16).toString("binary"),
            "SQLite format 3\0",
          );
        } finally {
          restored.db.close();
        }
      });
    } finally {
      if (previousDatabasePath === undefined) delete process.env.LOCAL_DB_PATH;
      else process.env.LOCAL_DB_PATH = previousDatabasePath;
      for (const databaseFile of [databasePath, restoredPath]) {
        cleanupDatabase(databaseFile);
      }
      for (const filePath of [backupPath, keyFilePath]) {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
      for (const directoryPath of [tempRoot, wrapperTempRoot]) {
        if (fs.existsSync(directoryPath)) {
          const resolved = path.resolve(directoryPath);
          assert.equal(path.dirname(resolved), databaseDirectory);
          assert.match(path.basename(resolved), /^rev4-sqlcipher-backup-tmp-/u);
          fs.rmSync(resolved, { recursive: true, force: true });
        }
      }
    }
  },
);
