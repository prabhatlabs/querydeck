// Spike 6 — Credential encryption round-trip
import { encryptSecret, decryptSecret } from "../src/crypto/credentials.js";

const PASS = process.env.QUERYDECK_PASSPHRASE ?? "spike-passphrase-change-me";
const SECRET = "postgres://user:super-secret-password@127.0.0.1/db";
const enc = encryptSecret(SECRET, PASS);
const dec = decryptSecret(enc, PASS);
console.log(`ciphertext (base64, ${enc.length} chars): ${enc.slice(0, 40)}...`);
console.log(`round-trip: ${dec === SECRET ? "PASS" : "FAIL"}`);
try {
  decryptSecret(enc, "wrong-passphrase");
  console.log("wrong-passphrase: FAIL");
  process.exit(1);
} catch {
  console.log("wrong-passphrase: PASS (correctly rejected)");
}
console.log("Decision: passphrase-derived key (scrypt + AES-256-GCM), key outside SQLite. OS keychain later.");
