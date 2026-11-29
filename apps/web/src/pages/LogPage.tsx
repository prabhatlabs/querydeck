import LogViewer from "../components/common/LogViewer";
import { Page, PageHeader } from "@querydeck/ui";

export default function LogPage() {
  return (
    <Page>
      <PageHeader title="Query Log" description="Every action routed through QueryDeck, attributed to human or agent." />
      <div className="mt-4">
        <LogViewer />
      </div>
    </Page>
  );
}
