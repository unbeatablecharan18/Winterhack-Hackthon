import {useEffect,useState} from "react";
import {CalendarDays, CheckCircle2, Users} from "lucide-react";
import {api,type GroupSummary} from "../api";

export function ExchangeProgress({group,refreshTick}:{group:GroupSummary;refreshTick:number}){
  const [ready,setReady]=useState<number|null>(null);
  const [note,setNote]=useState("");
  useEffect(()=>{
    let active=true;setReady(null);setNote("");
    if(group.role==="ORGANIZER") api.progress(group.groupId).then(r=>{if(active)setReady(r.wishlistCount);}).catch(()=>{if(active)setNote("Refresh to check wishlist readiness.");});
    return()=>{active=false;};
  },[group.groupId,group.role,group.memberCount,group.drawVersion,refreshTick]);
  const today=new Date();
  const todayUtc=Date.UTC(today.getFullYear(),today.getMonth(),today.getDate());
  const days=Math.round((Date.parse(group.exchangeDate+"T00:00:00Z")-todayUtc)/86400000);
  function downloadCalendar(){
    const day=group.exchangeDate.replaceAll("-","");
    const next=new Date(Date.parse(group.exchangeDate+"T00:00:00Z")+86400000).toISOString().slice(0,10).replaceAll("-","");
    const stamp=new Date().toISOString().replace(/[-:]|\.\d{3}/g,"");
    // Generic calendar event contains no assignment, token or private preferences.
    const file=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Secret Santa Sorted//EN","BEGIN:VEVENT",`UID:${group.groupId}@secret-santa-sorted`,`DTSTAMP:${stamp}`,`DTSTART;VALUE=DATE:${day}`,`DTEND;VALUE=DATE:${next}`,"SUMMARY:Secret Santa gift exchange","END:VEVENT","END:VCALENDAR",""].join("\r\n");
    const url=URL.createObjectURL(new Blob([file],{type:"text/calendar;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="secret-santa.ics";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section className="panel exchange-progress">
    <div className="section-heading compact"><h3>Exchange overview</h3><span className={"status "+group.status.toLowerCase()}>{group.status==="DRAWN"?"Draw complete":"Collecting participants"}</span></div>
    <div className="metric-grid">
      <div><Users size={19}/><strong>{group.memberCount}{group.maxParticipants ? `/${group.maxParticipants}` : ""}</strong><span>Participants</span></div>
      <div><CalendarDays size={19}/><strong>{days>0?`${days} days`:days===0?"Today":"Passed"}</strong><span>Until exchange</span></div>
      <div><CheckCircle2 size={19}/><strong>{group.drawVersion||"Pending"}</strong><span>Draw version</span></div>
    </div>
    {ready!==null && <div className="readiness"><div><strong>Wishlist readiness</strong><span>{ready} of {group.memberCount} completed</span></div><progress value={ready} max={Math.max(group.memberCount,1)}/><p className="muted">Only aggregate readiness is shown. Individual wishes remain private.</p></div>}
    {note && <p className="muted">{note}</p>}
    <button className="button ghost" onClick={downloadCalendar}><CalendarDays size={15}/> Add exchange to calendar</button>
  </section>;
}
