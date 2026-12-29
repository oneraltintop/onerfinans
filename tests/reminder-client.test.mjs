import test from "node:test";
import assert from "node:assert/strict";
import { enableReminders, disableReminders, syncReminders, reminderStatus, testReminder } from "../js/reminder-client.js";

test("cihaz izni, yalnız zaman listesi, ödeme sonrası yenileme, çevrimdışı silme ve yeniden bağlantı", async () => {
  const old = new Map();
  const stub=(k,v)=>{old.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true})};
  const storage=new Map(), calls=[];
  let sub=null, offline=false, permission="default";
  const key=Uint8Array.from({length:65},(_,i)=>i===0?4:1);
  stub("localStorage",{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)});
  stub("Notification",{get permission(){return permission},async requestPermission(){permission="granted";return permission}});
  stub("window",{Notification:globalThis.Notification,PushManager:function(){}});
  const endpoint="https://fcm.googleapis.com/fcm/send/example";
  stub("navigator",{serviceWorker:{async getRegistration(){return {active:{},pushManager:{
    getSubscription:async()=>sub,
    async subscribe({applicationServerKey}){sub={endpoint,options:{applicationServerKey},async unsubscribe(){sub=null;return true}};return sub}
  }}}}});
  stub("fetch",async(url,options)=>{
    if(offline)throw new Error("offline");
    calls.push({url,auth:options.headers.Authorization,method:options.method,body:options.body&&JSON.parse(options.body)});
    return Response.json(url.endsWith("/config")?{publicKey:Buffer.from(key).toString("base64url")}:{ok:true});
  });
  try {
    // Tomorrow in Turkey; fixture always remains in the schedule.
    const date=new Date(Date.now()+86400000), parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date).map(p=>[p.type,p.value]));
    const dueDate=parts.year+"-"+parts.month+"-"+parts.day;
    const plan={id:"plan",title:"özel başlık",defaultAmount:98765.43,type:"expense",recurrence:"once",startDate:dueDate,dayOfMonth:Number(parts.day)};
    const data={series:[plan],entries:[]};
    await syncReminders(data);assert.equal(calls.length,0);
    await enableReminders({server:"https://example.workers.dev",token:"a".repeat(43),data});
    assert.equal(reminderStatus().enabled,true);
    let msg=calls.find(c=>c.method==="PUT").body;
    assert.deepEqual(Object.keys(msg).sort(),["deviceId","endpoint","slots"]);
    assert(msg.slots.length>=2);assert(!JSON.stringify(msg).includes(plan.title));assert(!JSON.stringify(msg).includes("98765.43"));
    // Modül yeniden yüklendiğinde eski eşleştirme ile doğrudan PUT yapılır.
    const oldSub = sub, count = calls.length;
    const reloaded = await import("../js/reminder-client.js?reload");
    await reloaded.syncReminders({...data, now:new Date("2027-01-14T10:00:01+03:00"),
      series:[{...plan, startDate:"2027-01-15", dayOfMonth:15}]});
    assert.equal(calls.length, count + 1);
    const sync = calls.at(-1);
    assert.equal(sync.method, "PUT");
    assert.equal(sync.url, "https://example.workers.dev/api/device");
    assert.equal(sync.auth, "Bearer " + "a".repeat(43));
    assert.equal(sync.body.deviceId, msg.deviceId);
    assert.equal(sync.body.endpoint, endpoint);
    assert.equal(sync.body.slots[0], Date.parse("2027-01-14T10:00:00+03:00"));
    assert.equal(sub, oldSub);
    await syncReminders({series:[plan],entries:[{id:"e",seriesId:"plan",index:1,type:"expense",dueDate,amount:1,paid:true}]});
    assert.deepEqual(calls.at(-1).body.slots,[]);
    await testReminder();assert(calls.at(-1).url.endsWith("/api/test"));
    offline=true;
    await assert.rejects(()=>syncReminders(data,true));
    assert.match(reminderStatus().text,/Eşitleme bekliyor/);
    offline=false;await syncReminders(data,true);assert.match(reminderStatus().text,/Son eşitleme/);
    offline=true;await assert.rejects(()=>disableReminders());
    assert.equal(sub,null);assert.equal(reminderStatus().pending,true);
    offline=false;await syncReminders({},true);
    assert.equal(reminderStatus().enabled,false);assert.equal(storage.size,0);assert.equal(calls.at(-1).method,"DELETE");
  }finally{for(const [k,d] of old)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}
});
