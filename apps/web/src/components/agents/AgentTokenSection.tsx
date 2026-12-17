// The agent's API token, revealable to the signed-in human even after the create
// screen closes. The token is fetched lazily on reveal/copy; rotation invalidates
// the previous token immediately.
import { useEffect, useState } from "react";
import { Eye, EyeOff, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import type { AgentPublic } from "@querydeck/types";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/valueUtils";
import { useConfirmDelete } from "../../hooks/use-confirm-delete";

const MASK = "querydeck_••••••••••••••••••••";

export function AgentTokenSection({ agent }: { agent: AgentPublic }) {
  const confirm = useConfirmDelete();
  const [token, setToken] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setToken(null);
    setRevealed(false);
    setError(null);
  }, [agent.id]);

  async function fetchToken(): Promise<string | null> {
    if (token) return token;
    setLoading(true);
    setError(null);
    try {
      const res = await api.agentToken(agent.id);
      setToken(res.token);
      return res.token;
    } catch (err) {
      setError(errorMessage(err, "Failed to load token"));
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function toggleReveal() {
    if (revealed) {
      setRevealed(false);
      return;
    }
    if (await fetchToken()) setRevealed(true);
  }

  async function copy() {
    const value = await fetchToken();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Agent token copied");
    } catch {
      toast.error("Clipboard unavailable — reveal the token and copy it manually");
    }
  }

  async function doRotate() {
    setRotating(true);
    try {
      const res = await api.rotateAgentToken(agent.id);
      setToken(res.token);
      setRevealed(true);
      setError(null);
      toast.success("Agent token rotated — the previous token no longer works");
    } finally {
      setRotating(false);
    }
  }

  function rotate() {
    confirm({
      title: `Rotate token for "${agent.name}"?`,
      description: "A new token is issued immediately and the current token stops working.",
      confirmLabel: "Rotate token",
      onConfirm: doRotate,
    });
  }

  return (
    <section className="space-y-3">
      <div className="space-y-0.5">
        <h4 className="text-sm font-medium">Agent token</h4>
        <p className="text-xs text-muted-foreground">
          MCP clients authenticate with this token. Stored encrypted for the local user; rotate it if it may have
          leaked.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all border bg-muted px-2 py-1 font-mono text-xs">
          {revealed && token ? token : MASK}
        </code>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void toggleReveal()}>
          {revealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          {revealed ? "Hide" : "Reveal"}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void copy()}>
          Copy
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={rotating} onClick={rotate}>
          <RotateCw className="size-3.5" />
          {rotating ? "Rotating..." : "Rotate"}
        </Button>
      </div>
      {error && <StateMessage variant="error" boxed={false} title={error} className="text-xs" />}
    </section>
  );
}
