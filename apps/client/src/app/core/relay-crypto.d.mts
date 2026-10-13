export declare const RELAY_HPKE_SUITE: Readonly<{
  kem: "DHKEM(X25519,HKDF-SHA256)";
  kdf: "HKDF-SHA256";
  aead: "AES-256-GCM";
  mode: "base";
}>;
export declare const RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS: number;

export interface RelayContext {
  schema: 1;
  request_id: string;
  owner_id: string;
  direction: "phone-to-pc-request" | "pc-to-phone-result";
  expires_at: string;
  recipient_device_id: string;
  recipient_key_id: string;
}

export interface RelayEnvelope {
  version: 1;
  suite: typeof RELAY_HPKE_SUITE;
  recipient_key_id: string;
  enc: string;
  ciphertext: string;
}

export function canonicalRelayJson(value: unknown): string;
export function generateRelayKeyPair(): Promise<{
  publicKey: string;
  privateKey: string;
}>;
export function sealRelayPayload(
  recipientPublicKey: string,
  context: RelayContext,
  plaintext: string | Uint8Array,
  maxCiphertextChars?: number,
): Promise<RelayEnvelope>;
export function openRelayPayload(
  recipientPrivateKey: string,
  envelope: RelayEnvelope,
  context: RelayContext,
  nowMs?: number,
  maxCiphertextChars?: number,
): Promise<Uint8Array>;
export function openRelayJson(
  recipientPrivateKey: string,
  envelope: RelayEnvelope,
  context: RelayContext,
  maxCiphertextChars?: number,
): Promise<unknown>;
