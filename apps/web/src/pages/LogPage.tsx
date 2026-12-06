import { Page, PageHeader } from "@querydeck/ui";
import LogViewer from "../components/common/LogViewer";

export default function LogPage() {
  return (
    <Page>
      <PageHeader
        title="Query Log"
        description="Audit trail for every action routed through QueryDeck, attributed to a human or named agent. Blocked attempts are logged too."
      />
      <LogViewer />
    </Page>
  );
}
