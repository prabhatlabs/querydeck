import type { ConnectionDraft } from "../../lib/workspaceForm";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Textarea } from "@querydeck/ui/components/ui/textarea";

interface Props {
  draft: ConnectionDraft;
  onChange: (next: ConnectionDraft) => void;
}

export function ConnectionFieldsForm({ draft, onChange }: Props) {
  const srv = draft.engine === "mongodb" && draft.srv;

  return (
    <div className="space-y-3">
      <div className={srv ? "space-y-2" : "grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]"}>
        <div className="space-y-1">
          <Label htmlFor="ws-host">Host</Label>
          <Input
            id="ws-host"
            value={draft.host}
            onChange={(e) => onChange({ ...draft, host: e.target.value })}
            placeholder="db.example.com"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        {!srv && (
          <div className="space-y-1">
            <Label htmlFor="ws-port">Port</Label>
            <Input
              id="ws-port"
              value={draft.port}
              onChange={(e) => onChange({ ...draft, port: e.target.value })}
              placeholder={draft.engine === "postgres" ? "5432" : "27017"}
              inputMode="numeric"
              autoComplete="off"
            />
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="ws-username">Username</Label>
          <Input
            id="ws-username"
            value={draft.username}
            onChange={(e) => onChange({ ...draft, username: e.target.value })}
            placeholder="user"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ws-password">Password</Label>
          <Input
            id="ws-password"
            type="password"
            value={draft.password}
            onChange={(e) => onChange({ ...draft, password: e.target.value })}
            placeholder="password"
            autoComplete="new-password"
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor="ws-database">Database</Label>
        <Input
          id="ws-database"
          value={draft.database}
          onChange={(e) => onChange({ ...draft, database: e.target.value })}
          placeholder={draft.engine === "postgres" ? "postgres" : "optional for MongoDB"}
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      {draft.engine === "mongodb" && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="ws-mongo-srv"
            checked={draft.srv}
            onCheckedChange={(checked) => onChange({ ...draft, srv: checked === true })}
          />
          <Label htmlFor="ws-mongo-srv">Use mongodb+srv (DNS seed list, no port)</Label>
        </div>
      )}

      <div className="space-y-1">
        <Label htmlFor="ws-params">
          Extra query parameters <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="ws-params"
          value={draft.paramsText}
          onChange={(e) => onChange({ ...draft, paramsText: e.target.value })}
          rows={2}
          className="font-mono text-xs"
          placeholder="One key=value per line, e.g. authSource=admin"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
    </div>
  );
}
