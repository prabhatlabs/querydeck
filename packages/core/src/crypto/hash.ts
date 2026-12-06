import { createHash } from "node:crypto";

/** SHA-256 hex digest — shared by agent tokens and session tokens. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
