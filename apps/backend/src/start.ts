// Single-server launcher: parses -p/--port and -h/--host, then boots the backend.
// Args are forwarded from the root script: `bun run start:app -p 3200 -h 0.0.0.0`.
import process from "node:process";
import { parseArgs } from "node:util";

const USAGE = "Usage: bun run start:app [-p <port>] [-h <host>] [--help]";

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

function parseCli(): { port?: string; host?: string; help?: boolean } {
  try {
    return parseArgs({
      options: {
        port: { type: "string", short: "p" },
        host: { type: "string", short: "h" },
        help: { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

function validPort(raw: string): number {
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return fail(`Invalid port: ${raw} (expected an integer from 1 to 65535)`);
  }
  return port;
}

const values = parseCli();
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

if (values.port !== undefined) process.env.QUERYDECK_PORT = String(validPort(values.port));
if (values.host !== undefined) {
  const host = values.host.trim();
  if (!host) fail("Invalid host: expected a non-empty value");
  process.env.QUERYDECK_HOST = host;
}

await import("./index.js");
