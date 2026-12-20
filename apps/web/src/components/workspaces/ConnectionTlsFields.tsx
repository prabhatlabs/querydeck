import type { ChangeEvent } from "react";
import type { ConnectionEngine } from "@querydeck/core/uri";
import type { SslMode } from "@querydeck/types";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Textarea } from "@querydeck/ui/components/ui/textarea";
import {
  sslModeDescription,
  sslModeLabel,
  sslModeOptions,
  type StoredTlsFlags,
  type TlsDraft,
} from "../../lib/workspaceForm";

interface Props {
  engine: ConnectionEngine;
  ssl: SslMode;
  onSslChange: (mode: SslMode) => void;
  draft: TlsDraft;
  onDraftChange: (next: TlsDraft) => void;
  stored: StoredTlsFlags;
}

async function readPemFile(event: ChangeEvent<HTMLInputElement>, onText: (text: string) => void) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    onText(await file.text());
  } catch {
    // Reading a local file can fail if it was removed; the textarea still works for pasting.
  }
}

function UploadPemLink({ label, onText }: { label: string; onText: (text: string) => void }) {
  return (
    <label className="cursor-pointer text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
      Upload file
      <input
        type="file"
        aria-label={label}
        accept=".pem,.crt,.cer,.key,text/plain"
        className="sr-only"
        onChange={(e) => void readPemFile(e, onText)}
      />
    </label>
  );
}

function PemTextarea({
  id,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <Textarea
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={3}
      maxLength={32000}
      className="font-mono text-xs"
      placeholder={placeholder}
      autoComplete="off"
      spellCheck={false}
    />
  );
}

export function ConnectionTlsFields({ engine, ssl, onSslChange, draft, onDraftChange, stored }: Props) {
  const caSaved = stored.hasCaCert && !draft.clearCaCert;
  const clientSaved = stored.hasClientCert && !draft.clearClientCert;

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="ws-ssl">SSL / TLS mode</Label>
        <Select
          value={ssl}
          onValueChange={(value) => {
            const option = sslModeOptions(engine).find((item) => item.value === value);
            if (option) onSslChange(option.value);
          }}
        >
          <SelectTrigger id="ws-ssl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sslModeOptions(engine).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {sslModeLabel(ssl)} — {sslModeDescription(engine, ssl)}
        </p>
      </div>

      <div className="space-y-3 border border-border p-3">
        <div className="space-y-0.5">
          <p className="font-medium">TLS certificates</p>
          <p className="text-xs text-muted-foreground">
            Optional PEM material for server verification and mutual TLS. Saved values are never shown again; leave a
            field blank to keep it, or clear it explicitly.
          </p>
        </div>

        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Label htmlFor="ws-tls-ca">CA certificate (optional)</Label>
              {caSaved && <Badge variant="secondary">Saved</Badge>}
              {stored.hasCaCert && draft.clearCaCert && <Badge variant="outline">Will clear on save</Badge>}
            </div>
            <div className="flex items-center gap-3">
              <UploadPemLink
                label="Upload CA certificate file"
                onText={(caCert) => onDraftChange({ ...draft, caCert, clearCaCert: false })}
              />
              {stored.hasCaCert &&
                (draft.clearCaCert ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => onDraftChange({ ...draft, clearCaCert: false })}
                  >
                    Undo
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-destructive"
                    onClick={() => onDraftChange({ ...draft, caCert: "", clearCaCert: true })}
                  >
                    Clear saved
                  </Button>
                ))}
            </div>
          </div>
          <PemTextarea
            id="ws-tls-ca"
            value={draft.caCert}
            onChange={(caCert) => onDraftChange({ ...draft, caCert, clearCaCert: false })}
            placeholder={caSaved ? "Saved — paste or upload a new certificate to replace it" : "-----BEGIN CERTIFICATE-----"}
          />
          {caSaved && !draft.caCert.trim() && (
            <p className="text-xs text-muted-foreground">Saved CA certificate — leave blank to keep it.</p>
          )}
          {stored.hasCaCert && draft.clearCaCert && (
            <p className="text-xs text-muted-foreground">The saved CA certificate will be removed when you save.</p>
          )}
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <p className="font-medium">Client certificate (mTLS, optional)</p>
                {clientSaved && <Badge variant="secondary">Saved</Badge>}
                {stored.hasClientCert && draft.clearClientCert && (
                  <Badge variant="outline">Will clear on save</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Provide both the client certificate and its private key.
              </p>
            </div>
            {stored.hasClientCert &&
              (draft.clearClientCert ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  onClick={() => onDraftChange({ ...draft, clearClientCert: false })}
                >
                  Undo
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0 text-destructive"
                  onClick={() =>
                    onDraftChange({ ...draft, clientCert: "", clientKey: "", clearClientCert: true })
                  }
                >
                  Clear saved
                </Button>
              ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ws-tls-client-cert">Client certificate</Label>
              <PemTextarea
                id="ws-tls-client-cert"
                value={draft.clientCert}
                onChange={(clientCert) => onDraftChange({ ...draft, clientCert, clearClientCert: false })}
                placeholder={clientSaved ? "Saved — paste a new certificate to replace it" : "-----BEGIN CERTIFICATE-----"}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ws-tls-client-key">Client key</Label>
              <PemTextarea
                id="ws-tls-client-key"
                value={draft.clientKey}
                onChange={(clientKey) => onDraftChange({ ...draft, clientKey, clearClientCert: false })}
                placeholder={clientSaved ? "Saved — paste a new key to replace it" : "-----BEGIN PRIVATE KEY-----"}
              />
            </div>
          </div>
          {clientSaved && !draft.clientCert.trim() && !draft.clientKey.trim() && (
            <p className="text-xs text-muted-foreground">Saved client certificate and key — leave blank to keep them.</p>
          )}
          {stored.hasClientCert && draft.clearClientCert && (
            <p className="text-xs text-muted-foreground">
              The saved client certificate and key will be removed when you save.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
