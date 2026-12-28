import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { buildReminderSchedule } from "../js/reminder-schedule.js";
import { validEndpoint, normalizeSlots, handleRequest, sendDue, push } from "../reminder-worker/worker.mjs";
import { runInNewContext } from "node:vm";

const now = new Date("2027-01-14T06:00:00Z"); // 09:00 Istanbul
const due = "2027-01-15";
const plan = {id:"plan",title:"Gizli alışveriş",type:"expense",recurrence:"installment",totalCount:3,
  startDate:due,dayOfMonth:15,startIndex:1,defaultAmount:1234.56};
const one = {...plan,id:"one",recurrence:"once",totalCount:1};
const stamp=(date,h)=>Date.parse(date+"T"+h+":00:00+03:00");
const expected=[stamp("2027-01-14","10"),stamp("2027-01-14","22"),stamp(due,"10"),stamp(due,"22")];

test("vadeden önce ve ödeme günü 10/22 Türkiye saati; grup tek bildirim",()=>{
  const schedule=buildReminderSchedule({series:[one,{...one,id:"another"},{...one,id:"gelir",type:"income"}],now});
  assert.deepEqual(schedule,expected);
  assert.equal(expected[0], Date.parse("2027-01-14T07:00:00Z"));
  assert.equal(expected[1], Date.parse("2027-01-14T19:00:00Z"));
  assert(!JSON.stringify(schedule).includes("1234.56"));
  assert(!JSON.stringify(schedule).includes("Gizli"));
});

test("geçmiş saati planlamaz, ödenmiş ve silinmiş taksiti çıkarır, değişen vadeye uyar",()=>{
  assert.deepEqual(buildReminderSchedule({series:[one],now:new Date(expected[0]+1)}),expected.slice(1));
  const entry={id:"entry",seriesId:"one",index:1,type:"expense",dueDate:due,amount:1,paid:true};
  assert.deepEqual(buildReminderSchedule({series:[one],entries:[entry],now}),[]);
  assert.deepEqual(buildReminderSchedule({series:[one],entries:[{...entry,paid:false,deleted:true}],now}),[]);
  const moved={...entry,paid:false,dueDate:"2027-01-16"};
  assert.deepEqual(buildReminderSchedule({series:[one],entries:[moved],now}),
    [stamp(due,"10"),stamp(due,"22"),stamp("2027-01-16","10"),stamp("2027-01-16","22")]);
});
test("v6 başlangıç numarası, durdurulmuş seri, ay sonu ve yıl geçişi",()=>{
  assert.deepEqual(buildReminderSchedule({series:[{...plan,startIndex:2,endAfterIndex:1}],now}),[]);
  const list=buildReminderSchedule({series:[{...plan,startIndex:2}],now});
  assert.equal(list.length,8);assert(!list.some(at=>expected.includes(at)));
  const leap=buildReminderSchedule({series:[{...one,startDate:"2028-03-01",dayOfMonth:1}],now:new Date("2028-02-29T06:00:00Z")});
  assert.deepEqual(leap,[stamp("2028-02-29","10"),stamp("2028-02-29","22"),stamp("2028-03-01","10"),stamp("2028-03-01","22")]);
});

function dbMock() {
  const sql=new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../reminder-worker/schema.sql",import.meta.url),"utf8"));
  function wrap(statement,args=[]){
    return {bind(...a){return wrap(statement,a)},async run(){return sql.prepare(statement).run(...args)},
      async first(){return sql.prepare(statement).get(...args)||null},
      async all(){return {results:sql.prepare(statement).all(...args)}}};
  }
  return {sql,prepare:wrap,async batch(statements){
    sql.exec("BEGIN");try{const out=[];for(const s of statements)out.push(await s.run());sql.exec("COMMIT");return out;}
    catch(e){sql.exec("ROLLBACK");throw e;}
  }};
}
const origin="https://oneraltintop.github.io", token="a".repeat(43), deviceId="12345678-1234-1234-1234-123456789abc";
const endpoint="https://fcm.googleapis.com/fcm/send/example";
const env=()=>({APP_ORIGIN:origin,PAIRING_TOKEN:token,VAPID_PUBLIC_KEY:"public",DB:dbMock()});
function req(path,method="GET",data,auth=token,org=origin) {
  return new Request("https://example.workers.dev"+path,{method,headers:{Origin:org,Authorization:"Bearer "+auth,"Content-Type":"application/json"},
    body:data===undefined?undefined:JSON.stringify(data)});
}
test("sunucu yalnız doğru köken ve eşleştirme koduyla cihaz kabul eder",async()=>{
  const e=env();
  assert.equal((await handleRequest(req("/api/config","GET",undefined,token,"https://other.com"),e)).status,403);
  assert.equal((await handleRequest(req("/api/config","GET",undefined,"b".repeat(43)),e)).status,401);
  assert.equal((await handleRequest(req("/api/config"),e)).status,200);
  assert.equal((await handleRequest(req("/api/device","PUT",{deviceId,endpoint:"https://127.0.0.1/",slots:[]}),e)).status,400);
  assert(validEndpoint(endpoint));assert(!validEndpoint("https://fcm.googleapis.com.evil.example/fcm"));
  assert.throws(()=>normalizeSlots([Date.now()],Date.now()));
  assert.equal((await handleRequest(req("/api/device","PUT",{deviceId,endpoint,slots:[]}),e)).status,200);
  assert.equal(e.DB.sql.prepare("SELECT count(*) AS n FROM devices").get().n,1);
  assert.equal((await handleRequest(req("/api/device","DELETE",{deviceId}),e)).status,200);
  assert.equal(e.DB.sql.prepare("SELECT count(*) AS n FROM devices").get().n,0);
});

