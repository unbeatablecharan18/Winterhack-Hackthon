import { useState, type FormEvent } from "react";
import { api } from "../api";

interface Props {
  onCreated: (value: { groupId: string; groupName: string; inviteToken: string }) => void;
}

function defaultExchangeDate() {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function CreateGroupForm({ onCreated }: Props) {
  const [groupName, setGroupName] = useState("Winter Hack Secret Santa");
  const [displayName, setDisplayName] = useState("");
  const [budgetAmount, setBudgetAmount] = useState(1000);
  const [exchangeDate, setExchangeDate] = useState(defaultExchangeDate);
  const [maxParticipants, setMaxParticipants] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await api.createGroup({ groupName, displayName, budgetAmount, currency: "INR", exchangeDate, maxParticipants });
      onCreated(result);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create group."); }
    finally { setBusy(false); }
  }

  return <form className="panel form-grid" onSubmit={submit}>
    <div><p className="eyebrow">START A NEW EXCHANGE</p><h2>Create a group</h2></div>
    <label>Group name<input required minLength={3} maxLength={80} value={groupName} onChange={e => setGroupName(e.target.value)} /></label>
    <label>Your display name<input required minLength={2} maxLength={60} value={displayName} onChange={e => setDisplayName(e.target.value)} /></label>
    <div className="two-columns">
    <label>Gift budget (INR)<input type="number" min={100} max={100000} step={1} value={budgetAmount} onChange={e => setBudgetAmount(Number(e.target.value))} /></label>
      <label>Maximum members<input type="number" min={3} max={40} value={maxParticipants} onChange={e => setMaxParticipants(Number(e.target.value))} /></label>
    </div>
    <label>Gift exchange date<input type="date" required value={exchangeDate} onChange={e => setExchangeDate(e.target.value)} /></label>
    {error && <p className="error">{error}</p>}
    <button className="button primary" disabled={busy}>{busy ? "Creating..." : "Create Secret Santa group"}</button>
  </form>;
}
