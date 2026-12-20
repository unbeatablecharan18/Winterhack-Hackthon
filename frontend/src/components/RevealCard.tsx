import { useEffect, useState } from "react";
import { Gift, Sparkles } from "lucide-react";
import { api, type RevealResult } from "../api";

interface Props { groupId: string; status: string; drawVersion: number; onRefresh: () => void; }

export function RevealCard({ groupId, status, drawVersion, onRefresh }: Props) {
  const [result, setResult] = useState<RevealResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setResult(null);
    setError("");
  }, [groupId]);

  async function reveal() {
    setBusy(true); setError("");
    try {
      const data = await api.reveal(groupId);
      if (data.drawVersion !== drawVersion) { onRefresh(); return; }
      setResult(data);
    }
    catch (err) { setError(err instanceof Error ? err.message : "Could not load your assignment."); }
    finally { setBusy(false); }
  }

  return <section className="panel reveal-panel">
    <p className="eyebrow">YOUR PRIVATE REVEAL</p>
    <h3>Who are you gifting?</h3>
    {status === "DRAWN" && <p className="muted">Draw version {drawVersion}. {drawVersion > 1 ? "The exchange was recovered. Check your current recipient before buying." : "Check your assignment before buying."}</p>}
    {status !== "DRAWN" ? <p className="muted">Your recipient appears here after the organizer completes the draw.</p> : !result ? <button className="button primary" onClick={reveal} disabled={busy}>{busy ? "Opening..." : "Reveal my recipient"}</button> : <div className="recipient-card"><div className="gift-icon"><Gift size={28}/></div><p className="muted">YOU ARE BUYING A GIFT FOR</p><h2>{result.recipient.displayName}</h2><div className="reveal-meta">Budget: {result.group.currency} {result.group.budgetAmount.toLocaleString()} · Date: {result.group.exchangeDate}</div><div className="wish-block"><strong>Wishlist</strong><p>{result.recipient.wishlistItems.length ? result.recipient.wishlistItems.join(" · ") : "No wishlist items added."}</p><strong>Interests</strong><p>{result.recipient.interests.length ? result.recipient.interests.join(" · ") : "No interests added."}</p></div><Sparkles size={18}/><small>Keep this assignment secret!</small><button className="button ghost hide-reveal" onClick={()=>setResult(null)}>Hide recipient</button></div>}
    {error && <p className="error">{error}</p>}
  </section>;
}
