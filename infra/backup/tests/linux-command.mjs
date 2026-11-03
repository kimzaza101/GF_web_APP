// Windows integration bridge: all credentials stay in a private temporary JSON
// file rather than WSL's command line. Linux/Actions runs do not need this file.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
const [config, command, ...args] = process.argv.slice(2);
const env = { ...process.env, ...JSON.parse(fs.readFileSync(config, "utf8")) };
env.PATH = `${path.dirname(process.execPath)}:${env.PATH}`;
const result = spawnSync(command, args, { env, stdio: "inherit" });
process.exitCode = result.status ?? 1;
