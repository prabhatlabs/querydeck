// Limit selector for table/collection fetches — one shared look for both engines.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export function LimitSelect({
  value,
  showLabel = true,
  onValueChange,
}: {
  value: number;
  showLabel?: boolean;
  onValueChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {showLabel && <span className="text-muted-foreground">Limit</span>}
      <Select value={String(value)} onValueChange={(v) => onValueChange(Number(v))}>
        <SelectTrigger size="sm" className="w-20">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {[100, 250, 500].map((n) => (
            <SelectItem key={n} value={String(n)}>
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
