import type { AsyncStatus } from "@querydeck/types";

/** Per-operation list state, so concurrent fetches never clobber one shared status. */
export type ListOp<T> = { status: AsyncStatus; error: string | null; items: T[] };
export type ItemOp<T> = { status: AsyncStatus; error: string | null; item: T | null };
export type ResultOp<T> = { status: AsyncStatus; error: string | null; result: T | null };
