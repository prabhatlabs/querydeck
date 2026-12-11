import { PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import ApprovalsPanel from "../components/approvals/ApprovalsPanel";
import { useApprovalsStore } from "../store/approvals";

export default function ApprovalsPage() {
  const fetchApprovals = useApprovalsStore((s) => s.fetch);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Approvals"
        description="Pending agent requests and time-boxed elevated grants. Approvals are audited; grants expire automatically."
        actions={
          <Button variant="outline" onClick={() => void fetchApprovals()}>
            Refresh
          </Button>
        }
      />
      <div className="min-h-0 flex-1">
        <ApprovalsPanel />
      </div>
    </div>
  );
}