test("cron sadece zamanı gelen slotu gönderir, eş zamanlı çalışmada tekrar etmez, iptal güncellenir",async()=>{
  const e=env(), at=expected[0], insert=e.DB.sql.prepare("INSERT INTO devices (id,endpoint,slots) VALUES(?,?,?)");
  insert.run(deviceId,endpoint,JSON.stringify(expected));
  const sent=[],deliver=async ep=>{sent.push(ep);return new Response(null,{status:201})};
  await sendDue(e,at-1,deliver);assert.equal(sent.length,0);
  await Promise.all([sendDue(e,at,deliver),sendDue(e,at,deliver)]);assert.equal(sent.length,1);
  await sendDue(e,at+300000,deliver);assert.equal(sent.length,1);
  e.DB.sql.prepare("UPDATE devices SET slots=? WHERE id=?").run("[]",deviceId);
  await sendDue(e,expected[1],deliver);assert.equal(sent.length,1);
});
test("geçici push hatası yeniden denenir ve süresi bitmiş abonelik temizlenir",async()=>{
  const e=env(), at=expected[0];
  e.DB.sql.prepare("INSERT INTO devices (id,endpoint,slots) VALUES(?,?,?)").run(deviceId,endpoint,JSON.stringify(expected));
  let calls=0;
  const deliver=async()=>new Response(null,{status:++calls===1?503:410});
  await sendDue(e,at,deliver);assert.equal(calls,1);
  await sendDue(e,at+300000,deliver);assert.equal(calls,2);
  assert.equal(e.DB.sql.prepare("SELECT count(*) AS n FROM devices").get().n,0);
});
test("kapalı uygulama için service worker görünür bildirimi ve açma eylemini işler",async()=>{
  const handlers={},log=[],scope=origin+"/onerfinans/";
  const self={registration:{scope,showNotification:async(...args)=>log.push(args)},addEventListener:(type,fn)=>handlers[type]=fn,
    clients:{matchAll:async()=>[],openWindow:async(url)=>log.push(url)}};
  runInNewContext(readFileSync(new URL("../sw.js",import.meta.url),"utf8"),{self,URL});
  const dispatch=async(type,args={})=>{let work;handlers[type]({...args,waitUntil:p=>work=p});await work;};
  await dispatch("push");
  assert.match(log[0][0],/Ödeme hatırlatması/);assert.equal(log[0][1].tag,"onerfinans-payment-reminder");
  await dispatch("notificationclick",{notification:{close:()=>log.push("close")}});
  assert.deepEqual(log.slice(1),["close",scope]);
});

test("VAPID imzası doğru origin ve anahtarla doğrulanır; ödeme içeriği yok",async()=>{
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const privateJwk=await crypto.subtle.exportKey("jwk",pair.privateKey);
  const publicJwk=await crypto.subtle.exportKey("jwk",pair.publicKey);
  const publicKey=Buffer.concat([Buffer.from([4]),Buffer.from(publicJwk.x,"base64url"),Buffer.from(publicJwk.y,"base64url")]).toString("base64url");
  let captured;
  await push(endpoint,{VAPID_PRIVATE_JWK:JSON.stringify(privateJwk),VAPID_PUBLIC_KEY:publicKey,VAPID_SUBJECT:origin+"/onerfinans/"},
    async (url,options)=>{captured={url,options};return new Response(null,{status:201})});
  assert.equal(captured.url,endpoint);
  assert.equal(captured.options.body,undefined);
  const jwt=captured.options.headers.Authorization.match(/^vapid t=([^,]+), k=/)[1];
  const [head,payload,signature]=jwt.split(".");
  assert.equal(JSON.parse(Buffer.from(payload,"base64url")).aud,"https://fcm.googleapis.com");
  assert.equal(await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pair.publicKey,
    Buffer.from(signature,"base64url"),new TextEncoder().encode(head+"."+payload)),true);
});
