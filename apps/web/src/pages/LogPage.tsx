import { Page, PageHeader } from "@querydeck/ui";
import LogViewer from "../components/common/LogViewer";

export default function LogPage() {
  return (
    <Page>
      <PageHeader
        title="Query Log"
        description="Every action routed through QueryDeck, attributed to human or agent."
      />
      <LogViewer />
    </Page>
  );
}
