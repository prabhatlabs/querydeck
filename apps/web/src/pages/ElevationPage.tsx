import { PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import ElevationPanel from "../components/elevation/ElevationPanel";
import { useElevationStore } from "../store/elevation";

export default function ElevationPage() {
  const fetchGrants = useElevationStore((s) => s.fetch);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Elevated access"
        description="Agents may exceed their base policy when the policy's elevated envelope covers it. Grants are time-boxed, audited as break-glass, and can be revoked here."
        actions={
          <Button variant="outline" onClick={() => void fetchGrants()}>
            Refresh
          </Button>
        }
      />
      <div className="min-h-0 flex-1">
        <ElevationPanel />
      </div>
    </div>
  );
}
