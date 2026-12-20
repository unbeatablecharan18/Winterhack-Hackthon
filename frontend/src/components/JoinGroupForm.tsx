import { useState, type FormEvent } from "react";
import { api } from "../api";

interface Props { initialGroupId?: string; initialToken?: string; onJoined: (groupId: string) => void; }

function splitLines(value: string): string[] {
  return value.split("\n").map(item => item.trim()).filter(Boolean);
}

export function JoinGroupForm({ initialGroupId = "", initialToken = "", onJoined }: Props) {
  const [groupId, setGroupId] = useState(initialGroupId);
  const [inviteToken, setInviteToken] = useState(initialToken);
  const [displayName, setDisplayName] = useState("");
  const [wishlist, setWishlist] = useState("");
  const [interests, setInterests] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await api.joinGroup(groupId.trim(), {
        inviteToken: inviteToken.trim(), displayName: displayName.trim(),
        wishlistItems: splitLines(wishlist), interests: splitLines(interests),
      });
      setInviteToken(""); setGroupId(""); setDisplayName(""); setWishlist(""); setInterests(""); onJoined(groupId.trim());
    } catch (err) { setError(err instanceof Error ? err.message : "Could not join group."); }
    finally { setBusy(false); }
  }

  return <form className="panel form-grid" onSubmit={submit}>
    <div><p className="eyebrow">YOU HAVE AN INVITATION?</p><h2>Join a group</h2></div>
    <label>Group ID<input required value={groupId} onChange={e => setGroupId(e.target.value)} /></label>
    <label>Invitation token<input required value={inviteToken} onChange={e => setInviteToken(e.target.value)} /></label>
    <label>Your display name<input required minLength={2} maxLength={60} value={displayName} onChange={e => setDisplayName(e.target.value)} /></label>
    <label>Wishlist items <span className="muted">(one per line)</span><textarea rows={3} value={wishlist} onChange={e => setWishlist(e.target.value)} placeholder="A novel\nDesk organizer\nSketchbook" /></label>
    <label>Interests <span className="muted">(one per line)</span><textarea rows={2} value={interests} onChange={e => setInterests(e.target.value)} placeholder="Reading\nDrawing\nTechnology" /></label>
    {error && <p className="error">{error}</p>}
    <button className="button secondary" disabled={busy}>{busy ? "Joining..." : "Join group"}</button>
  </form>;
}
