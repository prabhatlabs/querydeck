import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import JsonEditor from "../common/JsonEditor";

/** Name, description, definition, and parameters fields for the create view form. */
export function ViewFormFields({
  idPrefix,
  name,
  onNameChange,
  description,
  onDescriptionChange,
  definitionText,
  onDefinitionTextChange,
  paramsText,
  onParamsTextChange,
}: {
  idPrefix: string;
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  definitionText: string;
  onDefinitionTextChange: (value: string) => void;
  paramsText: string;
  onParamsTextChange: (value: string) => void;
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input
          id={`${idPrefix}-name`}
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder="Support: user by id"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-description`}>Description</Label>
        <Input
          id={`${idPrefix}-description`}
          value={description}
          onChange={(event) => onDescriptionChange(event.target.value)}
          placeholder="Optional note for people reviewing this template"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-definition`}>Definition</Label>
        <JsonEditor id={`${idPrefix}-definition`} value={definitionText} onChange={onDefinitionTextChange} rows={12} />
        <p className="text-xs text-muted-foreground">
          Postgres uses sql-table. MongoDB uses mongo-find or mongo-aggregate. Reference a parameter as
          &quot;:name&quot;.
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-params`}>Parameters</Label>
        <JsonEditor id={`${idPrefix}-params`} value={paramsText} onChange={onParamsTextChange} rows={6} />
        <p className="text-xs text-muted-foreground">
          JSON array of name, type (string, number, boolean), and required.
        </p>
      </div>
    </>
  );
}

export function ViewFormIssues({ issues }: { issues: string[] | null }) {
  if (!issues || issues.length === 0) return null;
  return (
    <ul className="space-y-0.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
      {issues.map((issue) => (
        <li key={issue}>{issue}</li>
      ))}
    </ul>
  );
}
