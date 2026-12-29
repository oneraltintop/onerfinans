const MINUTE = 60_000;
const RETRY_WINDOW = 15 * MINUTE;
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const encoder = new TextEncoder();
const encode = value => b64(encoder.encode(JSON.stringify(value)));

export function validEndpoint(value) {
  try {
    const u = new URL(value);
    return value.length <= 2048 && u.protocol === "https:" && !u.username && !u.password &&
      !u.port && !u.hash && ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(u.hostname) &&
      u.pathname.length > 1;
  } catch { return false; }
}
export function normalizeSlots(slots, now) {
  // İstek yoldayken pencere kapanırsa diğer saatleri ve iptalleri reddetme.
  // Bir dakikalık ağ payı gönderim penceresini uzatmaz.
  const earliest = now - RETRY_WINDOW;
  if (!Array.isArray(slots) || slots.length > 740 || slots.some(at =>
    !Number.isSafeInteger(at) || at % MINUTE !== 0 ||
    ![7,19].includes(new Date(at).getUTCHours()) || new Date(at).getUTCMinutes() !== 0 ||
    at > now + 368*24*60*MINUTE || at < earliest - MINUTE)) throw new Error("invalid slots");
  return [...new Set(slots.filter(at => at >= earliest))].sort((a,b)=>a-b);
}
function validId(x) {
  return typeof x === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
}
async function authorized(request, env) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1];
  if (!token || !env.PAIRING_TOKEN || env.PAIRING_TOKEN.length < 32) return false;
  const [a,b] = await Promise.all([token,env.PAIRING_TOKEN].map(s => crypto.subtle.digest("SHA-256",encoder.encode(s))));
  let diff=0;const x=new Uint8Array(a),y=new Uint8Array(b);
  for(let i=0;i<x.length;i++)diff|=x[i]^y[i];
  return diff===0;
}
export async function push(endpoint, env, send = fetch) {
  if (!validEndpoint(endpoint)) throw new Error("invalid endpoint");
  const key = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK), {name:"ECDSA",namedCurve:"P-256"}, false, ["sign"]);
  const jwt = encode({typ:"JWT",alg:"ES256"}) + "." + encode({
    aud:new URL(endpoint).origin, exp:Math.floor(Date.now()/1000)+3600, sub:env.VAPID_SUBJECT,
  });
  const sig = b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"}, key, encoder.encode(jwt)));
  // Boş Web Push: yalnız cihaz adresi ve VAPID imzası; ödeme içeriği gönderilmez.
  return send(endpoint, {method:"POST",headers:{
    TTL:"3600", Urgency:"high", Authorization:`vapid t=${jwt}.${sig}, k=${env.VAPID_PUBLIC_KEY}`,
  },redirect:"error"});
}

export async function sendDue(env, now = Date.now(), deliver = push) {
  const db=env.DB;
  const {results} = await db.prepare(`
    SELECT d.id,d.endpoint,CAST(j.value AS INTEGER) AS at
    FROM devices d, json_each(d.slots) j
    WHERE CAST(j.value AS INTEGER) > d.last_sent AND CAST(j.value AS INTEGER) BETWEEN ? AND ?
    ORDER BY at LIMIT 100
  `).bind(now-RETRY_WINDOW,now).all();
  for(const row of results) {
    // Aynı zaman aralığında örtüşen cron çalışmaları bir cihazı iki kez sahiplenemez.
    const claim=await db.prepare(`
      UPDATE devices SET last_sent=? WHERE id=? AND endpoint=? AND last_sent<? AND
      EXISTS(SELECT 1 FROM json_each(slots) WHERE value=?)
      RETURNING last_sent
    `).bind(row.at,row.id,row.endpoint,row.at,row.at).first();
    if(!claim)continue;
    try {
      const res=await deliver(row.endpoint,env);
      if(res.status===404||res.status===410) {
        await db.prepare("DELETE FROM devices WHERE id=? AND endpoint=?").bind(row.id,row.endpoint).run();
      } else if(!res.ok) throw new Error("push failed");
    } catch {
      // Başarısız gönderimi yalnız o slot hâlâ işleniyorsa yeniden dene. Bildirim etiketi cihazda tekilleştirir.
      await db.prepare("UPDATE devices SET last_sent=? WHERE id=? AND last_sent=?").bind(row.at-1,row.id,row.at).run();
    }
  }
}

