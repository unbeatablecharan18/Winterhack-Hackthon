import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";

interface Props { groupId: string; status: string; onSaved?: () => void; }
function splitLines(value: string) { return value.split("\n").map(x => x.trim()).filter(Boolean); }

export function WishlistForm({ groupId, status, onSaved }: Props) {
  const [wishlist, setWishlist] = useState("");
  const [interests, setInterests] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    setReady(false); setMessage(""); setWishlist(""); setInterests("");
    api.ownWishlist(groupId).then(value => {
      if (!active) return;
      setWishlist(value.wishlistItems.join("\n")); setInterests(value.interests.join("\n")); setReady(true);
    }).catch(err => { if (active) setMessage(err instanceof Error ? err.message : "Could not load wishlist."); });
    return () => { active = false; };
  }, [groupId]);

  const locked = status !== "OPEN" || !ready || busy;

  async function submit(event: FormEvent) {
    event.preventDefault(); if (locked) return; setBusy(true); setMessage("");
    try {
      const result = await api.updateWishlist(groupId, { wishlistItems: splitLines(wishlist), interests: splitLines(interests) });
      setMessage(result.message); onSaved?.();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Could not save wishlist."); }
    finally { setBusy(false); }
  }

  return <form className="panel form-grid" onSubmit={submit}>
    <div><p className="eyebrow">GIFT PREFERENCES</p><h3>Your private wishlist</h3><p className="muted">Only you and your current assigned giver can read your preferences after the draw. {status !== "OPEN" ? "Editing is locked." : ""}</p></div>
    <label>Gift ideas <span className="muted">(one per line, up to 20)</span><textarea disabled={locked} rows={4} value={wishlist} onChange={e => setWishlist(e.target.value)} placeholder="Books\nHeadphones\nCoffee mug" /></label>
    <label>Interests <span className="muted">(one per line)</span><textarea disabled={locked} rows={3} value={interests} onChange={e => setInterests(e.target.value)} placeholder="Music\nReading\nSports" /></label>
    {message && <p className={message.includes("updated") ? "success" : "muted"}>{message}</p>}
    <button className="button secondary" disabled={locked}>{busy ? "Saving..." : status !== "OPEN" ? "Wishlist locked" : "Save wishlist"}</button>
  </form>;
}
