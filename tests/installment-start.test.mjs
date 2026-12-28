import test from "node:test";
import assert from "node:assert/strict";
import { inspectInstallmentStarts, previewInstallmentStart, computeLifetimeSummary, projectCycleItems } from "../js/engine.js";
import { getCycleForDate } from "../js/cycle.js";
import { renderSettingsView, createModalController } from "../js/ui-modals.js";
import { DB_VERSION, DB_NAME, saveInstallmentStart, openDb } from "../js/db.js";

const createdAt = "2026-10-01T09:00:00.000Z";
const plan = { id: "plan", type: "expense", recurrence: "installment", title: "<script>", totalCount: 5, startDate: "2026-10-15", dayOfMonth:15, defaultAmount: 1000, createdAt };
const paid = { id:"paid", seriesId:"plan", index:3, type:"expense", dueDate:"2026-12-15", amount:1000, paid:true, updatedAt:"2026-12-15T09:00:00.000Z" };
const inspect = (series=plan, entries=[paid]) => inspectInstallmentStarts({series:[series],entries})[0];
const sum = (s,e) => computeLifetimeSummary({series:[s],entries:e});

test("sonradan ödenen 3. taksit otomatik başlangıç olmaz; 1'den hesap korunur", () => {
  assert.deepEqual(inspect(), {series:plan,index:1,source:"uncertain",firstRecordIndex:3,firstRecordDate:paid.dueDate});
  assert.equal(sum(plan,[paid]).remainingInstallmentTotal,4000);
});
test("açık başlangıç ve eski eşleşmiş oluşturma bilgisi güvenilir; createdAt önceliklidir", () => {
  assert.equal(inspect({...plan,startIndex:3}).source,"explicit");
  assert.equal(inspect(plan,[{...paid,updatedAt:createdAt}]).source,"inferred");
  assert.equal(inspect(plan,[{...paid,createdAt}]).index,3);
  assert.equal(inspect(plan,[{...paid,createdAt:paid.updatedAt,updatedAt:createdAt}]).source,"uncertain");
  assert.equal(inspect({...plan,startIndex:0},[{...paid,updatedAt:createdAt}]).source,"uncertain");
  assert.equal(inspect(plan,[paid,{...paid,id:"e2",index:2}]).index,1);
});
test("kayıtsız plan ve gelir planı da incelenebilir", () => {
  assert.equal(inspect(plan,[]).source,"uncertain");
  assert.equal(inspect({...plan,type:"income"}).source,"uncertain");
  assert.equal(inspectInstallmentStarts({series:[{...plan,recurrence:"once"}]}).length,0);
});
test("önizleme salt okunur; gerçek başlangıç 3 seçildiğinde yalnız metadata değişir", () => {
  const original=structuredClone({plan,paid});
  const r=previewInstallmentStart(plan,[paid],3);
  assert.equal(r.before.remainingInstallmentTotal,4000);
  assert.equal(r.after.remainingInstallmentTotal,2000);
  assert.equal(r.before.remainingInstallmentCount-r.after.remainingInstallmentCount,2);
  assert.deepEqual(r.updated,{...plan,startIndex:3});
  assert.deepEqual({plan,paid},original);
  const cycle=getCycleForDate("2026-10-20",15);
  assert.equal(projectCycleItems({series:[r.updated],entries:[paid],cycle,todayStr:"2026-12-26"}).length,0);
  assert.equal(inspect(r.updated).source,"explicit");
  assert.equal(r.before.paidExpenseAllTime,r.after.paidExpenseAllTime);
});
test("kayıtlı ödeme veya açık taksit atlanamaz; hatalı sayı reddedilir", () => {
  for (const index of [0,1.5,4,6,NaN,"3"]) assert.throws(()=>previewInstallmentStart(plan,[paid],index));
  assert.throws(()=>previewInstallmentStart(plan,[{...paid,index:2,paid:false}],3));
  assert.doesNotThrow(()=>previewInstallmentStart(plan,[{...paid,index:2,deleted:true}],3));
});
test("değişken tutar, durdurulmuş seri ve önceki ödeme geçmişi", () => {
  const r=previewInstallmentStart({...plan,variableAmount:true,endAfterIndex:4},[{...paid,paid:false,amount:750}],3);
  assert.equal(r.before.remainingInstallmentTotal,750);
  assert.equal(r.after.remainingInstallmentTotal,750);
  assert.equal(r.after.remainingInstallmentCount,2);
  const stopped=previewInstallmentStart({...plan,endAfterIndex:0},[paid],3);
  assert.equal(stopped.after.activeInstallmentPlans,0);
});
test("önceden yazılmış büyük başlangıç taksitleri yanlışlıkla canlandırmaz", () => {
  const s={...plan,startIndex:6};
  assert.equal(inspect(s).source,"uncertain");
  assert.equal(sum(s,[paid]).remainingInstallmentCount,0);
});
test("Ayarlar'da inceleme seçeneği ve var olan veritabanı şeması korunur", () => {
  const html=renderSettingsView({settings:{},swVersion:"v6",installmentReview:2});
  assert.match(html,/data-action="review-installment-starts"/);
  assert.match(html,/2 başlangıcı belirsiz plan/);
  assert.equal(typeof createModalController({}).openInstallmentReview,"function");
  assert.equal(DB_NAME,"onerfinans_db");
  assert.equal(DB_VERSION,1);
});

