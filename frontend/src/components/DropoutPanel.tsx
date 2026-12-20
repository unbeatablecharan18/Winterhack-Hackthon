import { useState } from "react";
import { api, type GroupSummary, type Participant } from "../api";

export function DropoutPanel({ group, participants, onRecovered }: {
  group: GroupSummary; participants: Participant[]; onRecovered: () => void;
}) {
  const [participantId, setParticipantId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  if (group.role !== "ORGANIZER" || group.status !== "DRAWN") return null;
  const candidates = participants.filter(p => p.status === "ACTIVE" && p.role !== "ORGANIZER");
  const selected = candidates.find(p => p.userId === participantId);
  async function recover() {
    if (!selected || group.memberCount <= 3 || busy) return;
    if (!window.confirm(`Remove ${selected.displayName} and recover the draw? The system changes as few assignments as possible. This cannot be undone; tell participants to check their current recipient before buying gifts.`)) return;
    setBusy(true); setMessage(""); setSuccess(false);
    try {
      const result = await api.recoverDropout(group.groupId, selected.userId, group.drawVersion);
      setSuccess(true); setParticipantId("");
      setMessage(`Recovered: ${result.changedCount} of ${result.participantCount} remaining assignments changed (version ${result.drawVersion}). Ask everyone to check their reveal.`);
      onRecovered();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Recovery failed."); }
    finally { setBusy(false); }
  }
  return <section className="panel form-grid">
    <div><p className="eyebrow">ORGANIZER CONTROL</p><h3>Smart dropout recovery</h3>
      <p className="muted">Remove a participant and keep the maximum possible number of existing assignments, respecting every remaining restriction. No full assignment map is shown.</p></div>
    {group.memberCount <= 3 ? <p className="muted">At least three active participants must remain. Recovery is unavailable.</p> : <>
      <label>Participant leaving<select value={participantId} disabled={busy} onChange={e => setParticipantId(e.target.value)}><option value="">Choose a participant</option>{candidates.map(p => <option key={p.userId} value={p.userId}>{p.displayName}</option>)}</select></label>
      <button className="button secondary" disabled={busy || !selected} onClick={() => void recover()}>{busy ? "Recovering..." : "Remove and recover draw"}</button>
    </>}
    {message && <p role="status" className={success ? "success" : "error"}>{message}</p>}
  </section>;
}
