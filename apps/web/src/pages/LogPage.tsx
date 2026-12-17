import { Page, PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Trash2 } from "lucide-react";
import LogViewer from "../components/common/LogViewer";
import { useDialogStore } from "../store/dialog";

export default function LogPage() {
  const open = useDialogStore((s) => s.open);

  return (
    <Page>
      <PageHeader
        title="Query Log"
        description="Audit trail for every action routed through QueryDeck, attributed to a human or named agent. Blocked attempts are logged too."
        actions={
          <Button variant="destructive" size="sm" onClick={() => open("deleteLogs")}>
            <Trash2 /> Delete all logs
          </Button>
        }
      />
      <LogViewer />
    </Page>
  );
}
