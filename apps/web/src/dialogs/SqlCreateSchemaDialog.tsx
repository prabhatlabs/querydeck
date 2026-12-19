import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { api } from "../lib/api";
import { isValidSqlIdentifier } from "../lib/sqlTypes";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

export function SqlCreateSchemaDialog({
  id,
  payload,
}: {
  id: string;
  payload: DialogPayloadMap["sqlCreateSchema"];
}) {
  const close = useDialogStore((s) => s.close);
  const [schema, setSchema] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const name = schema.trim();
    if (!isValidSqlIdentifier(name)) {
      setError("Schema name must start with a letter/underscore and contain only letters, digits, underscores.");
      return;
    }
    setPending(true);
    try {
      await api.sqlCreateSchema({ workspace: payload.workspaceId, schema: name });
      toast.success(`Created schema ${name}`);
      payload.onSuccess?.(name);
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create schema";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>New schema</DialogTitle>
        <DialogDescription>Creates an empty PostgreSQL schema. Policy-checked server-side.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="sc-name">Schema name</Label>
          <Input
            id="sc-name"
            value={schema}
            onChange={(e) => setSchema(e.target.value)}
            className="font-mono"
            placeholder="analytics"
          />
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Creating..." : "Create schema"}
        </Button>
      </DialogFooter>
    </>
  );
}
