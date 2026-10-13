import { handleRelayPcKeyRequest } from "../_lib/relay.js";

export default async function relayPcKey(req, res) {
  await handleRelayPcKeyRequest(req, res);
}
