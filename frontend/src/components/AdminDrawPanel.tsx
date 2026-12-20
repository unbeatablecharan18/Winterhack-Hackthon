import { useState } from "react";
import { api, type GroupSummary } from "../api";

interface Props { group: GroupSummary; onDrawn: () => void; }

export function AdminDrawPanel({ group, onDrawn }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (group.role !== "ORGANIZER") return null;

  async function draw() {
    const confirmed = window.confirm("Generate and lock the Secret Santa assignments? The initial draw is final. Dropouts can later be recovered with minimum changes.");
    if (!confirmed) return;
    setBusy(true); setMessage("");
    try {
      const result = await api.assign(group.groupId);
      setMessage(`${result.message} ${result.participantCount} participants assigned.`);
      onDrawn();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Draw failed."); }
    finally { setBusy(false); }
  }

  return <section className="panel form-grid">
    <div><p className="eyebrow">ADMIN DASHBOARD</p><h3>Generate the draw</h3><p className="muted">The backend checks every restriction and publishes the draw atomically. The API does not return the complete assignment map.</p></div>
    <button className="button primary" onClick={draw} disabled={busy || group.status !== "OPEN" || group.memberCount < 3}>{busy ? "Generating..." : group.status === "OPEN" ? "Generate Secret Santa draw" : "Draw completed"}</button>
    {group.status === "OPEN" && group.memberCount < 3 && <p className="muted">Invite at least {3-group.memberCount} more participant(s) to start the draw.</p>}
    {message && <p className={message.includes("completed") ? "success" : "muted"}>{message}</p>}
  </section>;
}
