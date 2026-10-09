# R2 encrypted relay HPKE rehearsal

- Checked: 2026-10-09 (Asia/Bangkok)
- Result: **15/15 synthetic checks passed; D20 remains Proposed**
- Script: `scripts/r2_e2e_hpke_rehearsal.mjs`
- JSON evidence: `relay-hpke-rehearsal-20261009T143228+0700.json`
- JSON SHA-256: `61b4a578827c9157bb075973d3cda14eac9557709d9188a9e50ed1694fe300a8`
- Runtime: Windows x64, Node `v24.18.0`, `@hpke/core@1.9.0` (MIT)
- Candidate profile: RFC 9180 Base mode; DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM; envelope version 1.

## Measured checks

- Phone-to-PC request and PC-to-phone result each encrypted and decrypted to the expected synthetic marker.
- HPKE `info` and AEAD additional data bind the schema version, run ID, request ID, owner ID, direction, expiry, recipient device ID, and recipient key ID.
- Changed run, owner, or direction; an unrelated private key; ciphertext tampering; and expiry were rejected.
- A revoked recipient key could not open its old envelope; the rotated active key opened a new result.
- Queue projection matched the explicit allow-list of routing IDs, deadline, one read-only tool capability, a synthetic short-lived capability, and opaque ciphertext reference. It contained no prompt/result marker or authorization header.
- A synthetic relay ciphertext object was purged at its expiry.
- A synthetic PKCS#8 key was wrapped and recovered in process, then used to open the rotated response.
- The JSON artifact records 15/15 checks and contains hashes/metadata only, not plaintext markers or private/recovery key material. This refreshed run followed harness formatting and lint cleanup.

## Reproduction

```powershell
node --check scripts/r2_e2e_hpke_rehearsal.mjs
node scripts/r2_e2e_hpke_rehearsal.mjs 'D:/GF_web_APP/docs/evidence/R2/relay-hpke-rehearsal-20261009T143228+0700.json'
```

The script refuses to overwrite an existing evidence file and constrains output to D:.

## Evidence boundary

This verifies a Windows Node synthetic implementation, not the app integration or a production relay. The current phone and PC platform keystores, user-confirmed QR pairing, actual Vercel/Supabase HTTPS flow, Android interoperability, offline deletion signaling, production key rotation/revocation, and an independently protected recovery copy were not exercised. The recovery key existed only in process memory. There is no Android device or separate recovery drive available in the current environment. Do not treat this evidence as D20 acceptance or permission to release P08.

Standards/library references: [RFC 9180](https://www.rfc-editor.org/rfc/rfc9180.html); [`@hpke/core` API](https://jsr.io/@hpke/core/doc).
