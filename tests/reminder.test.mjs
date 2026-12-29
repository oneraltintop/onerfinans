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

test("istemci ve Worker 15 dakikalık cron penceresini iki sınır dahil korur", () => {
  const at = expected[0];
  for (const delay of [0, 1, 900_000]) {
    assert.deepEqual(buildReminderSchedule({series:[one], now:new Date(at+delay)}), expected);
    assert.deepEqual(normalizeSlots([...expected, at], at+delay), expected);
  }
  assert.deepEqual(buildReminderSchedule({series:[one], now:new Date(at+900_001)}), expected.slice(1));
  assert.throws(() => normalizeSlots(expected, at+960_001), /invalid slots/);
});

test("ödenmiş ve silinmiş taksiti çıkarır, değişen vadeye uyar",()=>{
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
      async all(){
        const results = sql.prepare(statement).all(...args);
        if (statement.trimStart().startsWith("SELECT")) await db.afterSelect?.(results);
        return {results};
      }};
  }
  const db = {sql,prepare:wrap,async batch(statements){
    sql.exec("BEGIN");try{const out=[];for(const s of statements)out.push(await s.all());sql.exec("COMMIT");return out;}
    catch(e){sql.exec("ROLLBACK");throw e;}
  }};
  return db;
}
const origin="https://oneraltintop.github.io", token="a".repeat(43), deviceId="12345678-1234-1234-1234-123456789abc";
const endpoint="https://fcm.googleapis.com/fcm/send/example";
const env=()=>({APP_ORIGIN:origin,PAIRING_TOKEN:token,VAPID_PUBLIC_KEY:"public",DB:dbMock()});
function req(path,method="GET",data,auth=token,org=origin) {
  return new Request("https://example.workers.dev"+path,{method,headers:{Origin:org,Authorization:"Bearer "+auth,"Content-Type":"application/json"},
    body:data===undefined?undefined:JSON.stringify(data)});
}
function scheduleFixture(t) {
  const e = env();
  t.after(() => e.DB.sql.close());
  let serverTime = expected[0];
  t.mock.method(Date, "now", () => serverTime);
  const sent = [];
  const deliver = async ep => {
    sent.push(ep);
    return new Response(null, {status:201});
  };
  async function sync(at, {series = [one], entries = [], received = at} = {}) {
    const slots = buildReminderSchedule({series, entries, now:new Date(at)});
    serverTime = received;
    const res = await handleRequest(req("/api/device", "PUT", {deviceId, endpoint, slots}), e);
    assert.equal(res.status, 200);
    const row = e.DB.sql.prepare("SELECT * FROM devices WHERE id=?").get(deviceId);
    assert.equal(row.endpoint, endpoint);
    assert.equal((await res.json()).count, JSON.parse(row.slots).length);
    return row;
  }
  return {e, sync, sent, cron:(at, send = deliver) => sendDue(e, at, send)};
}

test("10.00.01 eşitlemesi 10.00.05 cron bildirimini düşürmez, tekrar eşitleme çift göndermez", async t => {
  const {sync, sent, cron} = scheduleFixture(t);
  const at = expected[0];
  await sync(at - 60_000);
  await sync(at + 1_000);
  await Promise.all([cron(at + 5_000), cron(at + 5_000)]);
  assert.deepEqual(sent, [endpoint]);
  assert.equal((await sync(at + 6_000)).last_sent, at);
  await cron(at + 300_000);
  assert.deepEqual(sent, [endpoint]);
  await cron(expected[1]);
  assert.deepEqual(sent, [endpoint, endpoint]);
});

test("cron listeyi okuduktan sonra, gönderimi üstlenmeden önce eşitlenen ödeme iptal edilir", async t => {
  const {e, sync, sent, cron} = scheduleFixture(t);
  const at = expected[0];
  await sync(at - 60_000);
  let selected = 0;
  e.DB.afterSelect = async rows => {
    selected = rows.length;
    await sync(at + 2_000, {entries:[
      {id:"paid", seriesId:one.id, index:1, type:"expense", dueDate:due, paid:true},
    ]});
  };
  await cron(at + 1_000);
  assert.equal(selected, 1);
  assert.deepEqual(sent, []);
});

