// Shared test/ping lifecycle: create → probe → close, with uniform error mapping.
// Replaces three hand-rolled variants (testPgConnection / testMongoConnection /
// pingMongoConnection) that each repeated the same try/catch/close skeleton.
import { errorMessage } from "../errors.js";

export type ProbeResult<TInfo extends object> = ({ ok: true } & TInfo) | { ok: false; error: string };

export async function probeConnection<TClient, TInfo extends object>(opts: {
  create: () => TClient;
  run: (client: TClient) => Promise<TInfo>;
  close: (client: TClient) => Promise<void>;
  mapError?: (err: unknown) => string;
}): Promise<ProbeResult<TInfo>> {
  const mapError = opts.mapError ?? errorMessage;
  let client: TClient;
  try {
    client = opts.create();
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  try {
    const info = await opts.run(client);
    await opts.close(client);
    return { ok: true, ...info };
  } catch (err) {
    await opts.close(client).catch(() => {});
    return { ok: false, error: mapError(err) };
  }
}
