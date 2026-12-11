import { useState } from "react";
import { PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import ViewsPanel from "../components/views/ViewsPanel";

export default function ViewsPage() {
  const [creating, setCreating] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Saved views"
        description="Parameterized, pre-approved query templates. Agents can run only the views explicitly shared with them."
        actions={<Button onClick={() => setCreating(true)}>+ New view</Button>}
      />
      <div className="min-h-0 flex-1">
        <ViewsPanel creating={creating} onCreatingChange={setCreating} />
      </div>
    </div>
  );
}
