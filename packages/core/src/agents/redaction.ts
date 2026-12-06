// Agent-facing output shaping. Engine services return full rows/documents for the human
// UI; MCP tool results pass through this helper so credential-like fields never enter an
// agent's context. This is presentation-layer defence in depth — it must NOT be treated
// as authorization, and it does not modify what the services return to humans (§4.3).
const REDACTED = "[REDACTED]";
const DEPTH_LIMIT = 64;

/** Keys are normalized (lowercase, alphanumerics only) so `passwordRecoverable` matches. */
function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const SENSITIVE_KEYS = new Set([
  "password",
  "passwd",
  "pwd",
  "passwordhash",
  "passwordrecoverable",
  "recoverablepassword",
  "passwordrecovered",
  "passwordconfirmation",
  "oldpassword",
  "newpassword",
  "secret",
  "secretkey",
  "clientsecret",
  "totpsecret",
  "token",
  "authtoken",
  "bearertoken",
  "jwttoken",
  "csrftoken",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "sessiontoken",
  "sessionid",
  "devicetoken",
  "pushtoken",
  "apikey",
  "xapikey",
  "privatekey",
  "accesskey",
  "encryptionkey",
  "signingkey",
  "recoveryphrase",
  "recoverycode",
  "seedphrase",
  "otp",
  "pin",
  "authorization",
  "cookie",
  "setcookie",
  "googlesub",
  "ssn",
  "taxid",
  "creditcard",
  "cardnumber",
  "cvv",
  "cvc",
  "bankaccount",
  "iban",
  "routingnumber",
]);

export function sanitizeAgentResult(value: unknown, depth = 0): unknown {
  if (depth > DEPTH_LIMIT) return "[DEPTH_LIMIT]";
  if (Array.isArray(value)) return value.map((v) => sanitizeAgentResult(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEYS.has(normalizeKey(key)) ? REDACTED : sanitizeAgentResult(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Sanitize a JSON tool result. Non-JSON text (e.g. a plain error) is passed through. */
export function sanitizeAgentText(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  return JSON.stringify(sanitizeAgentResult(parsed));
}