test("gönderim sürerken eşitleme ve ikinci cron aynı bildirimi sahiplenemez", async t => {
  const {sync, sent, cron} = scheduleFixture(t);
  const at = expected[0];
  await sync(at - 60_000);
  await cron(at, async ep => {
    sent.push(ep);
    const row = await sync(at + 1_000);
    assert.equal(row.last_sent, at);
    await cron(at + 5_000);
    return new Response(null, {status:201});
  });
  assert.deepEqual(sent, [endpoint]);
  assert.equal((await sync(at + 6_000)).last_sent, at);
});

test("22.00 öncesinde çıkan PUT gecikse de 503 sonrası eşitleme son denemeyi korur", async t => {
  const {sync, sent, cron} = scheduleFixture(t);
  const at = expected[3];
  await sync(at - 60_000);
  await sync(at - 100, {received:at + 100});
  let attempts = 0;
  await cron(at + 5_000, async () => {
    attempts++;
    return new Response(null, {status:503});
  });
  assert.equal(attempts, 1);
  await sync(at + 600_000);
  await cron(at + 900_000);
  assert.deepEqual(sent, [endpoint]);
});

test("cron öncesi ödenen, silinen veya taşınan taksit iptal edilir, diğer taksitler kalır", async t => {
  const at = expected[2];
  const entry = {id:"e", seriesId:plan.id, index:1, type:"expense", dueDate:due, amount:1};
  for (const change of [{paid:true}, {deleted:true}, {dueDate:"2027-01-17"}]) {
    const {sync, sent, cron} = scheduleFixture(t);
    await sync(at - 60_000, {series:[plan]});
    const row = await sync(at + 1_000, {series:[plan], entries:[{...entry, ...change}]});
    const slots = JSON.parse(row.slots);
    assert(!slots.includes(at));
    assert(slots.includes(stamp("2027-02-15","10")));
    await cron(at + 5_000);
    assert.deepEqual(sent, []);
  }
});

test("aynı saatteki son açık gider ödenene kadar tek hatırlatma kalır", async t => {
  const {sync, sent, cron} = scheduleFixture(t);
  const at = expected[0], series = [one, {...one, id:"other"}];
  await sync(at - 60_000, {series});
  const paid = series.map(s => ({id:"e"+s.id, seriesId:s.id, index:1, type:"expense", dueDate:due, paid:true}));
  await sync(at + 1_000, {series, entries:paid.slice(0,1)});
  await cron(at + 5_000);
  assert.deepEqual(sent, [endpoint]);
  const row = await sync(expected[1] + 1_000, {series, entries:paid});
  assert.deepEqual(JSON.parse(row.slots), []);
  await cron(expected[1] + 5_000);
  assert.deepEqual(sent, [endpoint]);
});

test("ilk kayıt veya yeni gider geçmişe dönük bildirim oluşturmaz", async t => {
  const {sync, sent, cron} = scheduleFixture(t);
  const at = expected[0];
  await sync(at + 1_000);
  await sync(at + 2_000, {series:[{...one, id:"new"}]});
  await cron(at + 5_000);
  assert.deepEqual(sent, []);
  await cron(expected[1]);
  assert.deepEqual(sent, [endpoint]);
});

test("15 dakika sınırını yolda geçen PUT eski saati düşürür, yeni planı kabul eder", async t => {
  const {sync, sent, cron} = scheduleFixture(t);
  const at = expected[0];
  await sync(at - 60_000);
  const row = await sync(at + 900_000, {received:at + 900_001});
  assert.deepEqual(JSON.parse(row.slots), expected.slice(1));
  await cron(at + 900_001);
  assert.deepEqual(sent, []);
});

test("sunucu yalnız doğru köken ve eşleştirme koduyla cihaz kabul eder",async()=>{
  const e=env();
  assert.equal((await handleRequest(req("/api/config","GET",undefined,token,"https://other.com"),e)).status,403);
  assert.equal((await handleRequest(req("/api/config","GET",undefined,"b".repeat(43)),e)).status,401);
  assert.equal((await handleRequest(req("/api/config"),e)).status,200);
  assert.equal((await handleRequest(req("/api/device","PUT",{deviceId,endpoint:"https://127.0.0.1/",slots:[]}),e)).status,400);
  assert(validEndpoint(endpoint));assert(!validEndpoint("https://fcm.googleapis.com.evil.example/fcm"));
  assert.throws(()=>normalizeSlots([expected[0]+1],expected[0]));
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
