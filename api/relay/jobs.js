import { handleRelayRequest } from "../_lib/relay.js";

export default async function relayJobs(req, res) {
  await handleRelayRequest(req, res);
}
