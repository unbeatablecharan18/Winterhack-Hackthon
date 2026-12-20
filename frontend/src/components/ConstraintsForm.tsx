import { useEffect, useState, type FormEvent } from "react";
import type { Participant } from "../api";
import { api } from "../api";

interface Props { groupId: string; participants: Participant[]; }

export function ConstraintsForm({ groupId, participants }: Props) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [pairs, setPairs] = useState<[string, string][]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true; setLoaded(false);
    api.getConstraints(groupId).then(result => { if (active) { setPairs(result.blockedPairs); setLoaded(true); } }).catch(err => { if (active) setMessage(err instanceof Error ? err.message : "Could not load restrictions."); });
    return () => { active = false; };
  }, [groupId]);

  function addPair() {
    if (!first || !second || first === second || !participants.some(p=>p.userId===first) || !participants.some(p=>p.userId===second)) { setMessage("Choose two different participants."); return; }
    const exists = pairs.some(([a, b]) => (a === first && b === second) || (a === second && b === first));
    if (exists) { setMessage("That pair is already added."); return; }
    setPairs([...pairs, [first, second]]); setMessage("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); if (!loaded || busy) return; setBusy(true); setMessage("");
    try { const result = await api.setConstraints(groupId, pairs); setMessage(result.message); }
    catch (err) { setMessage(err instanceof Error ? err.message : "Could not save restrictions."); }
    finally { setBusy(false); }
  }

  return <form className="panel form-grid" onSubmit={submit}>
    <div><p className="eyebrow">ORGANIZER CONTROL</p><h3>Pair restrictions</h3><p className="muted">A blocked pair cannot gift to each other in either direction.</p></div>
    <div className="two-columns">
      <label>Participant A<select disabled={!loaded || busy || participants.length<2} value={first} onChange={e => setFirst(e.target.value)}><option value="">Choose...</option>{participants.map(p => <option key={p.userId} value={p.userId}>{p.displayName}</option>)}</select></label>
      <label>Participant B<select disabled={!loaded || busy || participants.length<2} value={second} onChange={e => setSecond(e.target.value)}><option value="">Choose...</option>{participants.map(p => <option key={p.userId} value={p.userId}>{p.displayName}</option>)}</select></label>
    </div>
    <button type="button" className="button ghost" disabled={!loaded || busy || participants.length<2} onClick={addPair}>Add blocked pair</button>
    {pairs.length > 0 && <ul className="pair-list">{pairs.map(([a,b],i) => <li key={`${a}-${b}`}>{participants.find(p=>p.userId===a)?.displayName} ↔ {participants.find(p=>p.userId===b)?.displayName}<button type="button" disabled={!loaded || busy} onClick={() => setPairs(pairs.filter((_,j)=>j!==i))}>Remove</button></li>)}</ul>}
    <p className="muted">Saving replaces the group's current restriction set. Configure all blocked pairs before saving.</p>
    {message && <p className="muted">{message}</p>}
    <button className="button secondary" disabled={!loaded || busy}>{busy ? "Saving..." : "Save all restrictions"}</button>
  </form>;
}
