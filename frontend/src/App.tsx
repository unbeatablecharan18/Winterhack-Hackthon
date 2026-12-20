import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Authenticator } from "@aws-amplify/ui-react";
import { getCurrentUser, signOut } from "aws-amplify/auth";
import { Copy, Gift, LogOut, RefreshCw, Snowflake, Share2, ShieldCheck } from "lucide-react";
import { api, type GroupSummary, type Participant } from "./api";
import { CreateGroupForm } from "./components/CreateGroupForm";
import { JoinGroupForm } from "./components/JoinGroupForm";
import { WishlistForm } from "./components/WishlistForm";
import { ConstraintsForm } from "./components/ConstraintsForm";
import { AdminDrawPanel } from "./components/AdminDrawPanel";
import { RevealCard } from "./components/RevealCard";
import { DropoutPanel } from "./components/DropoutPanel";
import { ExchangeProgress } from "./components/ExchangeProgress";
import { GiftSuggestions } from "./components/GiftSuggestions";

function Dashboard({ user }: { user: { username: string } }) {
  const initialParams = useMemo(() => new URLSearchParams(window.location.hash.replace(/^#/, "")), []);
  const [inviteGroupId, setInviteGroupId] = useState(initialParams.get("groupId") ?? "");
  const [inviteToken, setInviteToken] = useState(initialParams.get("invite") ?? "");
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [roster, setRoster] = useState<{ key: string; participants: Participant[] }>({ key: "", participants: [] });
  const [refreshTick, setRefreshTick] = useState(0);
  const [wishlistTick, setWishlistTick] = useState(0);
  const listRequest = useRef(0);
  const foregroundRefresh = useRef(false);
  const [currentUserId, setCurrentUserId] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteState, setInviteState] = useState("");
  const [renewing, setRenewing] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refreshGroups = useCallback(async (preferredId?: string, quiet = false) => {
    if (quiet && foregroundRefresh.current) return;
    if (!quiet) foregroundRefresh.current = true;
    const requestId = ++listRequest.current;
    if (!quiet) { setLoading(true); setError(""); }
    try {
      const [groupResult, currentUser] = await Promise.all([api.listGroups(), getCurrentUser()]);
      if (requestId !== listRequest.current) return;
      setGroups(groupResult.groups);
      setCurrentUserId(currentUser.userId);
      setSelectedGroupId(previous => {
        const next = preferredId || previous;
        return groupResult.groups.some(g => g.groupId === next) ? next : groupResult.groups[0]?.groupId || "";
      });
      if (!quiet) setRefreshTick(t => t + 1);
    } catch (err) {
      if (requestId === listRequest.current) {
        setError(err instanceof Error ? err.message : "Could not load your groups.");
        // Fail closed: don't keep private content visible when membership could not be verified.
        setGroups([]);
      }
    } finally {
      if (requestId === listRequest.current) { setLoading(false); foregroundRefresh.current = false; }
    }
  }, []);
  useEffect(() => { void refreshGroups(); }, [refreshGroups]);
  useEffect(() => {
    const check = () => { if (document.visibilityState === "visible") void refreshGroups(undefined, true); };
    const timer = window.setInterval(check, 15000);
    window.addEventListener("focus", check);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", check); };
  }, [refreshGroups]);

  const currentGroup = groups.find(group => group.groupId === selectedGroupId);
  const rosterKey = currentGroup ? `${currentGroup.groupId}:${currentGroup.drawVersion}:${currentGroup.memberCount}:${refreshTick}` : "";
  const participants = roster.key === rosterKey ? roster.participants : [];
  useEffect(() => {
    let active = true;
    if (!selectedGroupId || !rosterKey) return;
    api.participants(selectedGroupId).then(result => {
      if (active) setRoster({ key: rosterKey, participants: result.participants });
    }).catch(err => {
      if (active) { setRoster({ key: "", participants: [] }); setError(err instanceof Error ? err.message : "Could not load participants."); }
    });
    return () => { active = false; };
  }, [selectedGroupId, rosterKey]);

  async function handleCreated(value: { groupId: string; groupName: string; inviteToken: string }) {
    const url = `${window.location.origin}/#groupId=${encodeURIComponent(value.groupId)}&invite=${encodeURIComponent(value.inviteToken)}`;
    setInviteUrl(url); setInviteState("");
    await refreshGroups(value.groupId);
  }

  async function handleJoined(joinedGroupId: string) {
    setInviteGroupId(""); setInviteToken("");
    window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
    await refreshGroups(joinedGroupId);
  }

  async function copyInvite() {
    try { await navigator.clipboard.writeText(inviteUrl); setInviteState("Copied!"); }
    catch { setInviteState("Copy the displayed link manually."); }
  }

  async function renewInvitation(groupId: string) {
    if (!window.confirm("Replace the invitation? Previously shared links will stop working.")) return;
    setRenewing(true); setError("");
    try { await handleCreated(await api.renewInvite(groupId)); }
    catch(err) { setError(err instanceof Error ? err.message : "Could not replace invitation."); }
    finally { setRenewing(false); }
  }

  async function shareInvite() {
    try {
      if (navigator.share) await navigator.share({title:"Secret Santa, Sorted", text:"Join our gift exchange", url:inviteUrl});
      else await copyInvite();
    } catch { setInviteState("Share cancelled. You can still copy the link."); }
  }

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Gift size={20}/></div><div><strong>Secret Santa, Sorted</strong><span>Make gifting simple. Keep the surprise.</span></div></div>
      <div className="user-actions"><span className="user-chip">{user.username}</span><button className="icon-button" title="Sign out" onClick={() => void signOut()}><LogOut size={17}/></button></div>
    </header>

    <main className="page-wrap">
      <section className="hero">
        <div><p className="eyebrow">YOUR HOLIDAY GIFT EXCHANGE</p><h1>Let the giving<br/><em>be a surprise.</em></h1><p>Organize a fair Secret Santa draw, collect wishlists and reveal every match privately.</p></div>
        <div className="hero-art"><Snowflake size={80}/><Gift size={70}/><span>🎁</span></div>
      </section>

      {error && <div className="notice error">{error}</div>}
      {inviteUrl && <div className="notice invite-notice"><div><strong>Group invitation created!</strong><p>Share this link with your participants. Anyone with this link can request to join while the group is open.</p><code>{inviteUrl}</code></div><div className="invite-actions"><button className="button ghost" onClick={() => void copyInvite()}><Copy size={15}/> Copy invite</button><button className="button ghost" onClick={() => void shareInvite()}><Share2 size={15}/> Share</button><button className="button ghost" onClick={()=>{setInviteUrl("");setInviteState("");}}>Dismiss</button><span role="status">{inviteState}</span></div></div>}

      <div className="top-grid">
        <CreateGroupForm onCreated={handleCreated}/>
        <JoinGroupForm key={`${inviteGroupId}:${inviteToken}`} initialGroupId={inviteGroupId} initialToken={inviteToken} onJoined={handleJoined}/>
      </div>

      <section className="group-area">
        <div className="section-heading"><div><p className="eyebrow">YOUR WORKSPACE</p><h2>My Secret Santa groups</h2></div><button className="button ghost" onClick={() => void refreshGroups()} disabled={loading}><RefreshCw size={15}/> Refresh</button></div>
        {loading ? <p className="muted">Loading groups...</p> : groups.length === 0 ? <div className="empty-state"><Gift size={30}/><h3>No groups yet</h3><p>Create a new exchange or join using an invitation.</p></div> : <div className="group-select-row">
          <label>Choose a group<select value={selectedGroupId} onChange={e => setSelectedGroupId(e.target.value)}>{groups.map(group => <option key={group.groupId} value={group.groupId}>{group.groupName} · {group.status}</option>)}</select></label>
          {currentGroup && <div className="group-summary"><strong>{currentGroup.memberCount} members</strong><span>{currentGroup.currency} {currentGroup.budgetAmount.toLocaleString()} budget</span><span>Exchange: {currentGroup.exchangeDate}</span><span className={`status ${currentGroup.status.toLowerCase()}`}>{currentGroup.status}</span></div>}
        </div>}

        {currentGroup && <div className="workspace-grid">
          <div className="workspace-main">
            <ExchangeProgress key={currentGroup.groupId} group={currentGroup} refreshTick={refreshTick+wishlistTick}/>
            {currentGroup.role === "ORGANIZER" && currentGroup.status === "OPEN" && <div className="panel invite-tools"><div><h3>Invite your group</h3><p className="muted">Lost the link? Replace it to revoke earlier invitations.</p></div><button className="button secondary" disabled={renewing} onClick={()=>void renewInvitation(currentGroup.groupId)}>{renewing?"Replacing…":"Replace invitation"}</button></div>}
            <div className="panel participants-panel"><div className="section-heading compact"><div><p className="eyebrow">THE GIFTING CIRCLE</p><h3>Participants</h3><p className="muted">Wishlists stay private until a recipient is revealed.</p></div><span className="count-pill">{participants.length}</span></div>
              <div className="participant-list">{participants.map(participant => <article className="participant-card" key={participant.userId}><div className="avatar">{participant.displayName.slice(0,1).toUpperCase()}</div><div className="participant-content"><strong>{participant.displayName}{participant.userId === currentUserId ? " (you)" : ""}</strong><span>{participant.role}</span></div></article>)}</div>
            </div>
            <WishlistForm key={`wishlist:${currentGroup.groupId}`} groupId={currentGroup.groupId} status={currentGroup.status} onSaved={()=>setWishlistTick(t=>t+1)}/>
            {currentGroup.role === "ORGANIZER" && currentGroup.status === "OPEN" && <ConstraintsForm key={`constraints:${currentGroup.groupId}`} groupId={currentGroup.groupId} participants={participants}/>}
          </div>
          <aside className="workspace-side">
            <AdminDrawPanel key={`draw:${currentGroup.groupId}`} group={currentGroup} onDrawn={() => void refreshGroups(currentGroup.groupId)}/>
            <DropoutPanel key={`dropout:${currentGroup.groupId}`} group={currentGroup} participants={participants} onRecovered={() => void refreshGroups(currentGroup.groupId)}/>
            <RevealCard key={`reveal:${currentGroup.groupId}:${currentGroup.drawVersion}:${refreshTick}`} groupId={currentGroup.groupId} status={currentGroup.status} drawVersion={currentGroup.drawVersion} onRefresh={() => void refreshGroups(currentGroup.groupId)}/>
            <GiftSuggestions key={`ai:${currentGroup.groupId}:${currentGroup.drawVersion}:${refreshTick}`} groupId={currentGroup.groupId} status={currentGroup.status} drawVersion={currentGroup.drawVersion} onRefresh={() => void refreshGroups(currentGroup.groupId)}/>
          </aside>
        </div>}
      </section>
      <footer><ShieldCheck size={14}/> Private by design · Hosted on AWS · Optional Bedrock gift assistant</footer>
    </main>
  </div>;
}

export default function App() {
  return <Authenticator loginMechanisms={["email"]} signUpAttributes={["email"]}>
    {({ user }) => user ? <Dashboard user={{ username: user.username }} /> : <></>}
  </Authenticator>;
}
