import { RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import { LimitSelect } from "./LimitSelect";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "./ui/pagination";

interface DataPaginationProps {
  page: number;
  pageCount: number;
  pageSize: number;
  onLimitChange: (limit: number) => void;
  onPageChange: (page: number) => void;
  onRefresh: () => void;
}

/** Limit + prev/next + refresh controls shared by the SQL and Mongo data viewers. */
export function DataPagination({
  page,
  pageCount,
  pageSize,
  onLimitChange,
  onPageChange,
  onRefresh,
}: DataPaginationProps) {
  return (
    <div className="ml-auto flex items-center gap-2 text-sm">
      <LimitSelect value={pageSize} onValueChange={onLimitChange} />
      <Pagination className="mx-0 w-auto justify-end">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              size="sm"
              href="#"
              text="Prev"
              aria-disabled={page <= 1}
              className={page <= 1 ? "pointer-events-none opacity-50" : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (page > 1) onPageChange(page - 1);
              }}
            />
          </PaginationItem>
          <PaginationItem>
            <PaginationLink href="#" size="sm" isActive onClick={(e) => e.preventDefault()}>
              Page {page} / {pageCount}
            </PaginationLink>
          </PaginationItem>
          <PaginationItem>
            <PaginationNext
              size="sm"
              href="#"
              text="Next"
              aria-disabled={page >= pageCount}
              className={page >= pageCount ? "pointer-events-none opacity-50" : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (page < pageCount) onPageChange(page + 1);
              }}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
      <Button variant="outline" size="icon-sm" className="px-2" aria-label="Refresh" onClick={onRefresh}>
        <RefreshCw className="size-4" />
      </Button>
    </div>
  );
}

export default DataPagination;
