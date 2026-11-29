// Encryption settings (Settings page). Describes where the workspace-encryption key lives.
// Never contains the key itself.
export type EncryptionSource = "env" | "local-key" | "dev-fallback";

export interface EncryptionStatus {
  /** "env" = QUERYDECK_PASSPHRASE override, "local-key" = app-managed ~/.querydeck/key.json, "dev-fallback" = legacy dev passphrase. */
  source: EncryptionSource;
  createdAt: string | null;
  updatedAt: string | null;
  /** Path of the key file (not secret, shown for transparency). */
  keyPath: string;
}

export interface RotateEncryptionResponse {
  ok: boolean;
  /** Number of saved connection URIs re-encrypted under the new key. */
  reencrypted: number;
}
