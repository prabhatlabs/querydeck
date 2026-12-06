import type { ReactNode } from "react";
import type { AsyncStatus } from "@querydeck/types";
import { StateMessage } from "./StateMessage";
import { Skeleton } from "./ui/skeleton";

interface StructureStatusProps {
  status: AsyncStatus;
  error: string | null;
  hasData: boolean;
  children: ReactNode;
}

/** Loading/error/empty shell shared by the SQL table and Mongo collection structure tabs. */
export function StructureStatus({ status, error, hasData, children }: StructureStatusProps) {
  if (status === "loading") {
    return (
      <div className="mt-4 space-y-2">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (status === "error") return <StateMessage variant="error" boxed={false} title={error} className="mt-4" />;
  if (!hasData) return <StateMessage variant="info" title="No structure information available." className="mt-4" />;
  return <>{children}</>;
}

export default StructureStatus;
