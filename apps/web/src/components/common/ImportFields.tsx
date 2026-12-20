// Shared form fields for the SQL and MongoDB bulk import dialogs.
import type { ChangeEvent } from "react";
import { toast } from "sonner";
import type { ConflictMode } from "@querydeck/types";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Textarea } from "@querydeck/ui/components/ui/textarea";
import { IMPORT_CONFLICT_OPTIONS, conflictOption, type ImportFormatOption } from "../../lib/importForm";

async function loadImportFile(event: ChangeEvent<HTMLInputElement>, onText: (text: string) => void) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    onText(await file.text());
  } catch {
    toast.error("Could not read the selected file");
  }
}

interface ImportDataFieldProps {
  id: string;
  value: string;
  onChange: (text: string) => void;
  accept: string;
  placeholder: string;
  hint: string;
}

/** File picker + raw textarea shared by both import dialogs. */
export function ImportDataField({ id, value, onChange, accept, placeholder, hint }: ImportDataFieldProps) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={`${id}-file`}>Choose a file</Label>
        <input
          id={`${id}-file`}
          type="file"
          accept={accept}
          className="max-w-full cursor-pointer text-xs text-muted-foreground file:mr-2 file:cursor-pointer file:border file:border-input file:bg-transparent file:px-2 file:py-1 file:text-xs file:font-medium file:text-foreground"
          onChange={(event) => void loadImportFile(event, onChange)}
        />
      </div>
      <Textarea
        id={id}
        aria-label="Import data"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={8}
        className="max-h-56 overflow-auto font-mono text-xs"
        placeholder={placeholder}
        spellCheck={false}
      />
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{hint}</span>
        <span className="shrink-0 tabular-nums">{value.length.toLocaleString()} chars</span>
      </div>
    </div>
  );
}

interface ImportFormatFieldProps<T extends string> {
  id: string;
  value: T;
  options: readonly ImportFormatOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function ImportFormatField<T extends string>({
  id,
  value,
  options,
  onChange,
  disabled,
}: ImportFormatFieldProps<T>) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Format</Label>
      <Select
        value={value}
        onValueChange={(next) => {
          const option = options.find((item) => item.value === next);
          if (option) onChange(option.value);
        }}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface ImportConflictFieldProps {
  id: string;
  value: ConflictMode;
  onChange: (value: ConflictMode) => void;
  disabled?: boolean;
}

export function ImportConflictField({ id, value, onChange, disabled }: ImportConflictFieldProps) {
  const current = conflictOption(value);
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>On conflict</Label>
      <Select
        value={value}
        onValueChange={(next) => {
          const option = IMPORT_CONFLICT_OPTIONS.find((item) => item.value === next);
          if (option) onChange(option.value);
        }}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {IMPORT_CONFLICT_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{current.description}</p>
    </div>
  );
}

interface ImportCheckboxFieldProps {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function ImportCheckboxField({ id, label, checked, onCheckedChange, disabled }: ImportCheckboxFieldProps) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        disabled={disabled}
      />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}
