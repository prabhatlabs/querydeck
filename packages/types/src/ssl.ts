export type SslMode = "disable" | "prefer" | "require";

export const isSslMode = (v: string): v is SslMode => v === "disable" || v === "prefer" || v === "require";