function json(env, value, status=200) {
  return Response.json(value,{status,headers:{
    "Access-Control-Allow-Origin":env.APP_ORIGIN,
    "Access-Control-Allow-Methods":"GET,PUT,DELETE,POST,OPTIONS",
    "Access-Control-Allow-Headers":"Authorization,Content-Type",
    "Cache-Control":"no-store","Vary":"Origin",
  }});
}
export async function handleRequest(request, env, deliver = push) {
  try {
    if(request.headers.get("Origin")!==env.APP_ORIGIN)return json(env,{error:"origin"},403);
    if(request.method==="OPTIONS")return json(env,{});
    if(!await authorized(request,env))return json(env,{error:"auth"},401);
    const path=new URL(request.url).pathname;
    if(path==="/api/config"&&request.method==="GET")return json(env,{publicKey:env.VAPID_PUBLIC_KEY});
    if(!["/api/device","/api/test"].includes(path))return json(env,{error:"not found"},404);
    const raw=await request.text();
    if(raw.length>24000)return json(env,{error:"size"},413);
    let body;
    try { body=JSON.parse(raw); } catch { return json(env,{error:"json"},400); }
    if(!validId(body?.deviceId))return json(env,{error:"device"},400);
    if(path==="/api/device"&&request.method==="DELETE") {
      await env.DB.prepare("DELETE FROM devices WHERE id=?").bind(body.deviceId).run();
      return json(env,{ok:true});
    }
    if(path==="/api/device"&&request.method==="PUT") {
      if(typeof body.endpoint!=="string"||!validEndpoint(body.endpoint))return json(env,{error:"endpoint"},400);
      const now = Date.now();
      let slots;
      try{slots=normalizeSlots(body.slots,now)}catch{return json(env,{error:"slots"},400)}
      // 10.00 ve 22.00 arasında 12 saat var. Pencerede en fazla bir geçmiş saat bulunur.
      const recent = slots.length && slots[0] <= now ? slots[0] : null;
      const future = recent === null ? slots : slots.slice(1);
      const withRecent = recent === null ? null : JSON.stringify(slots);
      // Geçmiş saat hem yeni hem eski planda varsa koru. Ödeme ve silme iptalleri
      // geçerli kalır, yeni cihaz geçmişe dönük bildirim almaz. last_sent değişmez.
      const [, saved] = await env.DB.batch([
        env.DB.prepare("DELETE FROM devices WHERE endpoint=? AND id<>?").bind(body.endpoint,body.deviceId),
        env.DB.prepare(`INSERT INTO devices(id,endpoint,slots) VALUES(?,?,?)
          ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint,
            slots=CASE WHEN ? IS NOT NULL AND EXISTS(
                         SELECT 1 FROM json_each(devices.slots) WHERE value=?
                       )
                       THEN ? ELSE excluded.slots END
          RETURNING json_array_length(slots) AS count`)
          .bind(body.deviceId, body.endpoint, JSON.stringify(future), recent, recent, withRecent),
      ]);
      return json(env,{ok:true,count:saved.results[0].count});
    }
    if(path==="/api/test"&&request.method==="POST") {
      const now=Date.now();
      const row=await env.DB.prepare("UPDATE devices SET last_test=? WHERE id=? AND last_test<? RETURNING endpoint").bind(now,body.deviceId,now-MINUTE).first();
      if(!row)return json(env,{error:"test limited"},429);
      const res=await deliver(row.endpoint,env);
      return json(env,{ok:res.ok},res.ok?200:502);
    }
    return json(env,{error:"method"},405);
  } catch {
    // Adresler, tokenlar ve zaman listeleri hata loglarına yazılmaz.
    return json(env,{error:"server"},500);
  }
}
export default {
  fetch(request,env){return handleRequest(request,env);},
  scheduled(controller,env,ctx){ctx.waitUntil(sendDue(env,Date.now()));},
};
