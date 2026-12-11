import { Link } from "react-router-dom";

export function QueryDeckLogo() {
  return (
    <Link to="/" className="flex items-center gap-1 border border-primary font-semibold">
      <span className="flex aspect-square h-6 items-center justify-center bg-primary text-primary-foreground">
        <span className="px-1 font-bold">Query</span>
      </span>
      <span className="hidden pr-1 font-bold sm:inline">Deck</span>
    </Link>
  );
}
