import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Textarea } from "@querydeck/ui/components/ui/textarea";
import { api } from "../lib/api";
import { isValidSqlIdentifier } from "../lib/sqlTypes";
import { formatSql } from "../lib/sqlFormat";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

export function SqlCreateViewDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlCreateView"] }) {
  const close = useDialogStore((s) => s.close);
  const [name, setName] = useState("");
  const [sql, setSql] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const viewName = name.trim();
    if (!isValidSqlIdentifier(viewName)) {
      setError("View name must start with a letter/underscore and contain only letters, digits, underscores.");
      return;
    }
    if (!sql.trim()) {
      setError("View definition (a SELECT statement) is required.");
      return;
    }
    setPending(true);
    try {
      await api.sqlCreateView({ workspace: payload.workspaceId, schema: payload.schema, name: viewName, sql });
      toast.success(`Created view ${payload.schema}.${viewName}`);
      payload.onSuccess?.(viewName);
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create view";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>New view — {payload.schema}</DialogTitle>
        <DialogDescription>
          The definition must be a single read-only SELECT. Validated server-side before execution.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="sv-name">View name</Label>
          <Input
            id="sv-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="font-mono"
            placeholder="active_users"
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="sv-sql">SELECT statement</Label>
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() => {
                try {
                  setSql(formatSql(sql));
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not format SQL");
                }
              }}
            >
              Format
            </Button>
          </div>
          <Textarea
            id="sv-sql"
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            rows={6}
            className="font-mono text-xs"
            placeholder="SELECT id, email FROM public.users WHERE active = true"
          />
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Creating..." : "Create view"}
        </Button>
      </DialogFooter>
    </>
  );
}