// İstek/transaction olaylarıyla küçük IndexedDB test çifti. Gerçek tarayıcı
// senaryosu ayrıca tests/pwa-upgrade.cjs içinde bulunur.
test("DB düzeltmesi sadece seri deposuna yazar; eski önizleme ve kayıt atlama reddedilir", async () => {
  let stored=structuredClone(plan), rows=[structuredClone(paid)], writes=0;
  const request=(result, tx=null)=>{
    const req={};
    queueMicrotask(()=>{req.result=structuredClone(result);req.onsuccess?.();});
    if(tx)setImmediate(()=>{if(!tx.aborted)tx.oncomplete?.()});
    return req;
  };
  const db={transaction(names, mode) {
    assert.deepEqual(names,["series","entries"]);assert.equal(mode,"readwrite");
    const tx={aborted:false,abort(){this.aborted=true;queueMicrotask(()=>this.onabort?.())},
      objectStore(name){
        if(name==="series")return {
          get:id=>request(stored,tx),
          put(value){writes++;stored=structuredClone(value);return request(value.id)}
        };
        return {index(n){assert.equal(n,"by_series");return {getAll:()=>request(rows)}}};
      }};
    return tx;
  }};
  globalThis.indexedDB={open(name,version){assert.equal(name,DB_NAME);assert.equal(version,DB_VERSION);const req={};queueMicrotask(()=>{req.result=db;req.onsuccess?.()});return req;}};
  await openDb();
  await saveInstallmentStart(plan,[paid],3);
  assert.deepEqual(stored,{...plan,startIndex:3});
  assert.deepEqual(rows,[paid]);
  await assert.rejects(()=>saveInstallmentStart(plan,[paid],2),/değişti/);
  await assert.rejects(()=>saveInstallmentStart(stored,[paid],4),/kayıtlı taksit/);
  assert.equal(writes,1);
  assert.deepEqual(rows,[paid]);
});

test("manuel ekran kayıt onayı, önizleme, değiştirme ve geçersiz numara kontrolleri", async () => {
  class Element extends EventTarget {
    constructor() { super(); this.value = ""; this.checked = false; this.disabled = false; }
    get valueAsNumber() { return this.value === "" ? NaN : Number(this.value); }
    click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }
  }
  const nodes = Object.fromEntries(["plan","index","detail","preview","confirm","save","error"].map(k=>["#is-"+k,new Element()]));
  const modalRoot = { classList: {add(){},remove(){}},setAttribute(){},
    querySelector(selector){if(selector === ".sheet")return sheet;return null;},
    querySelectorAll(){return [];} };
  const sheet = {querySelector:id=>nodes[id]};
  nodes["#is-plan"].value = "0";
  let calls=0, saved;
  const done = new Promise(resolve => {
    createModalController(modalRoot).openInstallmentReview({
      plans:[inspect()], entries:[paid], settings:{privacyMode:true},
      preview:previewInstallmentStart,
      onSave:async (s,e,n)=>{calls++;saved=n;resolve();}
    });
  });
  const n=nodes["#is-index"], c=nodes["#is-confirm"], b=nodes["#is-save"];
  assert.match(nodes["#is-preview"].textContent,/••••/);
  assert.equal(b.disabled,true);
  n.value="3";n.dispatchEvent(new Event("input"));
  assert.match(nodes["#is-preview"].textContent,/4 → 2/);
  c.checked=true;c.dispatchEvent(new Event("change"));assert.equal(b.disabled,false);
  n.value="4";n.dispatchEvent(new Event("input"));
  assert.equal(c.checked,false);assert.equal(b.disabled,true);
  c.checked=true;c.dispatchEvent(new Event("change"));assert.equal(b.disabled,true);
  n.value="3";n.dispatchEvent(new Event("input"));
  c.checked=true;c.dispatchEvent(new Event("change"));b.click();
  await done;assert.equal(saved,3);assert.equal(calls,1);
});
