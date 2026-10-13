import { handleRelayClientKeyRequest } from "../_lib/relay.js";

export default async function relayClientKeys(req, res) {
  await handleRelayClientKeyRequest(req, res);
}
