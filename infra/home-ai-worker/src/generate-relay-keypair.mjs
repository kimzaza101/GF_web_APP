import { generateRelayKeyPair } from "../../../apps/client/src/app/core/relay-crypto.mjs";

process.stdout.write(`${JSON.stringify(await generateRelayKeyPair())}\n`);
