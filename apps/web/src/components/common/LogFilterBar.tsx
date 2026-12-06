import type { AgentPublic, LogQuery, PolicyDecision, RecordStatus, WorkspacePublic } from "@querydeck/types";
import { LimitSelect } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Switch } from "@querydeck/ui/components/ui/switch";
import { Label } from "@querydeck/ui/components/ui/label";
import { RefreshCw } from "lucide-react";

type Option<T extends string> = { value: T; label: string };

const STATUS_OPTIONS: Option<RecordStatus>[] = [
  { value: "success", label: "Success" },
  { value: "failure", label: "Failure" },
  { value: "blocked", label: "Blocked" },
];

const POLICY_OPTIONS: Option<PolicyDecision>[] = [
  { value: "allowed", label: "Allowed" },
  { value: "blocked", label: "Blocked" },
  { value: "n/a", label: "N/A" },
];

/** Generic select for a server-side log filter. "All" clears the field. */
function FilterSelect<T extends string>({
  value,
  options,
  allLabel,
  width = "w-32",
  onChange,
}: {
  value?: T;
  options: Option<T>[];
  allLabel: string;
  width?: string;
  onChange: (value?: T) => void;
}) {
  return (
    <Select value={value ?? "all"} onValueChange={(v) => onChange(options.find((o) => o.value === v)?.value)}>
      <SelectTrigger size="sm" className={width}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface LogFilterBarProps {
  filters: LogQuery;
  workspaces: WorkspacePublic[];
  agents: AgentPublic[];
  refreshing: boolean;
  autoRefresh: boolean;
  onFilterChange: (patch: LogQuery) => void;
  onRefresh: () => void;
  onAutoRefreshChange: (enabled: boolean) => void;
}

export default function LogFilterBar({
  filters,
  workspaces,
  agents,
  refreshing,
  autoRefresh,
  onFilterChange,
  onRefresh,
  onAutoRefreshChange,
}: LogFilterBarProps) {
  const actorOptions: Option<string>[] = [
    { value: "local", label: "human:local" },
    ...agents.map((a) => ({ value: a.id, label: `agent:${a.name}` })),
  ];
  const workspaceOptions: Option<string>[] = workspaces.map((w) => ({ value: w.id, label: w.name }));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterSelect
        value={filters.status}
        options={STATUS_OPTIONS}
        allLabel="All statuses"
        onChange={(status) => onFilterChange({ status })}
      />
      <FilterSelect
        value={filters.policy}
        options={POLICY_OPTIONS}
        allLabel="All policies"
        onChange={(policy) => onFilterChange({ policy })}
      />
      <FilterSelect
        value={filters.actor}
        options={actorOptions}
        allLabel="All actors"
        width="w-40"
        onChange={(actor) => onFilterChange({ actor })}
      />
      <FilterSelect
        value={filters.workspace}
        options={workspaceOptions}
        allLabel="All workspaces"
        width="w-40"
        onChange={(workspace) => onFilterChange({ workspace })}
      />
      <LimitSelect
        showLabel={false}
        value={filters.limit ?? 100}
        onValueChange={(limit) => onFilterChange({ limit })}
      />
      <div className="ml-auto flex items-center gap-3">
        <Label>
          <span>Auto-refresh every 10 seconds</span>
          <Switch
            id="log-auto-refresh"
            size="sm"
            checked={autoRefresh}
            onCheckedChange={onAutoRefreshChange}
            aria-label="Auto-refresh every 10 seconds"
            title="Auto-refresh every 10 seconds"
          />
        </Label>
        <Button variant="outline" size="icon-sm" aria-label="Refresh log" disabled={refreshing} onClick={onRefresh}>
          <RefreshCw className={refreshing ? "size-4 animate-spin" : "size-4"} />
        </Button>
      </div>
    </div>
  );
}
