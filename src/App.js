import { useState, useEffect, useCallback, useRef } from "react";

// ─── Supabase ────────────────────────────────────────────────────
const SUPABASE_URL = "https://edkhaaijlicwfqfmalff.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVka2hhYWlqbGljd2ZxZm1hbGZmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYwMTgzNTksImV4cCI6MjA5MTU5NDM1OX0.Hq5aNZluv3oVq6IaD3EaAqqDougpFwyQYUie8ixfgi0";

const FETCH_TIMEOUT = 10000; // 10秒で打ち切る（サーバー停止時に固まらないように）

async function sbFetch(path, options={}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      signal: ctrl.signal,
      headers: {
        "apikey": SUPABASE_KEY,
        "Authorization": `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
        ...(options.headers||{}),
      },
    });
    if (!res.ok) return null;
    try { return await res.json(); } catch { return null; }
  } catch (e) {
    console.log("supabase error:", path, e.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// サーバーに繋がるかだけ確認する（停止・圏外の判定用）
async function checkConnection() {
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/records?select=id&limit=1`, {
      signal: ctrl.signal,
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` },
    });
    return res.ok;
  } catch { return false; }
  finally { clearTimeout(timer); }
}

async function loadRecords() {
  const data = await sbFetch("records?user_id=eq.family&order=timestamp.desc&limit=1000", {
    headers: { "Prefer": "" }
  });
  return data || [];
}

async function loadSleep() {
  const data = await sbFetch("sleep_sessions?user_id=eq.family&order=start_time.desc&limit=200", {
    headers: { "Prefer": "" }
  });
  if (!data) return [];
  return data.map(s => ({ id: s.id, start: s.start_time, end: s.end_time || null, operator: s.operator || null }));
}

async function upsertRecord(rec) {
  await sbFetch("records", {
    method: "POST",
    headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: String(rec.id), user_id: "family", key: rec.key,
      timestamp: rec.timestamp, label: rec.label || "",
      ml: rec.ml || null, value: rec.value || null,
      unit: rec.unit || null, note: rec.note || null,
      operator: rec.operator || null,
    }),
  });
}

async function deleteRecord(id) {
  await sbFetch(`records?id=eq.${encodeURIComponent(String(id))}`, { method: "DELETE" });
}

async function upsertSleep(s) {
  await sbFetch("sleep_sessions", {
    method: "POST",
    headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: s.id, user_id: "family",
      start_time: s.start, end_time: s.end || null,
      operator: s.operator || null,
    }),
  });
}

async function deleteSleepDb(id) {
  await sbFetch(`sleep_sessions?id=eq.${id}`, { method: "DELETE" });
}

// ─── 操作ログ ─────────────────────────────────────────────────────
async function addLog(operator, action, targetId, detail) {
  await sbFetch("logs", {
    method: "POST",
    body: JSON.stringify({
      user_id: "family", operator: operator || "不明", action,
      target_id: targetId != null ? String(targetId) : null,
      detail: detail || null,
    }),
  });
}

// ─── 引き継ぎメモ ─────────────────────────────────────────────────
async function loadMemories() {
  const data = await sbFetch("memories?user_id=eq.family&order=happened_on.desc&limit=500", { headers: { "Prefer": "" } });
  return data || [];
}
async function upsertMemory(m) {
  await sbFetch("memories", {
    method: "POST",
    headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: String(m.id), user_id: "family", happened_on: m.happened_on || null,
      title: m.title || null, body: m.body || null, operator: m.operator || null,
    }),
  });
}
async function deleteMemoryDb(id) {
  await sbFetch(`memories?id=eq.${encodeURIComponent(String(id))}`, { method: "DELETE" });
}

async function loadPlans() {
  const data = await sbFetch("plans?user_id=eq.family&order=start_at.asc&limit=200", { headers: { "Prefer": "" } });
  return data || [];
}
async function upsertPlan(p) {
  await sbFetch("plans", {
    method: "POST",
    headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: String(p.id), user_id: "family", title: p.title || null,
      start_at: p.start_at || null, place: p.place || null,
      items: p.items || null, note: p.note || null, operator: p.operator || null,
      owner: p.owner || null,
    }),
  });
}
async function deletePlanDb(id) {
  await sbFetch(`plans?id=eq.${encodeURIComponent(String(id))}`, { method: "DELETE" });
}

const memoHasBody = (m) => (m.content && m.content.trim()) || (Array.isArray(m.images) && m.images.length > 0);
async function loadMemos() {
  const data = await sbFetch("memos?order=updated_at.desc&limit=12", { headers: { "Prefer": "" } });
  return (data || []).filter(memoHasBody).slice(0, 3);
}
async function loadAllMemos() {
  const data = await sbFetch("memos?order=updated_at.desc&limit=500", { headers: { "Prefer": "" } });
  return (data || []).filter(memoHasBody);
}

async function deleteMemoDb(id) {
  await sbFetch(`memos?id=eq.${encodeURIComponent(String(id))}`, { method: "DELETE" });
}

// ─── 画像アップロード（Supabase Storage） ─────────────────────────
const MEMO_BUCKET = "memo-images";

function compressImage(file, maxSide = 1400, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width:w, height:h } = img;
      const scale = Math.min(1, maxSide / Math.max(w, h));
      w = Math.round(w*scale); h = Math.round(h*scale);
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      cv.getContext("2d").drawImage(img, 0, 0, w, h);
      cv.toBlob(b => b ? resolve(b) : reject(new Error("画像の変換に失敗しました")), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("画像を読み込めませんでした")); };
    img.src = url;
  });
}

async function uploadMemoImage(file) {
  const blob = await compressImage(file);
  const name = `${Date.now()}_${Math.random().toString(36).slice(2,8)}.jpg`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${MEMO_BUCKET}/${name}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "image/jpeg",
      "x-upsert": "true",
    },
    body: blob,
  });
  if(!res.ok){
    const t = await res.text().catch(()=> "");
    throw new Error(`アップロード失敗（${res.status}）${t.slice(0,120)}`);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${MEMO_BUCKET}/${name}`;
}

async function deleteMemoImage(url) {
  try {
    const name = url.split(`/public/${MEMO_BUCKET}/`)[1];
    if(!name) return;
    await fetch(`${SUPABASE_URL}/storage/v1/object/${MEMO_BUCKET}/${name}`, {
      method: "DELETE",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    });
  } catch {}
}

async function saveMemoDb(memo) {
  await sbFetch("memos", {
    method: "POST",
    body: JSON.stringify({ ...memo, images: memo.images || [] }),
  });
}

// ─── 家族共有の設定（リマインダー・通知先） ───────────────────────
async function loadSettings() {
  const data = await sbFetch("settings?id=eq.family", { headers: { "Prefer": "" } });
  return data && data[0] ? data[0] : null;
}
async function saveSettingsDb(patch) {
  await sbFetch("settings?id=eq.family", {
    method: "PATCH",
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });
}

// ─── プッシュ通知 ─────────────────────────────────────────────────
const VAPID_PUBLIC_KEY = "BOf1p13V-69m8Qx-9mfjEYRWcsnBQZQt8W7AulVwK4lVK3dzRhWUkIRzWEaSn2acpjAjNU6x_lnChrbgkJh5OFw";

async function subscribePush(operator, { ask = true } = {}) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  if (Notification.permission !== 'granted') {
    if (!ask) return null;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return null;
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY });
  }
  // 操作者名と紐づけて保存（操作者を切り替えた場合も再登録）
  const res = await fetch('/api/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operator: operator || 'unknown', subscription: sub }),
  });
  if (!res.ok) {
    const text = await res.text().catch(()=> '');
    throw new Error(`サーバー登録に失敗（${res.status}）\n${text.slice(0,200)}`);
  }
  const json = await res.json().catch(()=>null);
  return { sub, info: json };
}

async function sendPush({ to, title, body, dedupeKey, ttl }) {
  try {
    const r = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, title, body, dedupeKey, ttl }),
    });
    if (!r.ok) {
      const text = await r.text().catch(()=> '');
      return { ok: false, status: r.status, error: text.slice(0, 300) };
    }
    return await r.json();
  } catch (e) { console.log('push error', e); return { ok:false, error: String(e) }; }
}

// ─── GAS ────────────────────────────────────────────────────────
const GAS_URL = "https://script.google.com/macros/s/AKfycbxZOQkI6I7WdtuJpYYJgRDerxsylJU8F66FPL_yJC71g234e7sEuIPa1e12pV87Zk0m/exec";

function gasPost(body) {
  if (!GAS_URL || GAS_URL === "YOUR_GAS_URL_HERE") return;
  fetch(GAS_URL, { method: "POST", body: JSON.stringify(body) })
    .catch(e => console.log("GAS error:", e));
}

const APP_VERSION = "v6.8";
// 千隼くんの誕生日（年, 月, 日）
const BIRTHDAY = [2026, 9, 25];
// 生まれた日は含めずに数える（誕生日当日=0、翌日=1）
const ageInfo = () => {
  const [by, bm, bd] = BIRTHDAY;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const birth = new Date(by, bm-1, bd);
  const diff = Math.round((today - birth) / 86400000);
  if (diff < 0) return null;
  let months = (today.getFullYear()-by)*12 + (today.getMonth()-(bm-1));
  if (today.getDate() < bd) months -= 1;
  const anchor = new Date(by, bm-1+months, bd);
  const days = Math.round((today - anchor) / 86400000);
  return { day: diff, months, days };
};

// ─── Storage keys ───────────────────────────────────────────────
const SK = "bt_records";
const SLEEP_SK = "bt_sleep";
const REM_SK = "bt_reminders";
const OP_SK = "bt_operator";
const BF_SK = "bt_bf_timer";

// ─── 操作者 ──────────────────────────────────────────────────────
const WEAN_FOODS = ["おかゆ","にんじん","かぼちゃ","じゃがいも","さつまいも","ほうれん草","豆腐","しらす","バナナ","りんご"];
const WEAN_AMOUNTS = ["小さじ1","小さじ2","小さじ3","大さじ1","大さじ2","少し","半分","完食"];
const VACCINES = ["ロタウイルス","B型肝炎","五種混合","小児用肺炎球菌","BCG","MR（麻しん風しん）","水痘","おたふくかぜ","日本脳炎","インフルエンザ","ヒブ","四種混合"];

const PLAN_OWNERS = [
  { label:"パパ",  emoji:"👨", color:"#4A90D9" },
  { label:"ママ",  emoji:"👩", color:"#F08080" },
  { label:"千隼",  emoji:"🐥", color:"#58C09A" },
  { label:"家族",  emoji:"👨‍👩‍👦", color:"#7C6FCD" },
];
const ownerOf = (label) => PLAN_OWNERS.find(o=>o.label===label) || { label: label||"家族", emoji:"👨‍👩‍👦", color:"#7C6FCD" };

const OPERATORS = [
  { label:"ママ",       emoji:"👩", color:"#F08080" },
  { label:"パパ",       emoji:"👨", color:"#3E8FC7" },
  { label:"おじいちゃん", emoji:"👴", color:"#7C6FCD" },
  { label:"おばあちゃん", emoji:"👵", color:"#E8845C" },
];
const opByLabel = (label) => OPERATORS.find(o=>o.label===label) || { label: label||"？", emoji:"👤", color:"#999" };


const CATS = {
  nursing: {
    label: "食事", color: "#E8845C", icon: "🍽️", bg: "#FFF4EE",
    items: [
      { key: "breastfeed", label: "母乳", emoji: "🤱", color: "#F08080" },
      { key: "milk",       label: "ミルク", emoji: "🍼", color: "#F4A261", hasMl: true },
      { key: "pumped",     label: "搾母乳", emoji: "🥛", color: "#FFB347", hasMl: true },
      { key: "weaning",    label: "離乳食", emoji: "🥄", color: "#A8D8A8" },
      { key: "snack",      label: "おやつ", emoji: "🍪", color: "#D4A0C7" },
      { key: "meal",       label: "ごはん", emoji: "🍚", color: "#98C8A8" },
      { key: "drink",      label: "のみもの", emoji: "🥤", color: "#87CEEB" },
    ],
  },
  excretion: {
    label: "排泄", color: "#4ECDC4", icon: "🚼", bg: "#EEFAF9",
    items: [
      { key: "pee",     label: "おしっこ", emoji: "💧", color: "#4ECDC4" },
      { key: "poo",     label: "うんち",   emoji: "💩", color: "#C8A870" },
      { key: "pee_poo", label: "両方",     emoji: "💧💩", color: "#88B8A8" },
    ],
  },
  health: {
    label: "健康", color: "#FF8C8C", icon: "🩺", bg: "#FFF0F0",
    items: [
      { key: "temp",    label: "体温",   emoji: "🌡️", color: "#FF8C8C", hasValue: true, unit: "℃", placeholder: "36.5" },
      { key: "height",  label: "身長",   emoji: "📏", color: "#98C8D8", hasValue: true, unit: "cm", placeholder: "50.0", step: "0.1", hasDate: true },
      { key: "weight",  label: "体重",   emoji: "⚖️", color: "#98D8B8", hasValue: true, unit: "g",  placeholder: "3200", step: "1",   hasDate: true },
      { key: "head",    label: "頭囲",   emoji: "🟤", color: "#C8A870", hasValue: true, unit: "cm", placeholder: "34.0", step: "0.1", hasDate: true },
      { key: "chest",   label: "胸囲",   emoji: "🟠", color: "#F4A261", hasValue: true, unit: "cm", placeholder: "33.0", step: "0.1", hasDate: true },
      { key: "cough",   label: "せき",   emoji: "😮‍💨", color: "#C0A8D8" },
      { key: "vomit",   label: "吐く",   emoji: "🤢", color: "#B8D870" },
      { key: "rash",    label: "発疹",   emoji: "🔴", color: "#FF9898" },
      { key: "injury",  label: "けが",   emoji: "🩹", color: "#FFB8A8" },
      { key: "medicine",label: "くすり", emoji: "💊", color: "#98C8D8" },
    ],
  },
  activity: {
    label: "活動", color: "#7C6FCD", icon: "🎈", bg: "#F2F0FC",
    items: [
      { key: "bath",    label: "お風呂",  emoji: "🛁", color: "#87CEEB" },
      { key: "walk",    label: "さんぽ",  emoji: "👣", color: "#98D898" },
      { key: "hospital",label: "病院",   emoji: "🏥", color: "#C8A8D8" },
      { key: "vaccine", label: "予防接種",emoji: "💉", color: "#A8C8F8" },
      { key: "achieved",label: "できた",  emoji: "⭐", color: "#FFD700" },
      { key: "other",   label: "その他",  emoji: "•••", color: "#BBBBBB" },
    ],
  },
};

const ALL_ITEMS = Object.values(CATS).flatMap((c) => c.items);
const itemByKey = (key) => ALL_ITEMS.find((i) => i.key === key) || { label: key, emoji: "•", color: "#999" };
const ML_OPTIONS = [0,5,10,15,20,30,40,50,60,70,80,90,100,110,120,130,140,150,160,170,180,200,220,240,260,280,300];

const fmt = (d) => new Intl.DateTimeFormat("ja-JP",{hour:"2-digit",minute:"2-digit"}).format(new Date(d));
const fmtDateTime = (d) => new Intl.DateTimeFormat("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}).format(new Date(d));
const fmtDate = (d) => {
  const diff = Math.floor((Date.now()-new Date(d).getTime())/86400000);
  if(diff===0) return "今日";
  if(diff===1) return "昨日";
  return new Intl.DateTimeFormat("ja-JP",{month:"numeric",day:"numeric"}).format(new Date(d));
};
const fmtDur = (ms) => {
  if(!ms||ms<0) return "--";
  const m=Math.floor(ms/60000), h=Math.floor(m/60);
  return h?`${h}時間${m%60}分`:`${m}分`;
};
const timeSince = (d) => {
  const mins=Math.floor((Date.now()-new Date(d).getTime())/60000);
  if(mins<1) return "たった今";
  if(mins<60) return `${mins}分前`;
  const h=Math.floor(mins/60);
  if(h<24) return `${h}時間${mins%60}分前`;
  return `${Math.floor(h/24)}日前`;
};
const todayStr = () => new Date().toDateString();
const fmtClock = (ms) => {
  const t = Math.max(0, Math.floor(ms/1000));
  const m = Math.floor(t/60), sec = t%60;
  return `${m}:${String(sec).padStart(2,"0")}`;
};

function groupByDate(items) {
  const g={};
  items.forEach((r)=>{ const k=new Date(r.timestamp).toDateString(); if(!g[k]) g[k]=[]; g[k].push(r); });
  return g;
}

function useIsWide() {
  const [wide,setWide]=useState(()=>typeof window!=="undefined"&&window.matchMedia("(min-width: 900px)").matches);
  useEffect(()=>{
    const mq=window.matchMedia("(min-width: 900px)");
    const h=e=>setWide(e.matches);
    mq.addEventListener("change",h);
    return()=>mq.removeEventListener("change",h);
  },[]);
  return wide;
}

// PC用の拡大率：画面幅1200pxで1.3倍、幅が広いほど大きく（最大2.2倍）
function useZoom(wide) {
  const calc=()=>{ if(!wide) return 1; const w=window.innerWidth; return Math.min(2.2, Math.max(1.3, w/950)); };
  const [z,setZ]=useState(calc);
  useEffect(()=>{
    const h=()=>setZ(calc());
    h(); window.addEventListener("resize",h);
    return()=>window.removeEventListener("resize",h);
    // eslint-disable-next-line
  },[wide]);
  return z;
}

function useTick(active) {
  const [,set]=useState(0);
  useEffect(()=>{ if(!active) return; const id=setInterval(()=>set(t=>t+1),15000); return()=>clearInterval(id); },[active]);
}

const mapRecs = (recs) => recs.map(r=>({
  id: r.id, key: r.key, timestamp: r.timestamp,
  label: r.label, ml: r.ml, value: r.value, unit: r.unit, note: r.note, operator: r.operator || null,
}));

// ─── 分数のスクロール選択（ドラムロール式） ───────────────────────
function MinutePicker({ value, onChange, color, wide }) {
  const ITEM = wide ? 62 : 54;
  const VISIBLE = 5;
  const PAD = ITEM * Math.floor(VISIBLE/2);
  const opts = Array.from({length:61},(_,i)=>i);
  const ref = useRef(null);
  const lock = useRef(false);
  useEffect(()=>{
    if(ref.current) ref.current.scrollTop = value * ITEM;
    // eslint-disable-next-line
  },[]);
  const onScroll = (e)=>{
    if(lock.current) return;
    const i = Math.max(0, Math.min(60, Math.round(e.target.scrollTop / ITEM)));
    if(i !== value) onChange(i);
  };
  const jump = (o)=>{
    lock.current = true;
    onChange(o);
    if(ref.current) ref.current.scrollTo({ top:o*ITEM, behavior:"smooth" });
    setTimeout(()=>{ lock.current = false; }, 400);
  };
  return (
    <div style={{position:"relative",height:ITEM*VISIBLE}}>
      <div style={{position:"absolute",top:PAD,left:0,right:0,height:ITEM,background:color+"22",
        border:`2.5px solid ${color}`,borderRadius:16,pointerEvents:"none",zIndex:1}}/>
      <div ref={ref} className="fk-picker" onScroll={onScroll}
        style={{height:"100%",overflowY:"auto",scrollSnapType:"y mandatory",WebkitOverflowScrolling:"touch",position:"relative",zIndex:2}}>
        <div style={{height:PAD}}/>
        {opts.map(o=>{
          const on = o===value;
          return (
            <div key={o} onClick={()=>jump(o)}
              style={{height:ITEM,display:"flex",alignItems:"center",justifyContent:"center",gap:4,
                scrollSnapAlign:"center",cursor:"pointer",
                fontSize:on?(wide?38:32):(wide?24:20),fontWeight:on?900:700,
                color:on?color:"#C3D2DC",transition:"font-size .12s, color .12s"}}>
              {o}<span style={{fontSize:on?(wide?18:15):(wide?14:12),fontWeight:700}}>分</span>
            </div>
          );
        })}
        <div style={{height:PAD}}/>
      </div>
    </div>
  );
}

function useGlobalStyle() {
  useEffect(()=>{
    if(document.getElementById("fk-font")) return;
    const l=document.createElement("link"); l.id="fk-font"; l.rel="stylesheet";
    l.href="https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@500;700;900&display=swap";
    document.head.appendChild(l);
    const c=document.createElement("style"); c.id="fk-css";
    c.textContent=`
      body{margin:0;background:#F4FAFE;}
      button{font-family:inherit;}
      button:active{transform:scale(.96);}
      *::-webkit-scrollbar{width:8px;height:8px}
      *::-webkit-scrollbar-thumb{background:#CFE3F0;border-radius:8px}
      input,textarea,select{font-family:inherit;}
      .fk-picker{scrollbar-width:none;-ms-overflow-style:none;}
      .fk-picker::-webkit-scrollbar{display:none;}
    `;
    document.head.appendChild(c);
  },[]);
}

export default function BabyTracker() {
  useGlobalStyle();
  const [records, setRecords] = useState([]);
  const [sleep, setSleep]     = useState([]);
  const [reminders, setRemLocal] = useState(()=>{ try{return JSON.parse(localStorage.getItem(REM_SK)||"{}")}catch{return{}} });
  const [notifyTargets, setNotifyTargets] = useState([]);
  const remRef = useRef(reminders); useEffect(()=>{ remRef.current=reminders; },[reminders]);
  const targetsRef = useRef(notifyTargets); useEffect(()=>{ targetsRef.current=notifyTargets; },[notifyTargets]);
  const setRem = (updater) => {
    setRemLocal(prev=>{ const next = typeof updater==="function" ? updater(prev) : updater; saveSettingsDb({ reminders: next }); return next; });
  };
  const toggleTarget = (label) => {
    setNotifyTargets(prev=>{ const next = prev.includes(label) ? prev.filter(x=>x!==label) : [...prev,label]; saveSettingsDb({ notify_targets: next }); return next; });
  };
  const [loading, setLoading] = useState(true);
  const [connError, setConnError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [view, setView]       = useState("home");
  const [mlModal, setMlModal] = useState(null);
  const [plans, setPlans] = useState([]);
  const [planModal, setPlanModal] = useState(false);
  const [planEdit, setPlanEdit] = useState(null);      // 編集中の予定（新規は null）
  const [planOpenId, setPlanOpenId] = useState(null);  // 詳細を開いている予定
  const [pf, setPf] = useState({ title:"", when:"", place:"", items:"", note:"", owner:"家族" });
  const [calYM, setCalYM] = useState(()=>{ const d=new Date(); return { y:d.getFullYear(), m:d.getMonth() }; });
  const [memories, setMemories] = useState([]);
  const [memModal, setMemModal] = useState(false);
  const [memEdit, setMemEdit] = useState(null);
  const [memOpenId, setMemOpenId] = useState(null);
  const [mf, setMf] = useState({ on:"", title:"", body:"" });
  const [memYM, setMemYM] = useState(()=>{ const d=new Date(); return { y:d.getFullYear(), m:d.getMonth() }; });
  const [memSelDay, setMemSelDay] = useState(null);
  const [selDay, setSelDay] = useState(null);
  const [bfModal, setBfModal] = useState(null);   // null | "side" | "timer" | "min"
  const [bfTimer, setBfTimerState] = useState(()=>{ try{ return JSON.parse(localStorage.getItem(BF_SK)||"null"); }catch{ return null; } });
  const setBfTimer = (v)=>{ setBfTimerState(v); try{ v?localStorage.setItem(BF_SK,JSON.stringify(v)):localStorage.removeItem(BF_SK); }catch{} };
  const [, bfTick] = useState(0);
  useEffect(()=>{
    if(!bfTimer) return;
    const id = setInterval(()=>bfTick(t=>t+1), 1000);
    return ()=>clearInterval(id);
  },[bfTimer]);
  const [bfSide, setBfSide]   = useState(null);   // "右" | "左"
  const [bfMin, setBfMin]     = useState(10);
  const [bfStartInput, setBfStartInput] = useState("");
  const [valModal, setValModal]= useState(null);
  const [valInput, setValInput]= useState("");
  const [valDate, setValDate]  = useState("");
  const [manualOpen, setManualOpen] = useState(false);
  const [manualKey,  setManualKey]  = useState(null);
  const [manualTime, setManualTime] = useState("");
  const [manualMl,   setManualMl]   = useState(null);
  const [manualVal,  setManualVal]  = useState("");
  const [manualNote, setManualNote] = useState("");
  const [sleepManual,setSleepManual]= useState(false);
  const [smStart,setSmStart]=useState("");
  const [smEnd,setSmEnd]=useState("");
  const [justDone, setJustDone] = useState(null);
  const [alerts, setAlerts]     = useState({});
  const [otherModal, setOtherModal] = useState(false);
  const [delAsk, setDelAsk] = useState(null); // { kind:"record"|"sleep", id, emoji, text, when }
  const [allMemos, setAllMemos] = useState([]);
  const [allMemosLoading, setAllMemosLoading] = useState(false);
  const [weanModal, setWeanModal] = useState(false);
  const [weanRows, setWeanRows] = useState([{ food:"", amount:"" }]);
  const [weanNote, setWeanNote] = useState("");
  const [vacModal, setVacModal] = useState(false);
  const [vacSel, setVacSel] = useState([]);
  const [vacOther, setVacOther] = useState("");
  const [vacNote, setVacNote] = useState("");
  const [vacDate, setVacDate] = useState("");
  const [otherText,  setOtherText]  = useState("");

  // 操作者
  const [operator, setOperator] = useState(()=>localStorage.getItem(OP_SK)||null);
  const [opModal, setOpModal]   = useState(false);
  const opRef = useRef(operator);
  useEffect(()=>{ opRef.current = operator; },[operator]);

  // 引き継ぎメモ
  const [memos, setMemos]         = useState([]);
  const memo = memos[0] || { content:"", operator:null, updated_at:null, from_op:null, to_op:null };
  const [memoEditing, setMemoEditing] = useState(false);   // false | "who" | "write"
  const [memoInput, setMemoInput] = useState("");
  const [memoImgs, setMemoImgs] = useState([]);
  const [imgUploading, setImgUploading] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const memoFileRef = useRef(null);
  const [memoFrom, setMemoFrom]   = useState(null);
  const [memoTo, setMemoTo]       = useState(null);
  const [memoSaving, setMemoSaving] = useState(false);

  // 通知の許可状態
  const [pushPerm, setPushPerm] = useState("default");
  useEffect(()=>{
    const read=()=>{
      if(typeof window==="undefined") return;
      if(!("Notification" in window)) { setPushPerm("unsupported"); return; }
      setPushPerm(Notification.permission);
    };
    read();
    const onVis=()=>{ if(document.visibilityState==="visible") read(); };
    document.addEventListener("visibilitychange", onVis);
    return()=>document.removeEventListener("visibilitychange", onVis);
  },[]);

  // 操作ログ

  const isSleeping = sleep.find(s=>!s.end)||null;
  useTick(!!isSleeping);
  const wide = useIsWide();
  const zoom = useZoom(wide);
  const [vh, setVh] = useState(()=>typeof window!=="undefined"?window.innerHeight:800);
  useEffect(()=>{ const h=()=>setVh(window.innerHeight); window.addEventListener("resize",h); return()=>window.removeEventListener("resize",h); },[]);
  const HEADER_H = 98;
  const rightH = Math.floor(vh/zoom) - HEADER_H - 28;

  // 初回ロード：Supabaseから取得
  useEffect(()=>{
    (async()=>{
      setLoading(true);
      setConnError(false);
      const ok = await checkConnection();
      if(!ok){ setConnError(true); setLoading(false); return; }
      const [recs, slps, m, cfg, pls, mem] = await Promise.all([loadRecords(), loadSleep(), loadMemos(), loadSettings(), loadPlans(), loadMemories()]);
      setMemories(mem);
      if(cfg){ if(cfg.reminders && Object.keys(cfg.reminders).length) setRemLocal(cfg.reminders); if(Array.isArray(cfg.notify_targets)) setNotifyTargets(cfg.notify_targets); }
      setPlans(pls);
      setRecords(mapRecs(recs));
      setSleep(slps);
      localStorage.removeItem(SK); localStorage.removeItem(SLEEP_SK);
      setMemos(m);
      setLoading(false);
    })();
  },[retryTick]);

  // 30秒ごとに最新データを取得（他デバイスの更新を反映）
  useEffect(()=>{
    const id = setInterval(async()=>{
      const [recs, slps, m, cfg, pls, mem] = await Promise.all([loadRecords(), loadSleep(), loadMemos(), loadSettings(), loadPlans(), loadMemories()]);
      setPlans(pls); setMemories(mem);
      if(recs.length >= 0) setRecords(mapRecs(recs));
      if(slps.length >= 0) setSleep(slps);
      if(!memoEditing) setMemos(m);
      if(cfg){ if(cfg.reminders) setRemLocal(cfg.reminders); if(Array.isArray(cfg.notify_targets)) setNotifyTargets(cfg.notify_targets); }
    }, 30000);
    return()=>clearInterval(id);
  },[memoEditing]);

  useEffect(()=>{ localStorage.setItem(REM_SK,JSON.stringify(reminders)); },[reminders]);

  useEffect(()=>{
    if(!operator) return;
    subscribePush(operator, { ask:false }).catch(e => console.log('Push subscribe error:', e));
  }, [operator]);

  useEffect(()=>{
    const check=()=>{
      const na={};
      Object.entries(reminders).forEach(([k,mins])=>{
        if(!mins) return;
        const last=records.filter(r=>r.key===k).sort((a,b)=>b.timestamp-a.timestamp)[0];
        if(!last) return;
        const diff=(Date.now()-last.timestamp)/60000;
        if(diff>=mins){
          na[k]=Math.floor(diff);
          const targets = targetsRef.current;
          if(targets.length){
            const it = itemByKey(k);
            sendPush({
              to: targets,
              title: `${it.emoji} ${it.label}の時間です`,
              body: `前回から${Math.floor(diff/60)>0?`${Math.floor(diff/60)}時間`:""}${Math.floor(diff%60)}分たちました`,
              dedupeKey: `${k}:${last.timestamp}`,
              ttl: Math.max(600, mins*60),
            });
          }
        }
      });
      setAlerts(na);
    };
    check();
    const id=setInterval(check,60000);
    return()=>clearInterval(id);
  },[records,reminders]);

  const flash = (k) => { setJustDone(k); setTimeout(()=>setJustDone(null),1200); };

  const chooseOperator = (label) => {
    const prev = opRef.current;
    setOperator(label);
    localStorage.setItem(OP_SK, label);
    setOpModal(false);
    if(prev && prev!==label) addLog(label, "operator_change", null, { from: prev, to: label });
  };

  const addRecord = useCallback(async(key,extra={},ts=Date.now())=>{
    const op = opRef.current;
    const it = itemByKey(key);
    const rec = {id:Date.now()+Math.random(),key,timestamp:ts,operator:op,...extra};
    setRecords(prev=>[rec,...prev].slice(0,1000));
    flash(key);
    const recWithLabel = { ...rec, label: it.label };
    await upsertRecord(recWithLabel);
    gasPost({ action:"add", record:{ ...recWithLabel, unit:extra.unit||"" } });
    addLog(op, "add_record", rec.id, { label: it.label, ml: extra.ml ?? null, value: extra.value ?? null, unit: extra.unit ?? null, note: extra.note ?? null, timestamp: ts });
  },[]);

  const delRecord = async(id) => {
    const target = records.find(r=>r.id===id);
    setRecords(prev=>prev.filter(r=>r.id!==id));
    await deleteRecord(id);
    gasPost({ action:"delete", id });
    const it = target ? itemByKey(target.key) : null;
    addLog(opRef.current, "delete_record", id, target ? { label: it.label, ml: target.ml ?? null, value: target.value ?? null, unit: target.unit ?? null, note: target.note ?? null, timestamp: target.timestamp, recorded_by: target.operator ?? null } : null);
  };

  const handleTap = (item) => {
    if(item.key==="other") { setOtherModal(true); setOtherText(""); return; }
    if(item.key==="weaning") { setWeanRows([{ food:"", amount:"" }]); setWeanNote(""); setWeanModal(true); return; }
    if(item.key==="vaccine") {
      const d = new Date(); const p=(n)=>String(n).padStart(2,"0");
      setVacSel([]); setVacOther(""); setVacNote("");
      setVacDate(`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`);
      setVacModal(true); return;
    }
    if(item.key==="breastfeed") {
      if(bfTimer){ setBfSide(bfTimer.side); setBfModal("timer"); return; }
      setBfSide(null); setBfMin(10); setBfModal("side"); return;
    }
    if(item.hasMl) { setMlModal(item); return; }
    if(item.hasValue) {
      const d = new Date(); const p=(n)=>String(n).padStart(2,"0");
      setValModal(item); setValInput("");
      setValDate(`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`);
      return;
    }
    addRecord(item.key);
  };

  const confirmMl = (ml) => { addRecord(mlModal.key,{ml}); setMlModal(null); };

  // 離乳食：何をどれくらい
  const confirmWean = () => {
    const parts = weanRows
      .map(r=>({ food:r.food.trim(), amount:r.amount.trim() }))
      .filter(r=>r.food || r.amount)
      .map(r=> r.food && r.amount ? `${r.food} ${r.amount}` : (r.food || r.amount));
    let note = parts.join("、");
    if(weanNote.trim()) note = note ? `${note}\n${weanNote.trim()}` : weanNote.trim();
    addRecord("weaning", note ? { note } : {});
    setWeanModal(false);
  };
  const weanPickFood = (name) => {
    setWeanRows(prev=>{
      const i = prev.findIndex(r=>!r.food.trim());
      if(i>=0) return prev.map((r,j)=> j===i ? { ...r, food:name } : r);
      return [...prev, { food:name, amount:"" }];
    });
  };

  // 予防接種：複数選択
  const toggleVac = (name) => setVacSel(prev=> prev.includes(name) ? prev.filter(x=>x!==name) : [...prev, name]);
  const addVacOther = () => {
    const name = vacOther.trim();
    if(!name) return;
    setVacSel(prev=> prev.includes(name) ? prev : [...prev, name]);
    setVacOther("");
  };
  const confirmVac = () => {
    const names = [...vacSel];
    if(vacOther.trim() && !names.includes(vacOther.trim())) names.push(vacOther.trim());
    let note = names.join("、");
    if(vacNote.trim()) note = note ? `${note}\n${vacNote.trim()}` : vacNote.trim();
    let ts = Date.now();
    if(vacDate){
      const now = new Date();
      const d = new Date(`${vacDate}T00:00:00`);
      d.setHours(now.getHours(), now.getMinutes(), 0, 0);
      if(!isNaN(d.getTime())) ts = d.getTime();
    }
    addRecord("vaccine", note ? { note } : {}, ts);
    setVacModal(false);
  };

  // 引き継ぎメモ：過去ぶんをすべて見る
  const openAllMemos = async () => {
    setView("memos");
    setAllMemosLoading(true);
    setAllMemos(await loadAllMemos());
    setAllMemosLoading(false);
  };
  const toLocalInput = (ms) => {
    if(!ms) return "";
    const d = new Date(ms);
    const p = (n)=>String(n).padStart(2,"0");
    return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const ymdStr = (d)=>{ const p=(n)=>String(n).padStart(2,"0"); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; };
  const openMemNew = () => {
    setMemEdit(null);
    setMf({ on: ymdStr(new Date()), title:"", body:"" });
    setMemModal(true);
  };
  const openMemEdit = (m) => {
    setMemEdit(m);
    setMf({ on: m.happened_on || "", title: m.title || "", body: m.body || "" });
    setMemModal(true);
  };
  const saveMemory = async () => {
    const row = {
      id: memEdit ? memEdit.id : `mem_${Date.now()}`,
      happened_on: mf.on || null,
      title: mf.title.trim(),
      body: mf.body.trim(),
      operator: memEdit ? (memEdit.operator || opRef.current) : opRef.current,
    };
    if(!row.title && !row.body){ setMemModal(false); return; }
    setMemModal(false);
    await upsertMemory(row);
    setMemories(await loadMemories());
    addLog(opRef.current, memEdit?"memory_update":"memory_add", row.id, { title: row.title, on: row.happened_on });
  };
  const delMemory = async (m) => {
    if(!confirm(`「${m.title||"思い出"}」を削除しますか？`)) return;
    setMemories(prev=>prev.filter(x=>x.id!==m.id));
    await deleteMemoryDb(m.id);
    setMemories(await loadMemories());
    addLog(opRef.current, "memory_delete", m.id, { title: m.title });
  };

  const openPlanNew = () => {
    setPlanEdit(null);
    setPf({ title:"", when:"", place:"", items:"", note:"", owner:"家族" });
    setPlanModal(true);
  };
  const openPlanEdit = (p) => {
    setPlanEdit(p);
    setPf({ title:p.title||"", when:toLocalInput(p.start_at), place:p.place||"", items:p.items||"", note:p.note||"", owner:p.owner||"家族" });
    setPlanModal(true);
  };
  const savePlan = async () => {
    const row = {
      id: planEdit ? planEdit.id : `plan_${Date.now()}`,
      title: pf.title.trim(),
      start_at: pf.when ? new Date(pf.when).getTime() : null,
      place: pf.place.trim(), items: pf.items.trim(), note: pf.note.trim(),
      owner: pf.owner || "家族",
      operator: planEdit ? (planEdit.operator || opRef.current) : opRef.current,
    };
    if(!row.title && !row.start_at && !row.place && !row.items && !row.note){ setPlanModal(false); return; }
    setPlans(prev=>{
      const others = prev.filter(x=>x.id!==row.id);
      return [...others, row].sort((a,b)=>(a.start_at||Infinity)-(b.start_at||Infinity));
    });
    setPlanModal(false);
    await upsertPlan(row);
    setPlans(await loadPlans());
    addLog(opRef.current, planEdit?"plan_update":"plan_add", row.id, { title: row.title, start_at: row.start_at });
  };
  const delPlan = async (p) => {
    if(!confirm(`「${p.title||"予定"}」を削除しますか？`)) return;
    setPlans(prev=>prev.filter(x=>x.id!==p.id));
    await deletePlanDb(p.id);
    setPlans(await loadPlans());
    addLog(opRef.current, "plan_delete", p.id, { title: p.title });
  };

  const startBfTimer = (side) => { setBfTimer({ side, start: Date.now() }); };
  const stopBfTimer = () => {
    if(!bfTimer) return;
    const ms = Date.now() - bfTimer.start;
    const mins = Math.max(1, Math.round(ms/60000));
    addRecord("breastfeed", { value: String(mins), unit: "分", note: `${bfTimer.side}` }, bfTimer.start);
    setBfTimer(null);
    setBfModal(null); setBfSide(null);
  };
  const cancelBfTimer = () => { setBfTimer(null); setBfModal(null); setBfSide(null); };

  const confirmBf = () => {
    let ts = Date.now();
    if(bfStartInput){
      const t = new Date(bfStartInput).getTime();
      if(!isNaN(t)) ts = t;
    }
    addRecord("breastfeed", { value: String(bfMin), unit: "分", note: `${bfSide}` }, ts);
    setBfModal(null); setBfSide(null); setBfMin(10); setBfStartInput("");
  };
  const confirmVal = () => {
    if(!valInput) { setValModal(null); return; }
    let ts = Date.now();
    if(valModal.hasDate && valDate){
      const now = new Date();
      const d = new Date(`${valDate}T00:00:00`);
      d.setHours(now.getHours(), now.getMinutes(), 0, 0);
      if(!isNaN(d.getTime())) ts = d.getTime();
    }
    addRecord(valModal.key,{value:valInput,unit:valModal.unit},ts);
    setValModal(null); setValInput(""); setValDate("");
  };

  const startSleep = async(ts=Date.now()) => {
    if(isSleeping) return;
    const op = opRef.current;
    const s = {id:Date.now(),start:ts,end:null,operator:op};
    setSleep(prev=>[s,...prev]);
    flash("sleep");
    await upsertSleep(s);
    gasPost({ action:"addSleep", session:s });
    addLog(op, "sleep_start", s.id, { start: ts });
  };
  const endSleep = async(ts=Date.now()) => {
    if(!isSleeping) return;
    const op = opRef.current;
    const updated = {...isSleeping, end:ts};
    setSleep(prev=>prev.map(s=>!s.end?updated:s));
    flash("wake");
    await upsertSleep(updated);
    gasPost({ action:"updateSleep", session:updated });
    addLog(op, "sleep_end", updated.id, { start: updated.start, end: ts, duration_min: Math.round((ts-updated.start)/60000) });
  };
  const delSleep = async(id) => {
    const target = sleep.find(s=>s.id===id);
    setSleep(prev=>prev.filter(s=>s.id!==id));
    await deleteSleepDb(id);
    gasPost({ action:"deleteSleep", id });
    addLog(opRef.current, "delete_sleep", id, target ? { start: target.start, end: target.end, recorded_by: target.operator ?? null } : null);
  };
  const addSleepManual=async()=>{
    if(!smStart) return;
    const op = opRef.current;
    const s = {id:Date.now(),start:new Date(smStart).getTime(),end:smEnd?new Date(smEnd).getTime():null,operator:op};
    setSleep(prev=>[s,...prev]);
    setSleepManual(false); setSmStart(""); setSmEnd("");
    await upsertSleep(s);
    gasPost({ action:"addSleep", session:s });
    addLog(op, "sleep_manual", s.id, { start: s.start, end: s.end });
  };
  const submitManual=()=>{
    if(!manualKey||!manualTime) return;
    const ts=new Date(manualTime).getTime();
    const extra={};
    if(manualMl!=null) extra.ml=manualMl;
    if(manualVal) extra.value=manualVal;
    if(manualNote) extra.note=manualNote;
    addRecord(manualKey,extra,ts);
    setManualOpen(false); setManualKey(null); setManualTime(""); setManualMl(null); setManualVal(""); setManualNote("");
  };

  const startMemoEdit = () => {
    setMemoInput("");
    setMemoFrom(opRef.current);
    setMemoTo(memo.to_op && memo.to_op!==opRef.current ? memo.to_op : null);
    setMemoImgs([]);
    setMemoEditing("who");
  };
  const saveMemo = async() => {
    const op = opRef.current;
    const content = memoInput.trim();
    if(!content && memoImgs.length===0){ setMemoEditing(false); return; }
    setMemoSaving(true);
    const now = new Date().toISOString();
    const row = { id:`memo_${Date.now()}`, content, operator: op, updated_at: now, from_op: memoFrom, to_op: memoTo, images: memoImgs };
    await saveMemoDb(row);
    setMemos(prev=>[row,...prev].slice(0,3));
    setMemoEditing(false);
    setMemoSaving(false);
    setMemoImgs([]);
    addLog(op, "memo_update", "family", { content, from: memoFrom, to: memoTo, images: memoImgs.length });
  };

  const addMemoImages = async (files) => {
    const list = Array.from(files||[]).filter(f=>f.type.startsWith("image/"));
    if(!list.length) return;
    if(memoImgs.length + list.length > 6){ alert("画像は6枚までです"); return; }
    setImgUploading(true);
    try {
      for(const f of list){
        const url = await uploadMemoImage(f);
        setMemoImgs(prev=>[...prev, url]);
      }
    } catch(e){
      alert("画像を追加できませんでした\n" + (e&&e.message?e.message:e));
    } finally {
      setImgUploading(false);
      if(memoFileRef.current) memoFileRef.current.value = "";
    }
  };
  const removeMemoImage = (url) => {
    setMemoImgs(prev=>prev.filter(u=>u!==url));
    deleteMemoImage(url);
  };

  const askDel = (item) => {
    const when = `${fmtDate(item.timestamp)} ${fmt(item.timestamp)}`;
    if(item.itemType==="sleep_start"){
      setDelAsk({ kind:"sleep", id:item.sessionId, emoji:"😴", text:"就寝（起床の記録も一緒に消えます）", when });
      return;
    }
    const it = itemByKey(item.key);
    const extra = item.ml!=null ? ` ${item.ml}ml` : item.value!=null ? ` ${item.value}${item.unit||""}` : "";
    setDelAsk({ kind:"record", id:item.id, emoji:it.emoji, text:`${it.label}${extra}`, when });
  };
  const confirmDel = () => {
    const d = delAsk;
    setDelAsk(null);
    if(!d) return;
    if(d.kind==="sleep") delSleep(d.id); else delRecord(d.id);
  };

  const delMemo = async(m) => {
    if(!confirm("このメモを削除しますか？")) return;
    setMemos(prev=>prev.filter(x=>x.id!==m.id));
    setAllMemos(prev=>prev.filter(x=>x.id!==m.id));
    await deleteMemoDb(m.id);
    (m.images||[]).forEach(u=>deleteMemoImage(u));
    setMemos(await loadMemos());
    addLog(opRef.current, "memo_delete", String(m.id), { content: m.content, from: m.from_op, to: m.to_op });
  };

  const clearRecords = async() => {
    if(!confirm("記録をすべて削除？（全端末から消えます）")) return;
    setRecords([]);
    await sbFetch("records?user_id=eq.family", { method:"DELETE" });
    const left = await loadRecords(); setRecords(mapRecs(left));
    if(left.length>0) alert(`削除できなかった記録が${left.length}件あります`);
    addLog(opRef.current, "clear_records", null, null);
  };
  const clearSleep = async() => {
    if(!confirm("睡眠記録をすべて削除？（全端末から消えます）")) return;
    setSleep([]);
    await sbFetch("sleep_sessions?user_id=eq.family", { method:"DELETE" });
    const left = await loadSleep(); setSleep(left);
    if(left.length>0) alert(`削除できなかった睡眠記録が${left.length}件あります`);
    addLog(opRef.current, "clear_sleep", null, null);
  };

  const todayCount = (key)=>records.filter(r=>r.key===key&&new Date(r.timestamp).toDateString()===todayStr()).length;
  const lastOf     = (key)=>records.find(r=>r.key===key);
  const lastFeedTs = records.reduce((m,r)=>(r.key==="breastfeed"||r.key==="pumped")&&r.timestamp>m?r.timestamp:m, 0);
  const feedSince = lastFeedTs ? timeSince(lastFeedTs) : null;
  const todayPumpedMl = records.filter(r=>r.key==="pumped"&&new Date(r.timestamp).toDateString()===todayStr()).reduce((a,r)=>a+(r.ml||0),0);
  const lastWeight = (()=>{
    const r = records.filter(x=>x.key==="weight").sort((a,b)=>b.timestamp-a.timestamp)[0];
    if(!r) return null;
    const v = parseFloat(r.value);
    if(isNaN(v)) return null;
    const d = new Date(r.timestamp);
    return { g: r.unit==="kg" ? Math.round(v*1000) : Math.round(v), date:`${d.getMonth()+1}/${d.getDate()}` };
  })();
  const todayBfMin = records.filter(r=>r.key==="breastfeed"&&new Date(r.timestamp).toDateString()===todayStr()).reduce((a,r)=>a+(parseFloat(r.value)||0),0);
  const todaySleepMs=sleep.filter(s=>s.end&&new Date(s.start).toDateString()===todayStr()).reduce((a,s)=>a+(s.end-s.start),0);

  const allItems=[
    ...records.map(r=>({...r,itemType:"record"})),
    ...sleep.flatMap(s=>{
      const arr=[{id:s.id+"_s",itemType:"sleep_start",timestamp:s.start,sessionId:s.id,operator:s.operator}];
      if(s.end) arr.push({id:s.id+"_e",itemType:"sleep_end",timestamp:s.end,sessionId:s.id,duration:s.end-s.start,operator:s.operator});
      return arr;
    }),
  ].sort((a,b)=>b.timestamp-a.timestamp);
  const groupedAll=groupByDate(allItems);
  const SLEEP_C="#7C6FCD";
  const curOp = opByLabel(operator);

  const ovl = wide ? {...st.overlay, alignItems:"center"} : st.overlay;
  const mdl = wide ? {...st.modal, borderRadius:24, maxWidth:560, maxHeight:"80vh", padding:28, boxShadow:"0 16px 48px rgba(0,0,0,.3)"} : st.modal;
  const mTitle = wide ? {...st.modalTitle, fontSize:26} : st.modalTitle;
  const OpTag = ({ label }) => {
    if(!label) return null;
    const o = opByLabel(label);
    return <span style={{...st.opTag, background:o.color, fontSize:wide?13:10, padding:wide?"3px 10px":"1px 7px"}}>{o.emoji} {o.label}</span>;
  };

  if(loading) return(
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:"#F4FAFE",flexDirection:"column",gap:12,fontFamily:"'Zen Maru Gothic','Hiragino Maru Gothic ProN',sans-serif"}}>
      <div style={{fontSize:56}}>🐥</div>
      <div style={{fontSize:16,color:"#888"}}>データを読み込み中...</div>
    </div>
  );

  if(connError) return(
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:"#F4FAFE",flexDirection:"column",gap:14,padding:24,textAlign:"center",fontFamily:"'Zen Maru Gothic','Hiragino Maru Gothic ProN',sans-serif",color:"#3A4A55"}}>
      <div style={{fontSize:56}}>😵</div>
      <div style={{fontSize:19,fontWeight:900}}>サーバーにつながりません</div>
      <div style={{fontSize:14,color:"#7A8A95",lineHeight:1.8,maxWidth:420}}>
        電波を確認しても直らないときは、<br/>Supabaseが一時停止している可能性があります。<br/>
        パソコンでSupabaseを開き「Resume project」を押すと復旧します。
      </div>
      <button onClick={()=>setRetryTick(t=>t+1)}
        style={{background:"#3E8FC7",color:"white",border:"none",borderRadius:14,padding:"14px 32px",fontSize:16,fontWeight:900,cursor:"pointer",boxShadow:"0 3px 0 rgba(0,0,0,.12)",fontFamily:"inherit"}}>
        🔄 もう一度ためす
      </button>
    </div>
  );

  // 操作者選択モーダル（初回 or 切り替え）
  const showOpModal = !operator || opModal;

  return (
    <div style={{...st.app,zoom}}>
      {Object.keys(alerts).length>0&&(
        <div style={st.alertBar}>
          {Object.entries(alerts).map(([k,m])=>{
            const it=itemByKey(k);
            return <span key={k} style={st.alertItem}>{it.emoji} {it.label}から{m}分</span>;
          })}
        </div>
      )}
      <header style={st.header}>
        <div style={{...st.headerIn,maxWidth:wide?"none":520,padding:wide?"20px 28px":"10px 12px",
          ...(wide?{}:{flexDirection:"column",alignItems:"stretch",gap:8})}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}>
            <span style={{...st.logo,fontSize:wide?34:21,whiteSpace:"nowrap",flexShrink:0,fontFamily:"'Hiragino Maru Gothic ProN','Hiragino Sans','Noto Sans JP',sans-serif"}}>🐥 千隼くん{(()=>{ const a=ageInfo(); return a&&(
              <span style={{display:"inline-flex",flexDirection:"column",alignItems:"center",lineHeight:1.15,marginLeft:wide?14:7,marginRight:wide?8:4,padding:wide?"5px 18px":"4px 12px",borderRadius:wide?18:999,background:"white",color:"#2779B5",textShadow:"none",boxShadow:"0 2px 0 rgba(40,100,150,.25)",fontSize:wide?26:18,fontWeight:900,verticalAlign:"middle",letterSpacing:0}}>
                <span>+{a.day}日目</span>
                {wide&&<span style={{fontSize:13,fontWeight:800,color:"#6FA9D2"}}>{a.months}ヶ月{a.days}日</span>}
              </span>
            ); })()} <span style={{fontSize:wide?12:10,color:"rgba(255,255,255,.75)",fontWeight:500}}>{APP_VERSION}</span></span>
            {wide?(
              <div style={{display:"flex",alignItems:"center",gap:14}}>
                <nav style={{...st.nav,padding:4}}>
                  {[["home","🍼 記録"],["plans","📅 予定"],["firsts","⭐ 初めてログ"],["history","📖 履歴"],["summary","📈 グラフ"],["settings","⚙️ 設定"]].map(([v,l])=>(
                    <button key={v} onClick={()=>setView(v)} style={{...st.navBtn,fontSize:19,padding:"11px 20px",...(view===v?st.navActive:{})}}>{l}</button>
                  ))}
                </nav>
                <button onClick={()=>setOpModal(true)} title="操作者を切り替え"
                  style={{...st.opBtn, background:"white", borderColor:"white", color:curOp.color, fontSize:19, padding:"11px 20px"}}>
                  {curOp.emoji} {curOp.label}
                </button>
              </div>
            ):(
              <button onClick={()=>setOpModal(true)} title="操作者を切り替え"
                style={{...st.opBtn, background:"white", borderColor:"white", color:curOp.color, fontSize:13, padding:"7px 13px", flexShrink:0}}>
                {curOp.emoji} {curOp.label}
              </button>
            )}
          </div>
          {!wide&&(
            <nav style={{...st.nav,padding:3,width:"100%"}}>
              {[["home","🍼 記録"],["plans","📅 予定"],["firsts","⭐ 初めてログ"],["history","📖 履歴"],["summary","📈 グラフ"],["settings","⚙️ 設定"]].map(([v,l])=>(
                <button key={v} onClick={()=>setView(v)} style={{...st.navBtn,flex:1,fontSize:13,padding:"8px 4px",textAlign:"center",...(view===v?st.navActive:{})}}>{l}</button>
              ))}
            </nav>
          )}
        </div>
      </header>
      {bfTimer&&(
        <div style={{position:"sticky",top:wide?86:96,zIndex:19,margin:wide?"12px 20px 0":"10px 14px 0",
          background:"#FFEBF0",border:"2.5px solid #F08080",borderRadius:16,padding:wide?"12px 18px":"10px 12px",
          display:"flex",alignItems:"center",gap:10,boxShadow:"0 4px 14px rgba(240,128,128,.2)"}}>
          <span style={{fontSize:wide?26:22}}>🤱</span>
          <div style={{display:"flex",flexDirection:"column",lineHeight:1.25}}>
            <span style={{fontSize:wide?13:11,fontWeight:800,color:"#C05A70"}}>母乳（{bfTimer.side}）計測中</span>
            <span style={{fontSize:wide?24:19,fontWeight:900,color:"#E2688F",fontVariantNumeric:"tabular-nums"}}>{fmtClock(Date.now()-bfTimer.start)}</span>
          </div>
          <button onClick={stopBfTimer}
            style={{marginLeft:"auto",border:"none",background:"#E2688F",color:"white",borderRadius:12,
              padding:wide?"12px 22px":"10px 16px",fontSize:wide?16:14,fontWeight:900,cursor:"pointer",
              boxShadow:"0 3px 0 rgba(0,0,0,.12)",fontFamily:"inherit",whiteSpace:"nowrap"}}>
            ■ 終了
          </button>
        </div>
      )}
      <main style={{...st.main,maxWidth:wide?"none":520,padding:wide?"20px 20px":14,width:"100%",boxSizing:"border-box"}}>
        {view==="home"&&(
          <div style={wide?st.homeWide:st.section}>
          <div style={{...st.section,...(wide?{order:2,gap:16,position:"sticky",top:HEADER_H+6,height:rightH,overflow:"hidden"}:{})}}>
            {/* 引き継ぎメモ */}
            <div style={{...st.memoCard,padding:wide?24:14,gap:wide?14:8,borderWidth:wide?2.5:1.5,order:2,...(wide?{flex:1,minHeight:0,overflowY:"auto",boxSizing:"border-box"}:{})}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <span style={{fontSize:wide?26:13,fontWeight:800,color:"#8A6D1F"}}>📝 引き継ぎメモ</span>
                {!memoEditing&&<button onClick={startMemoEdit} style={{...st.memoEditBtn,fontSize:wide?16:12,padding:wide?"10px 22px":"4px 12px",background:"#8A6D1F",color:"white",borderColor:"#8A6D1F"}}>＋ 新しく書く</button>}
              </div>
              {memoEditing==="who"&&(
                <>
                  <div style={{fontSize:wide?15:12,fontWeight:700,color:"#8A6D1F"}}>だれから</div>
                  <div style={st.whoGrid}>
                    {OPERATORS.map(o=>(
                      <button key={o.label} onClick={()=>setMemoFrom(o.label)}
                        style={{...st.whoBtn,borderColor:o.color,background:memoFrom===o.label?o.color:"white",color:memoFrom===o.label?"white":o.color,fontSize:wide?15:12}}>
                        {o.emoji} {o.label}
                      </button>
                    ))}
                  </div>
                  <div style={{fontSize:wide?15:12,fontWeight:700,color:"#8A6D1F"}}>だれへ</div>
                  <div style={st.whoGrid}>
                    {OPERATORS.map(o=>(
                      <button key={o.label} onClick={()=>setMemoTo(o.label)}
                        style={{...st.whoBtn,borderColor:o.color,background:memoTo===o.label?o.color:"white",color:memoTo===o.label?"white":o.color,fontSize:wide?15:12}}>
                        {o.emoji} {o.label}
                      </button>
                    ))}
                  </div>
                  <div style={{display:"flex",gap:8}}>
                    <button onClick={()=>setMemoEditing("write")} disabled={!memoFrom||!memoTo} style={{...st.submitBtn,flex:1,background:"#8A6D1F",padding:wide?14:10,fontSize:wide?17:15,opacity:(!memoFrom||!memoTo)?.4:1}}>次へ：内容を書く →</button>
                    <button onClick={()=>setMemoEditing(false)} style={{...st.cancelBtn,marginTop:0,padding:wide?14:10}}>キャンセル</button>
                  </div>
                </>
              )}
              {memoEditing==="write"&&(
                <>
                  <div style={{fontSize:wide?16:13,fontWeight:700,color:"#555",display:"flex",alignItems:"center",gap:8}}>
                    <OpTag label={memoFrom}/> → <OpTag label={memoTo}/>
                    <button onClick={()=>setMemoEditing("who")} style={{...st.memoEditBtn,marginLeft:"auto"}}>変更</button>
                  </div>
                  <textarea value={memoInput} onChange={e=>setMemoInput(e.target.value)} rows={wide?10:6}
                    placeholder={`${memoTo}へ\n例：17時にミルク120ml済み\nうんち少なめ、機嫌よし\n次は20時ごろミルク`}
                    style={{...st.input,resize:"vertical",fontSize:wide?17:15,lineHeight:1.6}} autoFocus/>
                  <input ref={memoFileRef} type="file" accept="image/*" multiple
                    onChange={e=>addMemoImages(e.target.files)} style={{display:"none"}}/>
                  <button onClick={()=>memoFileRef.current&&memoFileRef.current.click()} disabled={imgUploading}
                    style={{...st.memoEditBtn,alignSelf:"flex-start",fontSize:wide?15:13,padding:wide?"10px 20px":"8px 16px",
                      opacity:imgUploading?.5:1}}>
                    {imgUploading?"アップロード中...":"📷 画像を追加"}
                  </button>
                  {memoImgs.length>0&&(
                    <div style={{display:"grid",gridTemplateColumns:wide?"repeat(4,1fr)":"repeat(3,1fr)",gap:8}}>
                      {memoImgs.map(u=>(
                        <div key={u} style={{position:"relative"}}>
                          <img src={u} alt="" style={{width:"100%",aspectRatio:"1",objectFit:"cover",borderRadius:12,display:"block",border:"2px solid #EADFC4"}}/>
                          <button onClick={()=>removeMemoImage(u)}
                            style={{position:"absolute",top:-6,right:-6,width:26,height:26,borderRadius:"50%",border:"none",
                              background:"#E74C3C",color:"white",fontSize:15,fontWeight:900,cursor:"pointer",lineHeight:1,
                              boxShadow:"0 2px 6px rgba(0,0,0,.25)"}}>×</button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{display:"flex",gap:8}}>
                    <button onClick={saveMemo} disabled={memoSaving||imgUploading} style={{...st.submitBtn,flex:1,background:"#8A6D1F",padding:wide?14:10,fontSize:wide?17:15,opacity:(memoSaving||imgUploading)?.6:1}}>{memoSaving?"保存中...":"保存する"}</button>
                    <button onClick={()=>setMemoEditing(false)} style={{...st.cancelBtn,marginTop:0,padding:wide?14:10}}>キャンセル</button>
                  </div>
                </>
              )}
              {!memoEditing&&memos.length===0&&(
                <div style={{fontSize:wide?20:14,color:"#AAA",padding:wide?"24px 0":"8px 0",textAlign:wide?"center":"left"}}>まだメモはありません。「新しく書く」から次の担当者への申し送りを残せます。</div>
              )}
              {!memoEditing&&memos.map((m,i)=>(
                <div key={m.id} style={{background:i===0?"white":"rgba(255,255,255,.55)",border:i===0?"2px solid #E8C860":"1px solid #EEDFA8",borderRadius:14,padding:wide?(i===0?20:14):12,display:"flex",flexDirection:"column",gap:8,opacity:i===0?1:.85}}>
                  <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                    {i===0&&<span style={{fontSize:wide?12:10,fontWeight:700,color:"white",background:"#E8A030",borderRadius:8,padding:"2px 8px"}}>最新</span>}
                    <OpTag label={m.from_op}/> <span style={{color:"#999"}}>→</span> <OpTag label={m.to_op}/>
                    <span style={{marginLeft:"auto",fontSize:wide?14:11,color:"#888",fontWeight:600}}>{fmtDateTime(m.updated_at)}</span>
                    <button onClick={()=>delMemo(m)} title="このメモを削除"
                      style={{border:"none",background:"transparent",color:"#C9B489",cursor:"pointer",
                        fontSize:wide?22:18,lineHeight:1,padding:"2px 4px",fontWeight:700}}>×</button>
                  </div>
                  {m.content&&<div style={{fontSize:wide?(i===0?20:16):(i===0?15:13),lineHeight:1.7,whiteSpace:"pre-wrap",color:"#2D2D2D"}}>{m.content}</div>}
                  {Array.isArray(m.images)&&m.images.length>0&&(
                    <div style={{display:"grid",gridTemplateColumns:m.images.length===1?"1fr":(wide?"repeat(3,1fr)":"repeat(2,1fr)"),gap:8}}>
                      {m.images.map(u=>(
                        <img key={u} src={u} alt="" onClick={()=>setLightbox(u)} loading="lazy"
                          style={{width:"100%",aspectRatio:m.images.length===1?"auto":"1",maxHeight:m.images.length===1?(wide?360:240):"none",
                            objectFit:m.images.length===1?"contain":"cover",borderRadius:12,display:"block",cursor:"zoom-in",
                            background:"#F7F1E0",border:"1.5px solid #EADFC4"}}/>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {!memoEditing&&memos.length>0&&(
                <button onClick={openAllMemos}
                  style={{...st.memoEditBtn,alignSelf:"center",fontSize:wide?15:13,padding:wide?"10px 24px":"8px 18px"}}>
                  過去のメモをすべて見る →
                </button>
              )}
            </div>
            <div style={wide?{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16,alignItems:"stretch",flexShrink:0,order:1}:{display:"flex",flexDirection:"column",gap:14,order:1}}>
            {/* 今日のまとめ */}
            <div style={{background:"white",border:"1px solid #EBEBEB",borderRadius:wide?20:14,padding:wide?20:12,display:"flex",flexDirection:"column",gap:wide?12:8}}>
              <div style={{fontSize:wide?18:13,fontWeight:800,color:"#555"}}>📊 今日のまとめ</div>
              <div style={{display:"grid",gridTemplateColumns:wide?"repeat(2,1fr)":"repeat(3,1fr)",gap:wide?10:6,flex:1}}>
                {[
                  {label:"母乳",value:todayBfMin>0?`${todayCount("breastfeed")}回・${todayBfMin}分`:`${todayCount("breastfeed")}回`,sub:feedSince||"–",color:"#F08080",emoji:"🤱"},
                  {label:"搾母乳",value:`${todayPumpedMl}ml・${todayCount("pumped")}回`,sub:feedSince||"–",color:"#F2A03D",emoji:"🥛"},
                  {label:"体重",value:lastWeight?`${lastWeight.g.toLocaleString()}g`:"–",sub:lastWeight?`${lastWeight.date} 測定`:"未記録",color:"#3FA982",emoji:"⚖️"},
                  {label:"おしっこ",value:`${todayCount("pee")+todayCount("pee_poo")}回`,sub:lastOf("pee")||lastOf("pee_poo")?timeSince(Math.max(lastOf("pee")?.timestamp||0,lastOf("pee_poo")?.timestamp||0)):"–",color:"#4ECDC4",emoji:"💧"},
                  {label:"うんち",value:`${todayCount("poo")+todayCount("pee_poo")}回`,sub:lastOf("poo")||lastOf("pee_poo")?timeSince(Math.max(lastOf("poo")?.timestamp||0,lastOf("pee_poo")?.timestamp||0)):"–",color:"#C8A870",emoji:"💩"},
                  {label:"体温",value:lastOf("temp")?`${lastOf("temp").value}℃`:"–",sub:lastOf("temp")?timeSince(lastOf("temp").timestamp):"未計測",color:"#FF8C8C",emoji:"🌡️"},
                ].map(c=>(
                  <div key={c.label} style={{borderRadius:16,padding:wide?"8px 6px":"8px 6px",display:"flex",flexDirection:"column",alignItems:"center",gap:2,background:c.color+"22"}}>
                    <span style={{fontSize:wide?13:10,color:"#777",fontWeight:600}}>{c.emoji} {c.label}</span>
                    <span style={{fontSize:wide?20:16,fontWeight:800,color:c.color}}>{c.value}</span>
                    <span style={{fontSize:wide?12:9,color:"#AAA"}}>{c.sub}</span>
                  </div>
                ))}
              </div>
            </div>
            <div style={{...st.sleepCard,border:"none",background:"linear-gradient(160deg,#EDE9FF,#DCD6FF)",padding:wide?22:16,justifyContent:"space-between"}}>
              <div style={{...st.sleepTop,...(wide?{flexDirection:"column",alignItems:"center",textAlign:"center",gap:8,flex:1,justifyContent:"center"}:{})}}>
                <span style={{fontSize:wide?54:30}}>{isSleeping?"😴":"☀️"}</span>
                <div style={{display:"flex",flexDirection:"column",gap:3,alignItems:wide?"center":"flex-start"}}>
                  <span style={{fontSize:wide?16:13,fontWeight:600,color:"#555"}}>睡眠</span>
                  <span style={{fontSize:wide?22:15,fontWeight:700,color:isSleeping?SLEEP_C:"#444"}}>
                    {isSleeping?`就寝中 · ${fmtDur(Date.now()-isSleeping.start)} 経過`:`今日 ${todaySleepMs>0?fmtDur(todaySleepMs):"0分"}`}
                  </span>
                </div>
              </div>
              <div style={{...st.sleepBtns,...(wide?{gridTemplateColumns:"1fr",gap:10}:{})}}>
                <button onClick={()=>startSleep()} disabled={!!isSleeping}
                  style={{...st.sleepBtn,padding:wide?14:12,fontSize:wide?18:14,background:!isSleeping?SLEEP_C:"#CCC",opacity:isSleeping?.45:1}}>😴 寝た</button>
                <button onClick={()=>endSleep()} disabled={!isSleeping}
                  style={{...st.sleepBtn,padding:wide?14:12,fontSize:wide?18:14,background:isSleeping?"#F4A261":"#CCC",opacity:!isSleeping?.45:1}}>☀️ 起きた</button>
              </div>
            </div>
            </div>
          </div>
          <div style={{...st.section,...(wide?{order:1}:{})}}>
            {Object.entries(CATS).map(([catKey,cat])=>(
              <div key={catKey} style={{...st.catBlock,padding:wide?"0 0 20px":"0 0 12px",borderRadius:wide?26:18,background:"white",overflow:"hidden"}}>
                <div style={{display:"flex",alignItems:"center",gap:10,background:cat.bg,color:cat.color,padding:wide?"12px 20px":"9px 14px",borderBottom:`3px solid ${cat.color}`}}>
                  <span style={{fontSize:wide?26:18}}>{cat.icon}</span>
                  <span style={{fontSize:wide?20:14,fontWeight:900,letterSpacing:1}}>{cat.label}</span>
                </div>
                <div style={{padding:wide?"0 20px":"0 12px"}}>
                <div style={{...st.catGrid,gridTemplateColumns:wide?"repeat(4,minmax(0,1fr))":"repeat(4,1fr)",gap:wide?14:8,marginTop:wide?16:10}}>
                  {cat.items.map((item)=>{
                    const done=justDone===item.key;
                    return (
                      <button key={item.key} onClick={()=>handleTap(item)}
                        style={{...st.itemBtn,padding:wide?"20px 8px":"12px 4px",borderWidth:0,borderRadius:wide?22:16,background:done?item.color:item.color+"22",
                          color:done?"white":"#5A4A4A",transform:done?"scale(0.94)":"scale(1)",boxShadow:done?"none":"0 2px 0 "+item.color+"66"}}>
                        <span style={{fontSize:wide?46:24,lineHeight:1}}>{item.emoji}</span>
                        <span style={{fontSize:wide?22:12,fontWeight:900,marginTop:wide?8:3}}>{item.label}</span>
                        {item.key==="milk"&&<span style={{fontSize:wide?16:9,opacity:.7,fontWeight:600}}>ml選択</span>}
                        {item.key!=="milk"&&(
                          item.key==="breastfeed"&&bfTimer
                            ? <span style={{fontSize:wide?16:10,fontWeight:900,color:done?"white":"#E2688F"}}>⏱ {fmtClock(Date.now()-bfTimer.start)}</span>
                            : (item.key==="breastfeed"||item.key==="pumped")
                              ? <span style={{fontSize:wide?16:9,opacity:.6,fontWeight:600}}>{feedSince||"未記録"}</span>
                              : <span style={{fontSize:wide?16:9,opacity:.6,fontWeight:600}}>{lastOf(item.key)?timeSince(lastOf(item.key).timestamp):"未記録"}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                </div>
              </div>
            ))}
            <button onClick={()=>setManualOpen(v=>!v)} style={{...st.manualToggle,fontSize:wide?16:13,padding:wide?14:10}}>✏️ 時刻を指定して記録</button>
            {manualOpen&&(
              <div style={st.manualCard}>
                <p style={{margin:0,fontSize:13,color:"#888"}}>項目を選んで時刻を入力</p>
                <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                  {ALL_ITEMS.map(it=>(
                    <button key={it.key} onClick={()=>setManualKey(it.key)}
                      style={{...st.chipBtn,...(manualKey===it.key?{background:it.color,color:"white",borderColor:it.color}:{})}}>
                      {it.emoji} {it.label}
                    </button>
                  ))}
                </div>
                <input type="datetime-local" value={manualTime} onChange={e=>setManualTime(e.target.value)} style={st.input}/>
                {manualKey&&itemByKey(manualKey).hasMl&&(
                  <select value={manualMl??""} onChange={e=>setManualMl(Number(e.target.value))} style={st.input}>
                    <option value="">ml選択</option>
                    {ML_OPTIONS.map(m=><option key={m} value={m}>{m}ml</option>)}
                  </select>
                )}
                {manualKey&&itemByKey(manualKey).hasValue&&(
                  <input type="number" placeholder={itemByKey(manualKey).placeholder}
                    value={manualVal} onChange={e=>setManualVal(e.target.value)} style={st.input}/>
                )}
                <input placeholder="メモ（任意）" value={manualNote} onChange={e=>setManualNote(e.target.value)} style={st.input}/>
                <button onClick={submitManual} style={st.submitBtn} disabled={!manualKey||!manualTime}>記録する</button>
              </div>
            )}
            <button onClick={()=>setSleepManual(v=>!v)} style={{...st.manualToggle,fontSize:wide?16:13,padding:wide?14:10}}>✏️ 睡眠を時刻指定で記録</button>
            {sleepManual&&(
              <div style={st.manualCard}>
                <label style={st.inputLabel}>😴 寝た時刻（必須）</label>
                <input type="datetime-local" value={smStart} onChange={e=>setSmStart(e.target.value)} style={st.input}/>
                <label style={st.inputLabel}>☀️ 起きた時刻（任意）</label>
                <input type="datetime-local" value={smEnd} onChange={e=>setSmEnd(e.target.value)} style={st.input}/>
                <button onClick={addSleepManual} style={{...st.submitBtn,background:SLEEP_C}} disabled={!smStart}>記録する</button>
              </div>
            )}
            {/* 直近の記録 */}
            <div style={{background:"white",border:"1px solid #EBEBEB",borderRadius:wide?20:14,padding:wide?20:12,display:"flex",flexDirection:"column",gap:wide?10:6}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <span style={{fontSize:wide?18:13,fontWeight:800,color:"#555"}}>🕒 直近の記録</span>
                <button onClick={()=>setView("history")} style={{...st.memoEditBtn,fontSize:wide?14:11}}>すべて見る →</button>
              </div>
              {allItems.length===0&&<span style={{fontSize:13,color:"#AAA"}}>まだ記録がありません</span>}
              {allItems.slice(0,wide?8:4).map(item=>{
                const isS=item.itemType==="sleep_start", isE=item.itemType==="sleep_end";
                const it=isS?{emoji:"😴",label:"就寝",color:SLEEP_C}:isE?{emoji:"☀️",label:"起床",color:"#F4A261"}:itemByKey(item.key);
                return (
                  <div key={item.id} style={{display:"flex",alignItems:"center",gap:10,padding:wide?"8px 10px":"6px 8px",borderLeft:`4px solid ${it.color}`,background:"#F4FAFE",borderRadius:8}}>
                    <span style={{fontSize:wide?22:16}}>{it.emoji}</span>
                    <span style={{fontSize:wide?16:13,fontWeight:700,flex:1}}>
                      {it.label}
                      {item.ml!=null&&<span style={st.badge}>{item.ml}ml</span>}
                      {item.value!=null&&<span style={st.badge}>{item.value}{item.unit}</span>}
                      {isE&&<span style={st.badge}>{fmtDur(item.duration)}</span>}
                    </span>
                    <OpTag label={item.operator}/>
                    <span style={{fontSize:wide?15:12,color:"#888",whiteSpace:"nowrap",minWidth:wide?60:44,textAlign:"right"}}>{fmtDate(item.timestamp)==="今日"?fmt(item.timestamp):`${fmtDate(item.timestamp)} ${fmt(item.timestamp)}`}</span>
                    <button onClick={()=>{ if(!isE) askDel(item); }} style={{...st.delBtn,visibility:isE?"hidden":"visible"}}>×</button>
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        )}
        {view==="memos"&&(
          <div style={st.section}>
            <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
              <button onClick={()=>setView("home")} style={{...st.memoEditBtn,fontSize:wide?15:13,padding:wide?"10px 20px":"8px 16px"}}>← もどる</button>
              <h2 style={{...st.secTitle,color:"#8A6D1F"}}>📝 引き継ぎメモ（すべて）</h2>
              {!allMemosLoading&&<span style={{fontSize:wide?14:12,color:"#9BACB8",fontWeight:700}}>{allMemos.length}件</span>}
            </div>
            {allMemosLoading&&<p style={st.empty}>読み込み中...</p>}
            {!allMemosLoading&&allMemos.length===0&&<p style={st.empty}>メモはまだありません</p>}
            <div style={wide?{columns:2,columnGap:20}:{display:"flex",flexDirection:"column",gap:12}}>
              {allMemos.map(m=>(
                <div key={m.id} style={{background:"white",borderLeft:"7px solid #E8C860",borderRadius:16,padding:wide?18:14,
                  boxShadow:"0 4px 14px rgba(230,180,80,.18)",display:"flex",flexDirection:"column",gap:8,
                  breakInside:"avoid",marginBottom:wide?16:0}}>
                  <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                    <OpTag label={m.from_op}/> <span style={{color:"#999"}}>→</span> <OpTag label={m.to_op}/>
                    <span style={{marginLeft:"auto",fontSize:wide?14:11,color:"#888",fontWeight:600}}>{fmtDateTime(m.updated_at)}</span>
                    <button onClick={()=>delMemo(m)} title="このメモを削除"
                      style={{border:"none",background:"transparent",color:"#C9B489",cursor:"pointer",
                        fontSize:wide?22:18,lineHeight:1,padding:"2px 4px",fontWeight:700}}>×</button>
                  </div>
                  {m.content&&<div style={{fontSize:wide?17:14,lineHeight:1.7,whiteSpace:"pre-wrap",color:"#2D2D2D"}}>{m.content}</div>}
                  {Array.isArray(m.images)&&m.images.length>0&&(
                    <div style={{display:"grid",gridTemplateColumns:m.images.length===1?"1fr":"repeat(3,1fr)",gap:8}}>
                      {m.images.map(u=>(
                        <img key={u} src={u} alt="" onClick={()=>setLightbox(u)} loading="lazy"
                          style={{width:"100%",aspectRatio:m.images.length===1?"auto":"1",maxHeight:m.images.length===1?(wide?320:220):"none",
                            objectFit:m.images.length===1?"contain":"cover",borderRadius:12,display:"block",cursor:"zoom-in",
                            background:"#F7F1E0",border:"1.5px solid #EADFC4"}}/>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        {view==="history"&&(
          <div style={st.section}>
            <h2 style={st.secTitle}>記録履歴</h2>
            {Object.keys(groupedAll).length===0&&<p style={st.empty}>まだ記録がありません</p>}
            <div style={wide?{columns:2,columnGap:20}:st.section}>
            {Object.entries(groupedAll).map(([dk,items])=>(
              <div key={dk} style={st.dateGroup}>
                <div style={st.dateLabel}>{fmtDate(items[0].timestamp)}</div>
                {items.map(item=>{
                  if(item.itemType==="record"){
                    const it=itemByKey(item.key);
                    return (
                      <div key={item.id} style={{...st.row,borderLeftColor:it.color}}>
                        <span style={{fontSize:18}}>{it.emoji}</span>
                        <div style={st.rowInfo}>
                          <span style={{fontSize:wide?17:14,fontWeight:700}}>{it.label}
                            {item.ml!=null&&<span style={st.badge}>{item.ml}ml</span>}
                            {item.value!=null&&<span style={st.badge}>{item.value}{item.unit}</span>}
                          </span>
                          {item.note&&<span style={{fontSize:wide?14:12,color:"#888",whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{item.note}</span>}
                        </div>
                        <div style={st.rowRight}>
                          <span style={st.rowTime}>{fmt(item.timestamp)}</span>
                          <OpTag label={item.operator}/>
                        </div>
                        <button onClick={()=>askDel(item)} style={st.delBtn}>×</button>
                      </div>
                    );
                  }
                  if(item.itemType==="sleep_start"){
                    return(
                      <div key={item.id} style={{...st.row,borderLeftColor:SLEEP_C}}>
                        <span style={{fontSize:18}}>😴</span>
                        <div style={st.rowInfo}><span style={{fontSize:wide?17:14,fontWeight:700,color:SLEEP_C}}>就寝</span></div>
                        <div style={st.rowRight}>
                          <span style={st.rowTime}>{fmt(item.timestamp)}</span>
                          <OpTag label={item.operator}/>
                        </div>
                        <button onClick={()=>askDel(item)} style={st.delBtn}>×</button>
                      </div>
                    );
                  }
                  if(item.itemType==="sleep_end"){
                    return(
                      <div key={item.id} style={{...st.row,borderLeftColor:"#F4A261"}}>
                        <span style={{fontSize:18}}>☀️</span>
                        <div style={st.rowInfo}>
                          <span style={{fontSize:wide?17:14,fontWeight:700,color:"#B07020"}}>起床</span>
                          <span style={{fontSize:12,color:"#888"}}>睡眠 {fmtDur(item.duration)}</span>
                        </div>
                        <div style={st.rowRight}>
                          <span style={st.rowTime}>{fmt(item.timestamp)}</span>
                        </div>
                        <span style={{width:24}}/>
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            ))}
            </div>
          </div>
        )}
        {view==="summary"&&(
          <SummaryView records={records} sleep={sleep} todayCount={todayCount} todaySleepMs={todaySleepMs} fmtDur={fmtDur} SLEEP_C={SLEEP_C} wide={wide} zoom={zoom} />
        )}
        {view==="firsts"&&(()=>{
          const GOLD = "#E8A030";
          const parseOn = (str)=>{ if(!str) return null; const [y,m,d]=str.split("-").map(Number); return new Date(y,(m||1)-1,d||1); };
          const first = new Date(memYM.y, memYM.m, 1);
          const lead = first.getDay();
          const dim = new Date(memYM.y, memYM.m+1, 0).getDate();
          const cells = [];
          for(let i=0;i<lead;i++) cells.push(null);
          for(let d=1;d<=dim;d++) cells.push(d);
          while(cells.length%7!==0) cells.push(null);
          const todayD = new Date(); todayD.setHours(0,0,0,0);
          const byDay = {};
          memories.forEach(m=>{
            const d = parseOn(m.happened_on);
            if(d && d.getFullYear()===memYM.y && d.getMonth()===memYM.m){
              (byDay[d.getDate()] = byDay[d.getDate()]||[]).push(m);
            }
          });
          const shift = (n)=>{ setMemSelDay(null); setMemYM(({y,m})=>{ const d=new Date(y,m+n,1); return { y:d.getFullYear(), m:d.getMonth() }; }); };
          const cellH = wide?96:64;
          const dateTxt = (str)=>{
            const d = parseOn(str); if(!d) return "日付なし";
            const w = ["日","月","火","水","木","金","土"][d.getDay()];
            return `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}(${w})`;
          };
          const MemCard = ({ m }) => {
            const open = memOpenId === m.id;
            return (
              <div style={{background:"white",borderRadius:18,padding:wide?18:14,borderLeft:`7px solid ${GOLD}`,
                boxShadow:"0 4px 14px rgba(200,160,60,.16)",display:"flex",flexDirection:"column",gap:8,breakInside:"avoid"}}>
                <div onClick={()=>setMemOpenId(open?null:m.id)} style={{display:"flex",alignItems:"flex-start",gap:10,cursor:m.body?"pointer":"default"}}>
                  <div style={{flex:1,display:"flex",flexDirection:"column",gap:4,minWidth:0}}>
                    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                      <span style={{fontSize:wide?14:12,fontWeight:900,color:GOLD}}>⭐ {dateTxt(m.happened_on)}</span>
                      <OpTag label={m.operator}/>
                    </div>
                    <span style={{fontSize:wide?20:17,fontWeight:900,color:"#3A4A55",wordBreak:"break-word"}}>{m.title||"（無題）"}</span>
                    {!open&&m.body&&<span style={{fontSize:wide?13:11,color:"#9BACB8",fontWeight:700}}>タップして詳細を見る</span>}
                  </div>
                  {m.body&&<span style={{fontSize:wide?18:15,color:"#D8C48A",fontWeight:900}}>{open?"▲":"▼"}</span>}
                </div>
                {open&&(
                  <div style={{borderTop:"1.5px solid #F3EAD3",paddingTop:10,display:"flex",flexDirection:"column",gap:10}}>
                    {m.body&&<span style={{fontSize:wide?17:14,whiteSpace:"pre-wrap",lineHeight:1.8}}>{m.body}</span>}
                    <div style={{display:"flex",gap:8}}>
                      <button onClick={()=>openMemEdit(m)} style={{...st.memoEditBtn,fontSize:wide?14:12,padding:wide?"9px 18px":"7px 14px"}}>編集</button>
                      <button onClick={()=>delMemory(m)} style={{...st.memoEditBtn,fontSize:wide?14:12,padding:wide?"9px 18px":"7px 14px",color:"#E74C3C",borderColor:"#F3C0C0"}}>削除</button>
                    </div>
                  </div>
                )}
              </div>
            );
          };
          const monthList = memories.filter(m=>{
            const d=parseOn(m.happened_on);
            return d && d.getFullYear()===memYM.y && d.getMonth()===memYM.m;
          }).sort((a,b)=>(a.happened_on<b.happened_on?1:-1));
          const dayList = memSelDay ? monthList.filter(m=>parseOn(m.happened_on).getDate()===memSelDay) : null;

          return (
            <div style={st.section}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
                <h2 style={{...st.secTitle,color:GOLD}}>⭐ 初めてログ</h2>
                <button onClick={openMemNew} style={{...st.submitBtn,background:GOLD,padding:wide?"12px 24px":"10px 16px",fontSize:wide?17:14}}>＋ 記録する</button>
              </div>
              <div style={{background:"white",borderRadius:20,padding:wide?18:12,boxShadow:"0 4px 14px rgba(200,160,60,.16)",display:"flex",flexDirection:"column",gap:10}}>
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                  <button onClick={()=>shift(-1)} style={{border:"none",background:"#FFF4E0",color:GOLD,borderRadius:12,padding:wide?"10px 18px":"8px 14px",fontSize:wide?16:14,fontWeight:900,cursor:"pointer",fontFamily:"inherit"}}>◀ 前月</button>
                  <span style={{fontSize:wide?22:18,fontWeight:900,color:"#3A4A55"}}>{memYM.y}年{memYM.m+1}月</span>
                  <button onClick={()=>shift(1)} style={{border:"none",background:"#FFF4E0",color:GOLD,borderRadius:12,padding:wide?"10px 18px":"8px 14px",fontSize:wide?16:14,fontWeight:900,cursor:"pointer",fontFamily:"inherit"}}>翌月 ▶</button>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:wide?6:3}}>
                  {["日","月","火","水","木","金","土"].map((w,i)=>(
                    <div key={w} style={{textAlign:"center",fontSize:wide?14:11,fontWeight:900,padding:"2px 0",
                      color:i===0?"#E06060":i===6?"#4A90D9":"#9BACB8"}}>{w}</div>
                  ))}
                  {cells.map((d,i)=>{
                    if(d===null) return <div key={`e${i}`} style={{height:cellH}}/>;
                    const dd = new Date(memYM.y, memYM.m, d);
                    const isToday = dd.getTime()===todayD.getTime();
                    const list = byDay[d]||[];
                    const isSel = memSelDay===d;
                    return (
                      <div key={d} onClick={()=>setMemSelDay(isSel?null:d)}
                        style={{height:cellH,borderRadius:10,padding:wide?"5px 5px":"3px 3px",cursor:"pointer",
                          background:isSel?"#FFEFD0":isToday?"#FFF4E0":"#FFFDF8",
                          border:isSel?`2.5px solid ${GOLD}`:isToday?"2px solid #F0C070":"1px solid #F3EAD3",
                          display:"flex",flexDirection:"column",gap:2,overflow:"hidden"}}>
                        <span style={{fontSize:wide?14:11,fontWeight:900,
                          color:i%7===0?"#E06060":i%7===6?"#4A90D9":"#7A8A95"}}>{d}</span>
                        {list.slice(0,wide?3:2).map(m=>(
                          <div key={m.id} style={{background:GOLD,color:"white",borderRadius:5,
                            padding:wide?"2px 5px":"1px 3px",fontSize:wide?11:8,fontWeight:800,
                            whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",lineHeight:1.4}}>
                            {m.title||"思い出"}
                          </div>
                        ))}
                        {list.length>(wide?3:2)&&(
                          <span style={{fontSize:wide?11:8,fontWeight:800,color:"#C9B489"}}>+{list.length-(wide?3:2)}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              {memSelDay&&(
                <div style={{display:"flex",flexDirection:"column",gap:12}}>
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{...st.dateLabel,background:"#FFF0D4",color:GOLD}}>{memYM.m+1}/{memSelDay} の記録</span>
                    <button onClick={()=>setMemSelDay(null)} style={{...st.memoEditBtn,fontSize:wide?13:11}}>閉じる</button>
                  </div>
                  {dayList.length===0&&<p style={{...st.empty,padding:16}}>この日の記録はありません</p>}
                  <div style={wide?{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,alignItems:"start"}:{display:"flex",flexDirection:"column",gap:12}}>
                    {dayList.map(m=><MemCard key={m.id} m={m}/>)}
                  </div>
                </div>
              )}
              {!memSelDay&&(
                <>
                  <div style={{...st.dateLabel,background:"#FFF0D4",color:GOLD}}>{memYM.y}年{memYM.m+1}月の記録（{monthList.length}件）</div>
                  {monthList.length===0&&<p style={st.empty}>この月の記録はまだありません。「＋ 記録する」から残せます。</p>}
                  <div style={wide?{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,alignItems:"start"}:{display:"flex",flexDirection:"column",gap:12}}>
                    {monthList.map(m=><MemCard key={m.id} m={m}/>)}
                  </div>
                </>
              )}
            </div>
          );
        })()}
        {view==="plans"&&(()=>{
          const now = Date.now();
          const withT = plans.filter(p=>p.start_at);
          const noT   = plans.filter(p=>!p.start_at);
          const upcoming = withT.filter(p=>p.start_at>=now-3600000).sort((a,b)=>a.start_at-b.start_at);
          const past     = withT.filter(p=>p.start_at< now-3600000).sort((a,b)=>b.start_at-a.start_at);
          const untilTxt = (ms)=>{
            const d = ms - Date.now();
            if(d < 0) return "終了";
            const mins = Math.floor(d/60000);
            if(mins < 60) return `あと${mins}分`;
            const h = Math.floor(mins/60);
            if(h < 24) return `あと${h}時間`;
            return `あと${Math.floor(h/24)}日`;
          };
          const dayTxt = (ms)=>{
            const d = new Date(ms);
            const w = ["日","月","火","水","木","金","土"][d.getDay()];
            return `${d.getMonth()+1}/${d.getDate()}(${w}) ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
          };
          const mapUrl = (place)=>`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

          const Card = ({ p, dim }) => {
            const open = planOpenId === p.id;
            const hasDetail = p.place || p.items || p.note;
            return (
              <div style={{background:"white",borderRadius:18,padding:wide?18:14,borderLeft:`7px solid ${ownerOf(p.owner).color}`,
                boxShadow:"0 4px 14px rgba(120,170,210,.14)",display:"flex",flexDirection:"column",gap:10,
                opacity:dim?.62:1,breakInside:"avoid"}}>
                <div onClick={()=>setPlanOpenId(open?null:p.id)} style={{display:"flex",alignItems:"flex-start",gap:10,cursor:hasDetail?"pointer":"default"}}>
                  <div style={{flex:1,display:"flex",flexDirection:"column",gap:4,minWidth:0}}>
                    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                      <span style={{fontSize:wide?12:11,fontWeight:900,color:"white",background:ownerOf(p.owner).color,borderRadius:10,padding:"2px 9px"}}>
                        {ownerOf(p.owner).emoji} {ownerOf(p.owner).label}
                      </span>
                      <span style={{fontSize:wide?15:13,fontWeight:900,color:"#3E8FC7"}}>
                        {p.start_at?dayTxt(p.start_at):"日時未定"}
                      </span>
                      {p.start_at&&!dim&&(
                        <span style={{fontSize:wide?12:10,fontWeight:900,color:"white",background:"#7EC8F0",borderRadius:10,padding:"2px 9px"}}>
                          {untilTxt(p.start_at)}
                        </span>
                      )}
                    </div>
                    <span style={{fontSize:wide?20:17,fontWeight:900,color:"#3A4A55",wordBreak:"break-word"}}>
                      {p.title||"（無題の予定）"}
                    </span>
                    {!open&&hasDetail&&(
                      <span style={{fontSize:wide?13:11,color:"#9BACB8",fontWeight:700}}>
                        タップして詳細を見る{p.place?`　📍 ${p.place}`:""}
                      </span>
                    )}
                  </div>
                  {hasDetail&&<span style={{fontSize:wide?18:15,color:"#B9CBD8",fontWeight:900}}>{open?"▲":"▼"}</span>}
                </div>
                {open&&(
                  <div style={{borderTop:"1.5px solid #EAF2F8",paddingTop:10,display:"flex",flexDirection:"column",gap:10}}>
                    {p.place&&(
                      <div style={{display:"flex",flexDirection:"column",gap:4}}>
                        <span style={{fontSize:wide?13:11,fontWeight:900,color:"#9BACB8"}}>📍 場所</span>
                        <a href={mapUrl(p.place)} target="_blank" rel="noreferrer"
                          style={{fontSize:wide?17:14,fontWeight:800,color:"#3E8FC7",textDecoration:"underline",wordBreak:"break-word"}}>
                          {p.place}
                        </a>
                        <a href={mapUrl(p.place)} target="_blank" rel="noreferrer"
                          style={{alignSelf:"flex-start",background:"#EAF4FB",color:"#2B6FA3",borderRadius:12,
                            padding:wide?"9px 16px":"8px 14px",fontSize:wide?14:12,fontWeight:900,textDecoration:"none"}}>
                          🗺 Googleマップで開く
                        </a>
                      </div>
                    )}
                    {p.items&&(
                      <div style={{display:"flex",flexDirection:"column",gap:3}}>
                        <span style={{fontSize:wide?13:11,fontWeight:900,color:"#9BACB8"}}>🎒 持ち物</span>
                        <span style={{fontSize:wide?16:14,whiteSpace:"pre-wrap",lineHeight:1.7}}>{p.items}</span>
                      </div>
                    )}
                    {p.note&&(
                      <div style={{display:"flex",flexDirection:"column",gap:3}}>
                        <span style={{fontSize:wide?13:11,fontWeight:900,color:"#9BACB8"}}>📝 備考</span>
                        <span style={{fontSize:wide?16:14,whiteSpace:"pre-wrap",lineHeight:1.7}}>{p.note}</span>
                      </div>
                    )}
                    <div style={{display:"flex",gap:8}}>
                      <button onClick={()=>openPlanEdit(p)} style={{...st.memoEditBtn,fontSize:wide?14:12,padding:wide?"9px 18px":"7px 14px"}}>編集</button>
                      <button onClick={()=>delPlan(p)} style={{...st.memoEditBtn,fontSize:wide?14:12,padding:wide?"9px 18px":"7px 14px",color:"#E74C3C",borderColor:"#F3C0C0"}}>削除</button>
                    </div>
                  </div>
                )}
              </div>
            );
          };

          return (
            <div style={st.section}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <h2 style={st.secTitle}>📅 今後の予定</h2>
                <button onClick={openPlanNew} style={{...st.submitBtn,padding:wide?"12px 24px":"10px 18px",fontSize:wide?17:14}}>＋ 予定を追加</button>
              </div>
              {(()=>{
                const first = new Date(calYM.y, calYM.m, 1);
                const lead = first.getDay();
                const daysInMonth = new Date(calYM.y, calYM.m+1, 0).getDate();
                const cells = [];
                for(let i=0;i<lead;i++) cells.push(null);
                for(let d=1;d<=daysInMonth;d++) cells.push(d);
                while(cells.length%7!==0) cells.push(null);
                const todayD = new Date(); todayD.setHours(0,0,0,0);
                const byDay = {};
                plans.filter(p=>p.start_at).forEach(p=>{
                  const d = new Date(p.start_at);
                  if(d.getFullYear()===calYM.y && d.getMonth()===calYM.m){
                    (byDay[d.getDate()] = byDay[d.getDate()]||[]).push(p);
                  }
                });
                Object.values(byDay).forEach(arr=>arr.sort((a,b)=>a.start_at-b.start_at));
                const shift = (n)=>{ setSelDay(null); setCalYM(({y,m})=>{ const d=new Date(y,m+n,1); return { y:d.getFullYear(), m:d.getMonth() }; }); };
                const cellH = wide?96:64;
                return (
                  <div style={{background:"white",borderRadius:20,padding:wide?18:12,boxShadow:"0 4px 14px rgba(120,170,210,.14)",display:"flex",flexDirection:"column",gap:10}}>
                    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                      <button onClick={()=>shift(-1)} style={{border:"none",background:"#EAF4FB",color:"#3E8FC7",borderRadius:12,padding:wide?"10px 18px":"8px 14px",fontSize:wide?16:14,fontWeight:900,cursor:"pointer",fontFamily:"inherit"}}>◀ 前月</button>
                      <span style={{fontSize:wide?22:18,fontWeight:900,color:"#3A4A55"}}>{calYM.y}年{calYM.m+1}月</span>
                      <button onClick={()=>shift(1)} style={{border:"none",background:"#EAF4FB",color:"#3E8FC7",borderRadius:12,padding:wide?"10px 18px":"8px 14px",fontSize:wide?16:14,fontWeight:900,cursor:"pointer",fontFamily:"inherit"}}>翌月 ▶</button>
                    </div>
                    <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:wide?6:3}}>
                      {["日","月","火","水","木","金","土"].map((w,i)=>(
                        <div key={w} style={{textAlign:"center",fontSize:wide?14:11,fontWeight:900,padding:"2px 0",
                          color:i===0?"#E06060":i===6?"#4A90D9":"#9BACB8"}}>{w}</div>
                      ))}
                      {cells.map((d,i)=>{
                        if(d===null) return <div key={`e${i}`} style={{height:cellH}}/>;
                        const dd = new Date(calYM.y, calYM.m, d);
                        const isToday = dd.getTime()===todayD.getTime();
                        const list = byDay[d]||[];
                        const isSel = selDay===d;
                        return (
                          <div key={d} onClick={()=>setSelDay(isSel?null:d)}
                            style={{height:cellH,borderRadius:10,padding:wide?"5px 5px":"3px 3px",cursor:"pointer",
                              background:isSel?"#DCEEFA":isToday?"#FFF4E0":"#FAFCFE",
                              border:isSel?"2.5px solid #3E8FC7":isToday?"2px solid #F0C070":"1px solid #EAF2F8",
                              display:"flex",flexDirection:"column",gap:2,overflow:"hidden"}}>
                            <span style={{fontSize:wide?14:11,fontWeight:900,
                              color:i%7===0?"#E06060":i%7===6?"#4A90D9":"#7A8A95"}}>{d}</span>
                            {list.slice(0,wide?3:2).map(p=>(
                              <div key={p.id} style={{background:ownerOf(p.owner).color,color:"white",borderRadius:5,
                                padding:wide?"2px 5px":"1px 3px",fontSize:wide?11:8,fontWeight:800,
                                whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",lineHeight:1.4}}>
                                {p.title||"予定"}
                              </div>
                            ))}
                            {list.length>(wide?3:2)&&(
                              <span style={{fontSize:wide?11:8,fontWeight:800,color:"#9BACB8"}}>+{list.length-(wide?3:2)}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div style={{display:"flex",gap:10,flexWrap:"wrap",justifyContent:"center",borderTop:"1px solid #EAF2F8",paddingTop:8}}>
                      {PLAN_OWNERS.map(o=>(
                        <span key={o.label} style={{display:"flex",alignItems:"center",gap:4,fontSize:wide?13:11,fontWeight:800,color:"#7A8A95"}}>
                          <span style={{width:11,height:11,borderRadius:3,background:o.color,display:"inline-block"}}/>{o.label}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {selDay&&(()=>{
                const list = plans.filter(p=>{
                  if(!p.start_at) return false;
                  const d=new Date(p.start_at);
                  return d.getFullYear()===calYM.y && d.getMonth()===calYM.m && d.getDate()===selDay;
                }).sort((a,b)=>a.start_at-b.start_at);
                const w=["日","月","火","水","木","金","土"][new Date(calYM.y,calYM.m,selDay).getDay()];
                return (
                  <div style={{display:"flex",flexDirection:"column",gap:12}}>
                    <div style={{display:"flex",alignItems:"center",gap:10}}>
                      <span style={{...st.dateLabel}}>{calYM.m+1}/{selDay}({w}) の予定</span>
                      <button onClick={()=>setSelDay(null)} style={{...st.memoEditBtn,fontSize:wide?13:11}}>閉じる</button>
                    </div>
                    {list.length===0&&<p style={{...st.empty,padding:16}}>この日の予定はありません</p>}
                    <div style={wide?{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,alignItems:"start"}:{display:"flex",flexDirection:"column",gap:12}}>
                      {list.map(p=><Card key={p.id} p={p}/>)}
                    </div>
                  </div>
                );
              })()}
              {plans.length===0&&<p style={st.empty}>まだ予定がありません。「＋ 予定を追加」から登録できます。</p>}
              <div style={wide?{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,alignItems:"start"}:{display:"flex",flexDirection:"column",gap:12}}>
                {upcoming.map(p=><Card key={p.id} p={p}/>)}
                {noT.map(p=><Card key={p.id} p={p}/>)}
              </div>
              {past.length>0&&(
                <>
                  <div style={{...st.dateLabel,marginTop:8}}>終わった予定</div>
                  <div style={wide?{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,alignItems:"start"}:{display:"flex",flexDirection:"column",gap:12}}>
                    {past.slice(0,20).map(p=><Card key={p.id} p={p} dim/>)}
                  </div>
                </>
              )}
            </div>
          );
        })()}
        {view==="settings"&&(
          <div style={wide?{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20,alignItems:"start"}:st.section}>
          <div style={st.section}>
            <div style={st.settingRow}>
              <h3 style={{margin:0,fontSize:wide?16:13,color:"#555"}}>この端末の操作者</h3>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                <span style={{fontSize:16,fontWeight:700,color:curOp.color}}>{curOp.emoji} {curOp.label}</span>
                <button onClick={()=>setOpModal(true)} style={st.memoEditBtn}>切り替え</button>
              </div>
            </div>

            <h2 style={st.secTitle}>リマインダー設定</h2>
            <p style={{fontSize:wide?15:13,color:"#7A8A95",margin:0}}>最後の記録から指定時間後にアラート＆プッシュ通知（家族で共有）</p>
            {ALL_ITEMS.slice(0,7).map(it=>{
              const hrs = Math.round((reminders[it.key]||0)/60*10)/10;
              return (
                <div key={it.key} style={st.settingRow}>
                  <span style={{fontSize:wide?17:14,fontWeight:700}}>{it.emoji} {it.label}</span>
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <input type="range" min={0} max={12} step={0.5} value={hrs}
                      onChange={e=>setRem(prev=>({...prev,[it.key]:Math.round(Number(e.target.value)*60)}))}
                      style={{flex:1,accentColor:it.color}}/>
                    <span style={{fontSize:wide?16:13,fontWeight:700,minWidth:wide?64:44,textAlign:"right"}}>
                      {hrs===0?"OFF":`${hrs}時間`}
                    </span>
                  </div>
                </div>
              );
            })}
            <div style={{...st.settingRow,background:"#EEF6FC"}}>
              <h3 style={{margin:0,fontSize:wide?17:14,color:"#3E8FC7"}}>🔔 リマインダーを通知する人</h3>
              <p style={{margin:0,fontSize:wide?14:12,color:"#7A8A95"}}>ONの人のスマホにだけプッシュ通知が届きます（家族全員で共有の設定）</p>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                {OPERATORS.map(o=>{
                  const on = notifyTargets.includes(o.label);
                  return (
                    <button key={o.label} onClick={()=>toggleTarget(o.label)}
                      style={{border:`3px solid ${o.color}`,background:on?o.color:"white",color:on?"white":o.color,borderRadius:14,padding:wide?"14px 8px":"10px 6px",fontWeight:900,fontSize:wide?17:14,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
                      <span style={{fontSize:wide?26:20}}>{o.emoji}</span>{o.label}<span style={{fontSize:wide?13:11,opacity:.85}}>{on?"ON":"OFF"}</span>
                    </button>
                  );
                })}
              </div>
              <div style={{borderTop:"1px solid #D9E8F2",paddingTop:10,display:"flex",flexDirection:"column",gap:8}}>
                <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                  <span style={{fontSize:wide?15:13,fontWeight:800,color:"#3A4A55"}}>この端末（{curOp.emoji} {curOp.label}）の通知</span>
                  <span style={{fontSize:wide?13:11,fontWeight:900,color:"white",borderRadius:10,padding:"3px 10px",
                    background: pushPerm==="granted" ? "#27AE60" : pushPerm==="denied" ? "#E74C3C" : "#B0BEC7"}}>
                    {pushPerm==="granted"?"許可済み":pushPerm==="denied"?"ブロック中":pushPerm==="unsupported"?"非対応":"未設定"}
                  </span>
                </div>
                <p style={{margin:0,fontSize:wide?14:12,color:"#7A8A95"}}>{pushPerm==="denied"
                  ? "端末側でブロックされています。ブラウザのアドレスバー左のアイコン（🔒/ⓘ）→ 権限 → 通知 →「許可」にしてから、もう一度押してください。"
                  : "通知の受け取りには一度だけ許可が必要です。iPhoneはホーム画面に追加したアイコンから開いて押してください。何度押しても大丈夫です。"}</p>
                <div style={{display:"flex",gap:8}}>
                  <button
                    onClick={()=>{
                      if(typeof Notification!=="undefined" && Notification.permission==="denied"){
                        setPushPerm("denied");
                        alert("端末側で通知がブロックされています。\n\nAndroid（Chrome）\nアドレスバー左の 🔒 または ⓘ をタップ → 権限 → 通知 →「許可」\n\niPhone\n設定アプリ → 千隼くん → 通知 →「通知を許可」をオン\n\n解除したら、もう一度このボタンを押してください。");
                        return;
                      }
                      subscribePush(operator)
                        .then(r=>{
                          if(typeof Notification!=="undefined") setPushPerm(Notification.permission);
                          alert(r?`${curOp.label}の端末として通知を登録しました（登録済み端末: ${r.info&&r.info.devices!=null?r.info.devices:"?"}台）`:"通知が許可されませんでした。iPhoneはホーム画面のアイコンから開いてください");
                        })
                        .catch(e=>{
                          if(typeof Notification!=="undefined") setPushPerm(Notification.permission);
                          alert("通知の登録に失敗しました\n"+(e&&e.message?e.message:e));
                        });
                    }}
                    style={{...st.submitBtn,flex:1,padding:wide?14:12,fontSize:wide?16:14,
                      background: pushPerm==="denied" ? "#B0BEC7" : pushPerm==="granted" ? "#27AE60" : "#3E8FC7"}}>
                    {pushPerm==="granted"?"🔁 この端末を登録し直す":"🔔 この端末で通知を許可する"}
                  </button>
                  <button
                    onClick={()=>sendPush({ to:[operator], title:"🐥 テスト通知", body:"届いていればOKです" }).then(r=>{
                      if(!r) { alert("サーバーに接続できませんでした"); return; }
                      if(r.sent>0) { alert(`${curOp.label}に送信しました（${r.sent}台）`); return; }
                      if(r.ok===false) { alert(`サーバーエラー（${r.status||"?"}）\n${r.error||""}`); return; }
                      alert(`送信できませんでした\n送信先:${r.skipped||"なし"} 失敗:${r.failed||0}\n先に「この端末で通知を許可する」を押してください`);
                    })}
                    style={{...st.cancelBtn,marginTop:0,padding:wide?14:12,fontSize:wide?16:14}}>
                    テスト送信
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div style={st.section}>
            <div style={st.dangerZone}>
              <h3 style={{margin:0,fontSize:13,color:"#C0392B"}}>データ管理</h3>
              <button onClick={clearRecords} style={st.dangerBtn}>🗑️ 記録をすべて削除</button>
              <button onClick={clearSleep} style={st.dangerBtn}>🗑️ 睡眠記録を削除</button>
            </div>
          </div>
          </div>
        )}
      </main>

      {showOpModal&&(
        <div style={{...st.overlay,alignItems:"center",background:"rgba(0,0,0,.35)"}} onClick={()=>{ if(operator) setOpModal(false); }}>
          <div style={st.opPopup} onClick={e=>e.stopPropagation()}>
            <div style={{fontSize:16,fontWeight:700,textAlign:"center"}}>{operator?"操作者を切り替え":"あなたはどなたですか？"}</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              {OPERATORS.map(o=>(
                <button key={o.label} onClick={()=>chooseOperator(o.label)}
                  style={{...st.opChoice,borderColor:o.color,background:operator===o.label?o.color:"white",color:operator===o.label?"white":o.color}}>
                  <span style={{fontSize:36}}>{o.emoji}</span>
                  <span style={{fontSize:14,fontWeight:700}}>{o.label}</span>
                </button>
              ))}
            </div>
            {operator&&<p style={{margin:0,fontSize:11,color:"#AAA",textAlign:"center"}}>外側をクリックで閉じる</p>}
          </div>
        </div>
      )}
      {lightbox&&(
        <div onClick={()=>setLightbox(null)}
          style={{position:"fixed",inset:0,background:"rgba(20,30,40,.92)",zIndex:60,display:"flex",
            alignItems:"center",justifyContent:"center",padding:16,cursor:"zoom-out"}}>
          <img src={lightbox} alt="" style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain",borderRadius:10}}/>
          <button onClick={()=>setLightbox(null)}
            style={{position:"absolute",top:16,right:16,width:44,height:44,borderRadius:"50%",border:"none",
              background:"rgba(255,255,255,.9)",color:"#3A4A55",fontSize:24,fontWeight:900,cursor:"pointer",lineHeight:1}}>×</button>
        </div>
      )}
      {memModal&&(
        <div style={ovl} onClick={()=>setMemModal(false)}>
          <div style={{...mdl,gap:12}} onClick={e=>e.stopPropagation()}>
            <div style={{...mTitle,color:"#E8A030"}}>{memEdit?"⭐ 記録を編集":"⭐ 初めてログに記録"}</div>
            <label style={st.inputLabel}>日付</label>
            {(()=>{
              const p=(n)=>String(n).padStart(2,"0");
              const ymd=(d)=>`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
              const chips=[0,-1,-2].map(i=>{
                const d=new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate()+i);
                const w=["日","月","火","水","木","金","土"][d.getDay()];
                return { v:ymd(d), label:i===0?"今日":i===-1?"昨日":`${d.getMonth()+1}/${d.getDate()}(${w})` };
              });
              return (
                <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8}}>
                  {chips.map(c=>{
                    const on=mf.on===c.v;
                    return (
                      <button key={c.v} onClick={()=>setMf({...mf,on:c.v})}
                        style={{border:"2.5px solid #E8A030",borderRadius:14,cursor:"pointer",
                          background:on?"#E8A030":"white",color:on?"white":"#E8A030",
                          padding:wide?"12px 4px":"10px 4px",fontSize:wide?16:13,fontWeight:900,fontFamily:"inherit"}}>
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
            <input type="date" value={mf.on} onChange={e=>setMf({...mf,on:e.target.value})}
              style={{...st.input,fontSize:wide?20:16,padding:wide?"14px":"10px 12px",textAlign:"center",fontWeight:700}}/>
            <label style={st.inputLabel}>できごと</label>
            <input value={mf.title} onChange={e=>setMf({...mf,title:e.target.value})}
              placeholder="例：はじめての沐浴 / 爪を切った" style={{...st.input,fontSize:wide?18:16}}/>
            <label style={st.inputLabel}>メモ（任意）</label>
            <textarea rows={5} value={mf.body} onChange={e=>setMf({...mf,body:e.target.value})}
              placeholder="例：泣かずにごきげんだった。パパが初挑戦。" style={{...st.input,fontSize:wide?17:15,resize:"vertical",lineHeight:1.7}}/>
            <button onClick={saveMemory} style={{...st.submitBtn,background:"#E8A030",fontSize:wide?19:16,padding:wide?16:14}}>保存する</button>
            <button onClick={()=>setMemModal(false)} style={st.cancelBtn}>キャンセル</button>
          </div>
        </div>
      )}
      {planModal&&(
        <div style={ovl} onClick={()=>setPlanModal(false)}>
          <div style={{...mdl,gap:12}} onClick={e=>e.stopPropagation()}>
            <div style={mTitle}>{planEdit?"📅 予定を編集":"📅 予定を追加"}</div>
            <p style={{margin:"-8px 0 2px",fontSize:wide?14:12,color:"#9BACB8",textAlign:"center"}}>すべて任意です</p>
            <label style={st.inputLabel}>誰の予定？</label>
            <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8}}>
              {PLAN_OWNERS.map(o=>{
                const on = pf.owner===o.label;
                return (
                  <button key={o.label} onClick={()=>setPf({...pf,owner:o.label})}
                    style={{border:`2.5px solid ${o.color}`,borderRadius:14,cursor:"pointer",
                      background:on?o.color:"white",color:on?"white":o.color,
                      padding:wide?"12px 4px":"10px 2px",fontFamily:"inherit",
                      display:"flex",flexDirection:"column",alignItems:"center",gap:2}}>
                    <span style={{fontSize:wide?24:20}}>{o.emoji}</span>
                    <span style={{fontSize:wide?14:12,fontWeight:900}}>{o.label}</span>
                  </button>
                );
              })}
            </div>
            <label style={st.inputLabel}>予定内容</label>
            <input value={pf.title} onChange={e=>setPf({...pf,title:e.target.value})}
              placeholder="例：1か月健診" style={{...st.input,fontSize:wide?18:16}}/>
            <label style={st.inputLabel}>日時</label>
            <input type="datetime-local" value={pf.when} onChange={e=>setPf({...pf,when:e.target.value})}
              style={{...st.input,fontSize:wide?17:15}}/>
            <label style={st.inputLabel}>場所（住所を入れるとマップで開けます）</label>
            <input value={pf.place} onChange={e=>setPf({...pf,place:e.target.value})}
              placeholder="例：東京都北区王子本町1-15-22" style={{...st.input,fontSize:wide?17:15}}/>
            <label style={st.inputLabel}>持ち物</label>
            <textarea rows={3} value={pf.items} onChange={e=>setPf({...pf,items:e.target.value})}
              placeholder="例：母子手帳、保険証、おむつ3枚" style={{...st.input,fontSize:wide?17:15,resize:"vertical",lineHeight:1.6}}/>
            <label style={st.inputLabel}>備考</label>
            <textarea rows={3} value={pf.note} onChange={e=>setPf({...pf,note:e.target.value})}
              placeholder="例：受付は15分前から" style={{...st.input,fontSize:wide?17:15,resize:"vertical",lineHeight:1.6}}/>
            <button onClick={savePlan} style={{...st.submitBtn,fontSize:wide?19:16,padding:wide?16:14}}>保存する</button>
            <button onClick={()=>setPlanModal(false)} style={st.cancelBtn}>キャンセル</button>
          </div>
        </div>
      )}
      {bfModal&&(
        <div style={ovl} onClick={()=>setBfModal(null)}>
          <div style={{...mdl,gap:14}} onClick={e=>e.stopPropagation()}>
            {bfModal==="side"&&(
              <>
                <div style={mTitle}>🤱 母乳 — どちら側？</div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
                  {[{k:"左",emoji:"🫱"},{k:"右",emoji:"🫲"}].map(o=>(
                    <button key={o.k} onClick={()=>{ setBfSide(o.k); setBfModal("timer"); }}
                      style={{border:"3px solid #F08080",background:"white",color:"#F08080",borderRadius:20,
                        padding:wide?"26px 8px":"22px 8px",cursor:"pointer",display:"flex",flexDirection:"column",
                        alignItems:"center",gap:8,fontFamily:"inherit"}}>
                      <span style={{fontSize:wide?44:38}}>{o.emoji}</span>
                      <span style={{fontSize:wide?22:19,fontWeight:900}}>{o.k}</span>
                    </button>
                  ))}
                </div>
                <button onClick={()=>setBfModal(null)} style={st.cancelBtn}>キャンセル</button>
              </>
            )}
            {bfModal==="timer"&&(
              <>
                <div style={mTitle}>🤱 母乳（{bfSide}）</div>
                {!bfTimer ? (
                  <>
                    <p style={{margin:"-8px 0 0",fontSize:wide?15:13,color:"#9BACB8",textAlign:"center"}}>ボタンを押すと計測がはじまります</p>
                    <button onClick={()=>startBfTimer(bfSide)}
                      style={{...st.submitBtn,background:"#F08080",fontSize:wide?24:20,padding:wide?"26px":"22px"}}>
                      ▶ 計測スタート
                    </button>
                    <button onClick={()=>{
                  const d = new Date(Date.now() - bfMin*60000);
                  const p=(n)=>String(n).padStart(2,"0");
                  setBfStartInput(`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`);
                  setBfModal("min");
                }} style={{...st.cancelBtn,marginTop:0}}>時間を手入力する</button>
                    <button onClick={()=>setBfModal("side")} style={{...st.cancelBtn,marginTop:0}}>← 左右を選び直す</button>
                  </>
                ) : (
                  <>
                    <div style={{textAlign:"center",padding:wide?"18px 0":"12px 0"}}>
                      <div style={{fontSize:wide?16:14,color:"#9BACB8",fontWeight:800}}>計測中</div>
                      <div style={{fontSize:wide?72:56,fontWeight:900,color:"#F08080",lineHeight:1.15,fontVariantNumeric:"tabular-nums"}}>
                        {fmtClock(Date.now()-bfTimer.start)}
                      </div>
                      <div style={{fontSize:wide?15:13,color:"#9BACB8",fontWeight:700}}>{fmt(bfTimer.start)} 開始</div>
                    </div>
                    <button onClick={stopBfTimer}
                      style={{...st.submitBtn,background:"#E2688F",fontSize:wide?24:20,padding:wide?"26px":"22px"}}>
                      ■ 終了して記録する
                    </button>
                    <p style={{margin:0,fontSize:wide?14:12,color:"#9BACB8",textAlign:"center"}}>画面を閉じても計測は続きます</p>
                    <button onClick={()=>{ if(confirm("計測をやめて記録しませんか？")) cancelBfTimer(); }} style={{...st.cancelBtn,marginTop:0}}>計測をやめる（記録しない）</button>
                  </>
                )}
              </>
            )}
            {bfModal==="min"&&(
              <>
                <div style={mTitle}>🤱 母乳（{bfSide}）— 何分？</div>
                <p style={{margin:"-8px 0 0",fontSize:wide?14:12,color:"#9BACB8",textAlign:"center"}}>上下にスクロールして選ぶ</p>
                <MinutePicker value={bfMin} onChange={setBfMin} color="#F08080" wide={wide}/>
                <label style={{...st.inputLabel,textAlign:"center"}}>始めた時間</label>
                <input type="datetime-local" value={bfStartInput} onChange={e=>setBfStartInput(e.target.value)}
                  style={{...st.input,fontSize:wide?19:15,padding:wide?"14px":"10px 12px",textAlign:"center",fontWeight:700}}/>
                <button onClick={confirmBf} style={{...st.submitBtn,background:"#F08080",fontSize:wide?20:16,padding:wide?16:14}}>
                  {bfSide} {bfMin}分で記録する
                </button>
                <button onClick={()=>setBfModal("timer")} style={{...st.cancelBtn,marginTop:0}}>← もどる</button>
              </>
            )}
          </div>
        </div>
      )}
      {mlModal&&(
        <div style={ovl} onClick={()=>setMlModal(null)}>
          <div style={mdl} onClick={e=>e.stopPropagation()}>
            <div style={mTitle}>{mlModal.emoji} {mlModal.label}</div>
            {wide?(
              <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:10}}>
                {ML_OPTIONS.map(ml=><button key={ml} onClick={()=>confirmMl(ml)} style={{border:`2px solid ${mlModal.color}`,background:"white",color:mlModal.color,borderRadius:14,padding:"16px 4px",fontSize:20,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>{ml}<span style={{fontSize:12,fontWeight:600}}>ml</span></button>)}
              </div>
            ):(
              <div style={st.mlList}>
                {ML_OPTIONS.map(ml=><button key={ml} onClick={()=>confirmMl(ml)} style={st.mlItem}>{ml}ml</button>)}
              </div>
            )}
            <button onClick={()=>setMlModal(null)} style={st.cancelBtn}>キャンセル</button>
          </div>
        </div>
      )}
      {valModal&&(
        <div style={ovl} onClick={()=>setValModal(null)}>
          <div style={{...mdl,gap:14}} onClick={e=>e.stopPropagation()}>
            <div style={mTitle}>{valModal.emoji} {valModal.label} ({valModal.unit})</div>
            <input type="number" step={valModal.step||"0.1"} inputMode="decimal" placeholder={valModal.placeholder}
              value={valInput} onChange={e=>setValInput(e.target.value)}
              onKeyDown={e=>{ if(e.key==="Enter") confirmVal(); }}
              style={{...st.input,fontSize:wide?40:20,padding:wide?"18px":"10px 12px",textAlign:"center",fontWeight:700,borderColor:valModal.color}} autoFocus/>
            {valModal.hasDate&&(()=>{
              const p=(n)=>String(n).padStart(2,"0");
              const ymd=(d)=>`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
              const chips=[-1,0,1,2].map(i=>{
                const d=new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate()+i);
                const w=["日","月","火","水","木","金","土"][d.getDay()];
                return { v:ymd(d), label:i===0?"今日":i===-1?"昨日":`${d.getMonth()+1}/${d.getDate()}(${w})` };
              });
              return (
                <>
                  <label style={{...st.inputLabel,textAlign:"center"}}>測定日</label>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8}}>
                    {chips.map(c=>{
                      const on=valDate===c.v;
                      return (
                        <button key={c.v} onClick={()=>setValDate(c.v)}
                          style={{border:`2.5px solid ${valModal.color}`,borderRadius:14,cursor:"pointer",
                            background:on?valModal.color:"white",color:on?"white":valModal.color,
                            padding:wide?"12px 4px":"10px 4px",fontSize:wide?16:13,fontWeight:900,fontFamily:"inherit"}}>
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                  <input type="date" value={valDate} onChange={e=>setValDate(e.target.value)}
                    style={{...st.input,fontSize:wide?20:16,padding:wide?"14px":"10px 12px",textAlign:"center",fontWeight:700,borderColor:"#E0E9F0"}}/>
                </>
              );
            })()}
            <button onClick={confirmVal} style={{...st.submitBtn,fontSize:wide?20:15,padding:wide?16:12,background:valModal.color}} disabled={!valInput}>記録する</button>
            <button onClick={()=>setValModal(null)} style={st.cancelBtn}>キャンセル</button>
          </div>
        </div>
      )}
      {weanModal&&(
        <div style={ovl} onClick={()=>setWeanModal(false)}>
          <div style={{...mdl,gap:12}} onClick={e=>e.stopPropagation()}>
            <div style={{...mTitle,color:"#5FA85F"}}>🥄 離乳食 — 何をどれくらい？</div>
            <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
              {WEAN_FOODS.map(f=>(
                <button key={f} onClick={()=>weanPickFood(f)}
                  style={{...st.chipBtn,borderColor:"#A8D8A8",color:"#4E8E4E",fontSize:wide?14:12}}>{f}</button>
              ))}
            </div>
            <datalist id="fk-wean-amounts">{WEAN_AMOUNTS.map(a=><option key={a} value={a}/>)}</datalist>
            {weanRows.map((r,i)=>(
              <div key={i} style={{display:"grid",gridTemplateColumns:"1.3fr 1fr auto",gap:8,alignItems:"center"}}>
                <input value={r.food} placeholder="食材（例：おかゆ）"
                  onChange={e=>setWeanRows(prev=>prev.map((x,j)=>j===i?{...x,food:e.target.value}:x))}
                  style={{...st.input,fontSize:wide?17:15}}/>
                <input value={r.amount} placeholder="量（例：小さじ2）" list="fk-wean-amounts"
                  onChange={e=>setWeanRows(prev=>prev.map((x,j)=>j===i?{...x,amount:e.target.value}:x))}
                  style={{...st.input,fontSize:wide?17:15}}/>
                <button onClick={()=>setWeanRows(prev=>prev.length>1?prev.filter((_,j)=>j!==i):[{food:"",amount:""}])}
                  title="この行を消す"
                  style={{border:"none",background:"transparent",color:"#C5D3DC",fontSize:22,fontWeight:900,cursor:"pointer",padding:"0 4px"}}>×</button>
              </div>
            ))}
            <button onClick={()=>setWeanRows(prev=>[...prev,{food:"",amount:""}])}
              style={{...st.memoEditBtn,alignSelf:"flex-start",color:"#4E8E4E",borderColor:"#CFE8CF",fontSize:wide?14:12,padding:wide?"9px 18px":"7px 14px"}}>＋ 食材を追加</button>
            <label style={st.inputLabel}>メモ（任意）</label>
            <textarea rows={2} value={weanNote} onChange={e=>setWeanNote(e.target.value)}
              placeholder="例：にんじんは嫌がった。機嫌よく完食" style={{...st.input,fontSize:wide?16:14,resize:"vertical",lineHeight:1.6}}/>
            <button onClick={confirmWean} style={{...st.submitBtn,background:"#6FB96F",fontSize:wide?19:16,padding:wide?16:14}}>記録する</button>
            <button onClick={()=>setWeanModal(false)} style={st.cancelBtn}>キャンセル</button>
          </div>
        </div>
      )}
      {vacModal&&(
        <div style={ovl} onClick={()=>setVacModal(false)}>
          <div style={{...mdl,gap:12}} onClick={e=>e.stopPropagation()}>
            <div style={{...mTitle,color:"#5A8FD8"}}>💉 予防接種 — 何を打った？</div>
            <p style={{margin:"-8px 0 0",fontSize:wide?14:12,color:"#9BACB8",textAlign:"center"}}>複数選べます</p>
            <div style={{display:"grid",gridTemplateColumns:wide?"repeat(3,1fr)":"repeat(2,1fr)",gap:8}}>
              {[...VACCINES, ...vacSel.filter(v=>!VACCINES.includes(v))].map(v=>{
                const on = vacSel.includes(v);
                return (
                  <button key={v} onClick={()=>toggleVac(v)}
                    style={{border:"2.5px solid #A8C8F8",borderRadius:14,cursor:"pointer",fontFamily:"inherit",
                      background:on?"#5A8FD8":"white",color:on?"white":"#4A78B8",borderColor:on?"#5A8FD8":"#A8C8F8",
                      padding:wide?"12px 6px":"10px 4px",fontSize:wide?15:13,fontWeight:900}}>
                    {on?"✓ ":""}{v}
                  </button>
                );
              })}
            </div>
            <div style={{display:"flex",gap:8}}>
              <input value={vacOther} onChange={e=>setVacOther(e.target.value)}
                onKeyDown={e=>{ if(e.key==="Enter") addVacOther(); }}
                placeholder="その他（例：RSウイルス）" style={{...st.input,fontSize:wide?16:14}}/>
              <button onClick={addVacOther} disabled={!vacOther.trim()}
                style={{...st.memoEditBtn,color:"#4A78B8",borderColor:"#A8C8F8",whiteSpace:"nowrap",opacity:vacOther.trim()?1:.5}}>追加</button>
            </div>
            <label style={st.inputLabel}>接種日</label>
            <input type="date" value={vacDate} onChange={e=>setVacDate(e.target.value)}
              style={{...st.input,fontSize:wide?19:16,textAlign:"center",fontWeight:700}}/>
            <label style={st.inputLabel}>メモ（任意）</label>
            <textarea rows={2} value={vacNote} onChange={e=>setVacNote(e.target.value)}
              placeholder="例：2回目。〇〇小児科。次回は4週間後" style={{...st.input,fontSize:wide?16:14,resize:"vertical",lineHeight:1.6}}/>
            <button onClick={confirmVac} disabled={vacSel.length===0&&!vacOther.trim()}
              style={{...st.submitBtn,background:"#5A8FD8",fontSize:wide?19:16,padding:wide?16:14,opacity:(vacSel.length===0&&!vacOther.trim())?.5:1}}>
              {vacSel.length>0?`${vacSel.length}種類を記録する`:"記録する"}
            </button>
            <button onClick={()=>setVacModal(false)} style={st.cancelBtn}>キャンセル</button>
          </div>
        </div>
      )}
      {delAsk&&(
        <div style={{...ovl,alignItems:"center",zIndex:60}} onClick={()=>setDelAsk(null)}>
          <div style={{...mdl,gap:14,borderRadius:24,maxWidth:wide?480:340,width:"88%",padding:wide?28:22,margin:"0 auto"}} onClick={e=>e.stopPropagation()}>
            <div style={{...mTitle,color:"#D9534F"}}>本当に消しますか？</div>
            <div style={{background:"#F4FAFE",borderRadius:14,padding:wide?"14px 16px":"12px 14px",display:"flex",flexDirection:"column",alignItems:"center",gap:4,textAlign:"center"}}>
              <span style={{fontSize:wide?20:16,fontWeight:900,color:"#4A5A65"}}>{delAsk.emoji} {delAsk.text}</span>
              <span style={{fontSize:wide?15:13,fontWeight:700,color:"#9BACB8"}}>{delAsk.when}</span>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              <button onClick={()=>setDelAsk(null)} style={{...st.cancelBtn,marginTop:0,fontSize:wide?19:16,padding:wide?16:14}}>いいえ</button>
              <button onClick={confirmDel} style={{...st.submitBtn,background:"#E2605B",fontSize:wide?19:16,padding:wide?16:14}}>はい</button>
            </div>
          </div>
        </div>
      )}
      {otherModal&&(
        <div style={ovl} onClick={()=>setOtherModal(false)}>
          <div style={{...mdl,gap:14}} onClick={e=>e.stopPropagation()}>
            <div style={mTitle}>••• その他</div>
            <input placeholder="内容を入力（例：散歩、泣いた...）"
              value={otherText} onChange={e=>setOtherText(e.target.value)}
              onKeyDown={e=>{ if(e.key==="Enter"&&otherText.trim()){ addRecord("other",{note:otherText.trim()}); setOtherModal(false); setOtherText(""); } }}
              style={{...st.input,fontSize:wide?22:16,padding:wide?"16px":"10px 12px"}} autoFocus/>
            <button onClick={()=>{ if(!otherText.trim()) return; addRecord("other",{note:otherText.trim()}); setOtherModal(false); setOtherText(""); }}
              style={{...st.submitBtn,fontSize:wide?20:15,padding:wide?16:12}} disabled={!otherText.trim()}>記録する</button>
            <button onClick={()=>setOtherModal(false)} style={st.cancelBtn}>キャンセル</button>
          </div>
        </div>
      )}
    </div>
  );
}

const st = {
  app:      { minHeight:"100vh", background:"#F4FAFE", fontFamily:"'Zen Maru Gothic','Hiragino Maru Gothic ProN','Hiragino Sans','Noto Sans JP',sans-serif", color:"#3A4A55" },
  alertBar: { background:"#FFF1C9", padding:"8px 16px", display:"flex", gap:12, flexWrap:"wrap", fontSize:13 },
  alertItem:{ fontWeight:700, color:"#8A6D1F" },
  header:   { background:"linear-gradient(90deg,#7EC8F0,#A6DCF5)", position:"sticky", top:0, zIndex:20, boxShadow:"0 2px 10px rgba(100,170,220,.25)" },
  headerIn: { maxWidth:520, margin:"0 auto", padding:"10px 14px", display:"flex", justifyContent:"space-between", alignItems:"center" },
  logo:     { fontSize:18, fontWeight:900, color:"white", textShadow:"0 1px 2px rgba(0,0,0,.1)" },
  nav:      { display:"flex", gap:4, background:"rgba(255,255,255,.35)", borderRadius:24, padding:3 },
  navBtn:   { padding:"6px 12px", border:"none", background:"transparent", borderRadius:20, fontSize:13, cursor:"pointer", color:"white", fontWeight:700, whiteSpace:"nowrap" },
  navActive:{ background:"white", color:"#3E8FC7" },
  opBtn:    { padding:"5px 10px", border:"2px solid", borderRadius:20, fontSize:11, fontWeight:900, cursor:"pointer", whiteSpace:"nowrap", boxShadow:"0 2px 6px rgba(0,0,0,.08)" },
  opTag:    { fontSize:10, fontWeight:800, color:"white", borderRadius:10, padding:"1px 8px", whiteSpace:"nowrap", display:"inline-block" },
  opChoice: { border:"3px solid", borderRadius:18, padding:"16px 8px", cursor:"pointer", display:"flex", flexDirection:"column", alignItems:"center", gap:6 },
  opPopup:  { background:"white", borderRadius:24, width:"calc(100% - 32px)", maxWidth:380, padding:22, display:"flex", flexDirection:"column", gap:14, boxShadow:"0 16px 48px rgba(60,100,130,.25)" },
  main:     { maxWidth:520, margin:"0 auto", padding:14 },
  section:  { display:"flex", flexDirection:"column", gap:14 },
  memoCard: { background:"#FFF6D9", border:"none", borderRadius:24, padding:16, display:"flex", flexDirection:"column", gap:10, boxShadow:"0 4px 14px rgba(230,180,80,.18)" },
  whoGrid:   { display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 },
  whoBtn:    { border:"3px solid", borderRadius:14, padding:"12px 6px", fontWeight:900, cursor:"pointer" },
  memoEditBtn:{ background:"white", border:"2px solid #EADFC4", borderRadius:20, padding:"5px 14px", fontSize:12, fontWeight:800, cursor:"pointer", color:"#8A6D1F" },
  sleepCard:{ border:"none", borderRadius:24, padding:16, display:"flex", flexDirection:"column", gap:12, boxShadow:"0 4px 14px rgba(124,111,205,.18)" },
  sleepTop: { display:"flex", alignItems:"center", gap:12 },
  sleepBtns:{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 },
  sleepBtn: { border:"none", borderRadius:16, padding:14, fontSize:15, fontWeight:900, cursor:"pointer", color:"white", transition:"all .15s", boxShadow:"0 3px 0 rgba(0,0,0,.12)" },
  catBlock: { background:"white", border:"none", borderRadius:20, padding:12, display:"flex", flexDirection:"column", gap:8, boxShadow:"0 4px 14px rgba(120,170,210,.14)" },
  catLabel: { fontSize:12, fontWeight:900, letterSpacing:.5 },
  catGrid:  { display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:8 },
  itemBtn:  { border:"none", borderRadius:16, padding:"12px 4px", cursor:"pointer", display:"flex", flexDirection:"column", alignItems:"center", gap:2, transition:"all .15s" },
  manualToggle:{ background:"white", border:"2px dashed #EBD3CA", borderRadius:16, padding:12, fontSize:14, color:"#8FA0AC", cursor:"pointer", width:"100%", fontWeight:700 },
  manualCard:  { background:"white", border:"none", borderRadius:20, padding:16, display:"flex", flexDirection:"column", gap:10, boxShadow:"0 4px 14px rgba(120,170,210,.14)" },
  chipBtn:     { padding:"7px 12px", border:"2px solid #EEE0DA", borderRadius:20, background:"white", cursor:"pointer", fontSize:13, fontWeight:800, color:"#3A4A55" },
  input:       { width:"100%", padding:"12px 14px", border:"2px solid #EEE0DA", borderRadius:14, fontSize:15, outline:"none", boxSizing:"border-box", background:"#FBFDFF", color:"#3A4A55" },
  inputLabel:  { fontSize:13, fontWeight:800, color:"#7A8A95" },
  submitBtn:   { background:"#3E8FC7", color:"white", border:"none", borderRadius:14, padding:14, fontSize:16, fontWeight:900, cursor:"pointer", boxShadow:"0 3px 0 rgba(0,0,0,.12)" },
  secTitle:  { fontSize:20, fontWeight:900, margin:0, color:"#3E8FC7" },
  empty:     { color:"#AEBBC5", textAlign:"center", padding:32 },
  dateGroup: { display:"flex", flexDirection:"column", gap:6, breakInside:"avoid", marginBottom:14 },
  homeWide:  { display:"grid", gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)", gap:24, alignItems:"start", width:"100%" },
  dateLabel: { fontSize:13, fontWeight:900, color:"#3E8FC7", letterSpacing:.5, padding:"4px 10px", background:"#E3F2FC", borderRadius:20, alignSelf:"flex-start" },
  row:       { background:"white", border:"none", borderLeft:"5px solid", borderRadius:14, padding:"11px 14px", display:"flex", alignItems:"center", gap:10, boxShadow:"0 2px 8px rgba(120,170,210,.12)" },
  rowInfo:   { flex:1, display:"flex", flexDirection:"column", gap:2 },
  rowRight:  { display:"flex", flexDirection:"column", alignItems:"flex-end", gap:3 },
  rowTime:   { fontSize:13, color:"#8FA0AC", whiteSpace:"nowrap", fontWeight:700 },
  delBtn:    { background:"none", border:"none", color:"#C5D3DC", cursor:"pointer", fontSize:18, padding:4 },
  badge:     { marginLeft:6, fontSize:12, background:"#E3F2FC", borderRadius:8, padding:"1px 8px", color:"#2B6FA3", fontWeight:800 },
  settingRow:{ background:"white", border:"none", borderRadius:20, padding:16, display:"flex", flexDirection:"column", gap:10, boxShadow:"0 4px 14px rgba(120,170,210,.14)" },
  logRow:    { background:"#F4FAFE", borderLeft:"4px solid", borderRadius:8, padding:"7px 10px", display:"flex", alignItems:"center", gap:8 },
  dangerZone:{ background:"#FFF0F0", border:"none", borderRadius:20, padding:16, display:"flex", flexDirection:"column", gap:8 },
  dangerBtn: { background:"white", border:"2px solid #E74C3C", borderRadius:12, padding:12, color:"#E74C3C", fontSize:14, fontWeight:800, cursor:"pointer" },
  overlay:   { position:"fixed", inset:0, background:"rgba(40,70,90,.45)", zIndex:50, display:"flex", alignItems:"flex-end", justifyContent:"center", backdropFilter:"blur(2px)" },
  modal:     { background:"white", borderRadius:"24px 24px 0 0", width:"100%", maxWidth:520, maxHeight:"70vh", overflow:"auto", padding:20, display:"flex", flexDirection:"column", gap:0 },
  modalTitle:{ fontSize:20, fontWeight:900, textAlign:"center", padding:"8px 0 14px", color:"#3E8FC7" },
  mlList:    { display:"flex", flexDirection:"column" },
  mlItem:    { padding:"15px 20px", border:"none", borderBottom:"1px solid #F5EDEA", background:"white", cursor:"pointer", fontSize:17, fontWeight:700, textAlign:"left", color:"#3A4A55" },
  cancelBtn: { marginTop:8, padding:14, border:"none", background:"#EAF3F9", borderRadius:14, fontSize:15, fontWeight:800, cursor:"pointer", color:"#7A8A95" },
};

const SUMMARY_TABS = [
  { key:"nursing", label:"食事" }, { key:"sleep", label:"睡眠" },
  { key:"excretion", label:"排泄" }, { key:"health", label:"体温" }, { key:"weight", label:"体重" }, { key:"all", label:"すべて" },
];
const TAB_ITEMS = {
  nursing:   [{ key:"breastfeed", label:"母乳", color:"#F08080", dot:true },{ key:"milk", label:"ミルク", color:"#F4A261", dot:true },{ key:"pumped", label:"搾母乳", color:"#FFB347", dot:true }],
  sleep:     [{ key:"__sleep__", label:"睡眠", color:"#7C6FCD", bar:true }],
  excretion: [{ key:"pee", label:"おしっこ", color:"#4ECDC4", dot:true },{ key:"poo", label:"うんち", color:"#C8A870", dot:true },{ key:"pee_poo", label:"両方", color:"#88B8A8", dot:true }],
  health:    [{ key:"temp", label:"体温", color:"#FF8C8C" }],
  all:       [{ key:"breastfeed", color:"#F08080", dot:true },{ key:"milk", color:"#F4A261", dot:true },{ key:"pee", color:"#4ECDC4", dot:true },{ key:"poo", color:"#C8A870", dot:true },{ key:"__sleep__", color:"#7C6FCD", bar:true }],
};

function get7Days() {
  const days=[];
  for(let i=6;i>=0;i--){ const d=new Date(); d.setDate(d.getDate()-i); days.push(d); }
  return days;
}

// ─── 比較（前週比・前月比） ───────────────────────────────────────
function sumRange(records, sleep, from, to) {
  const inR = (ts) => ts>=from && ts<to;
  const rs = records.filter(r=>inR(r.timestamp));
  const milk = rs.filter(r=>r.key==="milk").reduce((a,r)=>a+(r.ml||0),0);
  const pumped = rs.filter(r=>r.key==="pumped").reduce((a,r)=>a+(r.ml||0),0);
  const bf = rs.filter(r=>r.key==="breastfeed").length;
  const pee = rs.filter(r=>r.key==="pee"||r.key==="pee_poo").length;
  const poo = rs.filter(r=>r.key==="poo"||r.key==="pee_poo").length;
  const slpMin = Math.round(sleep.filter(s=>s.end&&inR(s.start)).reduce((a,s)=>a+(s.end-s.start),0)/60000);
  const temps = rs.filter(r=>r.key==="temp").map(r=>parseFloat(r.value)).filter(v=>!isNaN(v));
  const temp = temps.length? Math.round(temps.reduce((a,v)=>a+v,0)/temps.length*10)/10 : null;
  const days = Math.max(1, Math.round((to-from)/86400000));
  return { milk, pumped, bf, pee, poo, slpMin, temp, days };
}
function startOfDay(d){ const x=new Date(d); x.setHours(0,0,0,0); return x.getTime(); }
function getComparePeriods() {
  const now = Date.now();
  const tomorrow = startOfDay(now) + 86400000;
  const weekFrom = tomorrow - 7*86400000;
  const prevWeekFrom = weekFrom - 7*86400000;
  const d = new Date();
  const monthFrom = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const elapsed = tomorrow - monthFrom;
  const prevMonthFrom = new Date(d.getFullYear(), d.getMonth()-1, 1).getTime();
  return {
    week:  { cur:[weekFrom, tomorrow], prev:[prevWeekFrom, weekFrom], label:"直近7日", prevLabel:"その前の7日" },
    month: { cur:[monthFrom, tomorrow], prev:[prevMonthFrom, prevMonthFrom+elapsed], label:"今月（1日〜今日）", prevLabel:"前月の同じ日数" },
  };
}
const COMPARE_METRICS = {
  nursing:   [{k:"milk",label:"ミルク",unit:"ml",color:"#F4A261"},{k:"pumped",label:"搾母乳",unit:"ml",color:"#FFB347"},{k:"bf",label:"母乳",unit:"回",color:"#F08080"}],
  sleep:     [{k:"slpMin",label:"睡眠",unit:"分",color:"#7C6FCD",dur:true}],
  excretion: [{k:"pee",label:"おしっこ",unit:"回",color:"#4ECDC4"},{k:"poo",label:"うんち",unit:"回",color:"#C8A870"}],
  health:    [{k:"temp",label:"平均体温",unit:"℃",color:"#FF8C8C",avg:true}],
  all:       [{k:"milk",label:"ミルク",unit:"ml",color:"#F4A261"},{k:"bf",label:"母乳",unit:"回",color:"#F08080"},{k:"pee",label:"おしっこ",unit:"回",color:"#4ECDC4"},{k:"poo",label:"うんち",unit:"回",color:"#C8A870"},{k:"slpMin",label:"睡眠",unit:"分",color:"#7C6FCD",dur:true}],
};
function fmtMetric(v, m, fmtDur) {
  if(v==null) return "–";
  if(m.dur) return fmtDur(v*60000);
  return `${v}${m.unit}`;
}
function CompareCard({ title, sub, cur, prev, metrics, fmtDur, wide }) {
  return (
    <div style={{background:"white",border:"1px solid #E8E8E8",borderRadius:12,overflow:"hidden"}}>
      <div style={{padding:wide?"12px 16px":"10px 12px",borderBottom:"1px solid #F0F0F0",display:"flex",justifyContent:"space-between",alignItems:"baseline"}}>
        <span style={{fontSize:wide?16:14,fontWeight:700}}>{title}</span>
        <span style={{fontSize:wide?12:10,color:"#999"}}>{sub}</span>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1.2fr 1fr 1fr 1fr",fontSize:wide?11:10,color:"#999",padding:wide?"6px 16px":"6px 12px",borderBottom:"1px solid #F5F5F5"}}>
        <span/><span style={{textAlign:"right"}}>今回</span><span style={{textAlign:"right"}}>前回</span><span style={{textAlign:"right"}}>増減</span>
      </div>
      {metrics.map(m=>{
        const c=cur[m.k], p=prev[m.k];
        const perDayC = m.avg||c==null ? c : Math.round(c/cur.days*10)/10;
        const perDayP = m.avg||p==null ? p : Math.round(p/prev.days*10)/10;
        let diffTxt="–", diffColor="#999";
        if(c!=null&&p!=null){
          if(m.avg){ const d=Math.round((c-p)*10)/10; diffTxt=(d>0?"+":"")+d+m.unit; diffColor=d>0?"#E74C3C":d<0?"#2E86DE":"#999"; }
          else if(p>0){ const pct=Math.round((c-p)/p*100); diffTxt=(pct>0?"+":"")+pct+"%"; diffColor=pct>0?"#27AE60":pct<0?"#E67E22":"#999"; }
          else if(c>0){ diffTxt="NEW"; diffColor="#27AE60"; }
        }
        return (
          <div key={m.k} style={{display:"grid",gridTemplateColumns:"1.2fr 1fr 1fr 1fr",alignItems:"center",padding:wide?"10px 16px":"8px 12px",borderBottom:"1px solid #F5F5F5",fontSize:wide?15:13}}>
            <span style={{fontWeight:600,color:m.color}}>{m.label}</span>
            <span style={{textAlign:"right",fontWeight:700}}>{fmtMetric(c,m,fmtDur)}{!m.avg&&c!=null&&<span style={{display:"block",fontSize:wide?10:9,color:"#AAA",fontWeight:400}}>1日 {fmtMetric(perDayC,m,fmtDur)}</span>}</span>
            <span style={{textAlign:"right",color:"#777"}}>{fmtMetric(p,m,fmtDur)}{!m.avg&&p!=null&&<span style={{display:"block",fontSize:wide?10:9,color:"#BBB"}}>1日 {fmtMetric(perDayP,m,fmtDur)}</span>}</span>
            <span style={{textAlign:"right",fontWeight:700,color:diffColor}}>{diffTxt}</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── 24時間の時計グラフ ───────────────────────────────────────────
function polar(cx, cy, r, deg) {
  const rad = (deg - 90) * Math.PI / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}
function PieClock({ size, color, segs, emptyText }) {
  const cx = size/2, cy = size/2, R = size/2 - 24;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} style={{width:"100%",display:"block"}}>
      <circle cx={cx} cy={cy} r={R} fill="#FFFFFF" stroke="#DCE9F2" strokeWidth="1.5"/>
      {[...Array(24)].map((_,h)=>{
        const major = h%3===0;
        const [x1,y1]=polar(cx,cy,R,h*15);
        const [x2,y2]=polar(cx,cy,R-(major?8:4),h*15);
        return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} stroke={major?"#C6DCEC":"#EAF2F8"} strokeWidth="1"/>;
      })}
      {segs.map((sg,i)=>{
        if(sg.a2-sg.a1>=359.9) return <circle key={i} cx={cx} cy={cy} r={R} fill={color} opacity="0.85"/>;
        const [x1,y1]=polar(cx,cy,R,sg.a1);
        const [x2,y2]=polar(cx,cy,R,sg.a2);
        const large=(sg.a2-sg.a1)%360>180?1:0;
        return <path key={i} d={`M ${cx} ${cy} L ${x1} ${y1} A ${R} ${R} 0 ${large} 1 ${x2} ${y2} Z`} fill={color} opacity="0.85"/>;
      })}
      <circle cx={cx} cy={cy} r={R} fill="none" stroke="#DCE9F2" strokeWidth="1.5"/>
      {emptyText&&<text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontSize={size*0.062} fill="#AEBBC5" fontWeight="700">{emptyText}</text>}
      {[0,3,6,9,12,15,18,21].map(h=>{
        const [x,y]=polar(cx,cy,R+13,h*15);
        return <text key={h} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={size*0.052} fontWeight="700" fill="#9BACB8">{h}</text>;
      })}
    </svg>
  );
}

function TempLine({ size, points, color }) {
  const W = size, H = size;
  const padL = size*0.17, padR = size*0.06, padT = size*0.09, padB = size*0.13;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const vals = points.map(p=>p.v);
  let lo = vals.length ? Math.min(...vals) : 36.0;
  let hi = vals.length ? Math.max(...vals) : 37.5;
  lo = Math.floor((lo-0.3)*2)/2; hi = Math.ceil((hi+0.3)*2)/2;
  if (hi-lo < 1) hi = lo + 1;
  const X = (h) => padL + (h/24)*innerW;
  const Y = (v) => padT + (1-(v-lo)/(hi-lo))*innerH;
  const ticks = []; for(let v=lo; v<=hi+0.001; v+=0.5) ticks.push(Math.round(v*10)/10);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",display:"block"}}>
      {ticks.map(v=>(
        <g key={v}>
          <line x1={padL} y1={Y(v)} x2={W-padR} y2={Y(v)} stroke="#EAF2F8" strokeWidth="1"/>
          <text x={padL-4} y={Y(v)} textAnchor="end" dominantBaseline="central" fontSize={size*0.05} fill="#9BACB8" fontWeight="700">{v.toFixed(1)}</text>
        </g>
      ))}
      {[0,6,12,18,24].map(h=>(
        <text key={h} x={X(h)} y={H-padB+size*0.075} textAnchor="middle" fontSize={size*0.05} fill="#9BACB8" fontWeight="700">{h}</text>
      ))}
      <line x1={padL} y1={H-padB} x2={W-padR} y2={H-padB} stroke="#DCE9F2" strokeWidth="1.5"/>
      {points.length>1&&(
        <polyline fill="none" stroke={color} strokeWidth={size*0.016} strokeLinejoin="round" strokeLinecap="round"
          points={points.map(p=>`${X(p.h)},${Y(p.v)}`).join(" ")}/>
      )}
      {points.map((p,i)=>(
        <circle key={i} cx={X(p.h)} cy={Y(p.v)} r={size*0.026} fill={color} stroke="white" strokeWidth={size*0.012}/>
      ))}
      {points.length===0&&(
        <text x={W/2} y={H/2} textAnchor="middle" dominantBaseline="central" fontSize={size*0.062} fill="#AEBBC5" fontWeight="700">記録なし</text>
      )}
    </svg>
  );
}

// ─── 体重の推移グラフ ─────────────────────────────────────────────
function WeightChart({ records, wide }) {
  const COLOR = "#3FA982";
  const pts = records
    .filter(r=>r.key==="weight")
    .map(r=>{ const v=parseFloat(r.value); return { t:r.timestamp, g: r.unit==="kg" ? Math.round(v*1000) : Math.round(v) }; })
    .filter(p=>!isNaN(p.g) && p.g>0)
    .sort((a,b)=>a.t-b.t);
  const dTxt = (t)=>{ const d=new Date(t); return `${d.getMonth()+1}/${d.getDate()}`; };
  const card = { background:"white", borderRadius:20, padding:wide?20:14, boxShadow:"0 4px 14px rgba(120,170,210,.14)" };

  if(pts.length===0){
    return (
      <div style={{margin:"12px 14px 20px",...card,textAlign:"center",color:"#AEBBC5",fontWeight:700,padding:40}}>
        体重の記録がまだありません。記録タブの「⚖️ 体重」から入力するとここにグラフが出ます。
      </div>
    );
  }

  const W = wide?760:360, H = wide?340:250;
  const padL = wide?64:50, padR = wide?28:18, padT = 28, padB = 36;
  const innerW = W-padL-padR, innerH = H-padT-padB;
  const gs = pts.map(p=>p.g);
  let lo = Math.min(...gs), hi = Math.max(...gs);
  const span = Math.max(hi-lo, 200);
  const step = span>4000?1000:span>1600?500:span>800?200:100;
  lo = Math.floor((lo-step*0.5)/step)*step; hi = Math.ceil((hi+step*0.5)/step)*step;
  const t0 = pts[0].t, t1 = pts[pts.length-1].t;
  const X = (t)=> pts.length===1 || t1===t0 ? padL+innerW/2 : padL + (t-t0)/(t1-t0)*innerW;
  const Y = (g)=> padT + (1-(g-lo)/(hi-lo))*innerH;
  const ticks = []; for(let v=lo; v<=hi+1; v+=step) ticks.push(v);
  const labelIdx = new Set();
  {
    const gap = wide?58:44;
    let lastX = Infinity;
    for(let i=pts.length-1; i>=0; i--){
      const x = X(pts[i].t);
      if(lastX - x >= gap){ labelIdx.add(i); lastX = x; }
    }
  }
  const last = pts[pts.length-1], first = pts[0];
  const days = Math.max(1, Math.round((last.t-first.t)/86400000));
  const perDay = pts.length>1 ? Math.round((last.g-first.g)/days) : null;

  return (
    <div style={{margin:"12px 14px 20px",display:"flex",flexDirection:"column",gap:14}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8}}>
        {[
          { label:"最新", value:`${last.g.toLocaleString()}g`, sub:dTxt(last.t) },
          { label:"最初から", value: pts.length>1?`${last.g-first.g>=0?"+":""}${(last.g-first.g).toLocaleString()}g`:"–", sub: pts.length>1?`${days}日間`:"" },
          { label:"1日あたり", value: perDay!==null?`${perDay>=0?"+":""}${perDay}g`:"–", sub: pts.length>1?"平均":"" },
        ].map(c=>(
          <div key={c.label} style={{borderRadius:14,padding:wide?"12px 8px":"10px 6px",background:COLOR+"22",display:"flex",flexDirection:"column",alignItems:"center",gap:2}}>
            <span style={{fontSize:wide?13:10,color:"#7A8A95",fontWeight:700}}>{c.label}</span>
            <span style={{fontSize:wide?24:17,fontWeight:900,color:COLOR}}>{c.value}</span>
            <span style={{fontSize:wide?12:9,color:"#AEBBC5",fontWeight:700}}>{c.sub}</span>
          </div>
        ))}
      </div>
      <div style={card}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",display:"block"}}>
          {ticks.map(v=>(
            <g key={v}>
              <line x1={padL} y1={Y(v)} x2={W-padR} y2={Y(v)} stroke="#EAF2F8" strokeWidth="1"/>
              <text x={padL-8} y={Y(v)} textAnchor="end" dominantBaseline="central" fontSize={wide?13:11} fill="#9BACB8" fontWeight="700">{v.toLocaleString()}</text>
            </g>
          ))}
          <text x={padL-8} y={12} textAnchor="end" fontSize={wide?12:10} fill="#9BACB8" fontWeight="700">g</text>
          <line x1={padL} y1={H-padB} x2={W-padR} y2={H-padB} stroke="#DCE9F2" strokeWidth="1.5"/>
          {pts.length>1&&(
            <polyline fill="none" stroke={COLOR} strokeWidth={wide?3.5:3} strokeLinejoin="round" strokeLinecap="round"
              points={pts.map(p=>`${X(p.t)},${Y(p.g)}`).join(" ")}/>
          )}
          {pts.map((p,i)=>{
            const lab = labelIdx.has(i);
            return (
              <g key={`${p.t}_${i}`}>
                <circle cx={X(p.t)} cy={Y(p.g)} r={wide?6:5} fill={COLOR} stroke="white" strokeWidth="2.5"/>
                {lab&&<text x={X(p.t)} y={Y(p.g)-11} textAnchor="middle" fontSize={wide?13:11} fill="#2E7D62" fontWeight="900">{p.g.toLocaleString()}</text>}
                {lab&&<text x={X(p.t)} y={H-padB+18} textAnchor="middle" fontSize={wide?12:10} fill="#9BACB8" fontWeight="700">{dTxt(p.t)}</text>}
              </g>
            );
          })}
        </svg>
      </div>
      <div style={{...card,display:"flex",flexDirection:"column",gap:0}}>
        <div style={{fontSize:wide?16:13,fontWeight:900,color:"#5A6A75",paddingBottom:8}}>測定の記録</div>
        {[...pts].reverse().map((p,i,arr)=>{
          const prev = arr[i+1];
          const diff = prev ? p.g-prev.g : null;
          const dd = prev ? Math.max(1, Math.round((p.t-prev.t)/86400000)) : null;
          const d = new Date(p.t);
          return (
            <div key={`${p.t}_${i}`} style={{display:"grid",gridTemplateColumns:"1.1fr 1fr 1.4fr",alignItems:"center",padding:wide?"10px 4px":"8px 2px",borderTop:"1px solid #EAF2F8",fontSize:wide?15:13}}>
              <span style={{fontWeight:700,color:"#7A8A95"}}>{d.getFullYear()}/{d.getMonth()+1}/{d.getDate()}</span>
              <span style={{fontWeight:900,color:COLOR,textAlign:"right"}}>{p.g.toLocaleString()}g</span>
              <span style={{textAlign:"right",fontWeight:800,color:diff===null?"#C5D3DC":diff>=0?"#2E7D62":"#E67E22"}}>
                {diff===null?"–":`${diff>=0?"+":""}${diff.toLocaleString()}g`}
                {diff!==null&&<span style={{fontSize:wide?12:10,color:"#AEBBC5",fontWeight:700}}>（{dd}日で）</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SummaryView({ records, sleep, todayCount, todaySleepMs, fmtDur, SLEEP_C, wide, zoom=1 }) {
  const [tab, setTab] = useState("nursing");
  const [mode, setMode] = useState("clock");
  const [dayOffset, setDayOffset] = useState(0); // 0=今日, -1=昨日 ...
  const days = get7Days();
  const today = new Date().toDateString();
  const vw = typeof window!=="undefined" ? window.innerWidth/zoom : 520;
  const LEFT_W = wide?36:28;
  const COL_W = wide ? Math.max(44, Math.floor((vw - 40 - 28 - LEFT_W - 2) / 7)) : 44;
  const HOUR_H = wide?28:18, BAR_MAX_H = wide?180:100;
  const periods = getComparePeriods();
  const weekCur = sumRange(records, sleep, ...periods.week.cur);
  const weekPrev = sumRange(records, sleep, ...periods.week.prev);
  const monthCur = sumRange(records, sleep, ...periods.month.cur);
  const monthPrev = sumRange(records, sleep, ...periods.month.prev);
  const cmpMetrics = COMPARE_METRICS[tab]||[];

  const timeToY=(ts)=>{ const d=new Date(ts); return(d.getHours()+d.getMinutes()/60)*HOUR_H; };
  const tabItemDefs=TAB_ITEMS[tab]||[];

  return (
    <div style={{display:"flex",flexDirection:"column",gap:0,background:"transparent",minHeight:"100%"}}>
      <div style={{display:"flex",overflowX:"auto",borderBottom:"1px solid #E0E0E0",background:"white",position:"sticky",top:wide?92:96,zIndex:10,borderRadius:wide?12:0}}>
        {SUMMARY_TABS.map(t=>(
          <button key={t.key} onClick={()=>setTab(t.key)} style={{flex:"0 0 auto",padding:"10px 16px",border:"none",
            borderBottom:tab===t.key?"2.5px solid #4A90D9":"2.5px solid transparent",background:"transparent",
            cursor:"pointer",fontSize:wide?18:14,padding:wide?"14px 28px":"10px 16px",color:tab===t.key?"#3E8FC7":"#666",fontWeight:tab===t.key?700:400,fontFamily:"inherit"}}>{t.label}</button>
        ))}
      </div>
      {tab==="weight"&&<WeightChart records={records} wide={wide}/>}
      <div style={{display:tab==="weight"?"none":"flex",margin:"10px 14px 6px",background:"#F0F0F0",borderRadius:20,padding:3}}>
        {[["clock","🕐 1日の時計"],["time","📅 7日タイムライン"]].map(([k,l])=>(
          <button key={k} onClick={()=>setMode(k)} style={{flex:1,padding:"6px 0",border:"none",borderRadius:17,
            background:mode===k?"#3E8FC7":"transparent",color:mode===k?"white":"#555",
            fontWeight:600,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>{l}</button>
        ))}
      </div>
      {tab!=="weight"&&mode==="time"&&(
        <div style={{margin:"0 14px",background:"white",border:"1px solid #E8E8E8",borderRadius:12,overflow:"hidden"}}>
          <div style={{display:"flex",borderBottom:"1px solid #E8E8E8"}}>
            <div style={{width:LEFT_W,flexShrink:0}}/>
            {days.map((d,i)=>{ const isT=d.toDateString()===today; return(
              <div key={i} style={{width:COL_W,flexShrink:0,textAlign:"center",padding:"6px 0",fontSize:11,
                fontWeight:isT?700:400,color:isT?"#E03030":"#666",background:isT?"#FFF0F0":"transparent"}}>
                {d.getMonth()+1}/{d.getDate()}
              </div>
            );})}
          </div>
          <div style={{overflowY:"auto",maxHeight:420}}>
            <div style={{display:"flex"}}>
              <div style={{width:LEFT_W,flexShrink:0,position:"relative",height:24*HOUR_H}}>
                {[0,3,6,9,12,15,18,21].map(h=><div key={h} style={{position:"absolute",top:h*HOUR_H-7,right:2,fontSize:9,color:"#AAA"}}>{h}</div>)}
              </div>
              <div style={{flex:1,position:"relative",height:24*HOUR_H}}>
                {days.map((d,i)=>d.toDateString()===today&&<div key={i} style={{position:"absolute",left:i*COL_W,top:0,width:COL_W,height:24*HOUR_H,background:"rgba(255,180,180,.12)"}}/>)}
                {[0,3,6,9,12,15,18,21,24].map(h=><div key={h} style={{position:"absolute",left:0,right:0,top:h*HOUR_H,borderTop:h%6===0?"1px solid #DDD":"1px dashed #EBEBEB"}}/>)}
                {days.map((_,i)=><div key={i} style={{position:"absolute",left:i*COL_W,top:0,bottom:0,borderLeft:"1px solid #EBEBEB"}}/>)}
                {(tab==="sleep"||tab==="all")&&sleep.filter(s=>s.end).map(s=>{
                  const di=days.findIndex(d=>d.toDateString()===new Date(s.start).toDateString());
                  if(di<0) return null;
                  const y1=timeToY(s.start),y2=timeToY(s.end),h=Math.max(y2-y1,4);
                  return <div key={s.id} style={{position:"absolute",left:di*COL_W+4,width:COL_W-8,top:y1,height:h,background:"rgba(124,111,205,.35)",border:"1.5px solid #7C6FCD",borderRadius:4}}/>;
                })}
                {tabItemDefs.filter(ti=>ti.dot).map(ti=>records.filter(r=>r.key===ti.key).map(r=>{
                  const di=days.findIndex(d=>d.toDateString()===new Date(r.timestamp).toDateString());
                  if(di<0) return null;
                  return <div key={r.id} style={{position:"absolute",left:di*COL_W+COL_W/2-5,top:timeToY(r.timestamp)-5,width:10,height:10,borderRadius:"50%",background:ti.color,border:"1.5px solid white",boxShadow:"0 1px 3px rgba(0,0,0,.2)"}}/>;
                }))}
              </div>
            </div>
          </div>
          <div style={{padding:"8px 10px",borderTop:"1px solid #F0F0F0",display:"flex",gap:10,flexWrap:"wrap"}}>
            {tabItemDefs.map(ti=>(
              <span key={ti.key} style={{display:"flex",alignItems:"center",gap:4,fontSize:11,color:"#555"}}>
                <span style={{width:10,height:10,borderRadius:ti.bar?"2px":"50%",background:ti.color,display:"inline-block"}}/>{ti.label||""}
              </span>
            ))}
          </div>
        </div>
      )}
      {tab!=="weight"&&mode==="clock"&&(()=>{
        const base = new Date(); base.setHours(0,0,0,0);
        const dayStart = base.getTime() + dayOffset*86400000;
        const dayEnd = dayStart + 86400000;
        const inDay = (ts)=> ts>=dayStart && ts<dayEnd;
        const dLabel = dayOffset===0?"今日":dayOffset===-1?"昨日":new Intl.DateTimeFormat("ja-JP",{month:"numeric",day:"numeric"}).format(new Date(dayStart));
        const WEDGE = 9; // 点の記録の扇の幅（度）≒36分
        const degOfTs = (ts)=>{ const d=new Date(ts); return (d.getHours()+d.getMinutes()/60)/24*360; };
        const pointSegs = (keys)=> records
          .filter(r=>keys.includes(r.key)&&inDay(r.timestamp))
          .map(r=>{ const d=degOfTs(r.timestamp); return { a1:d-WEDGE/2, a2:d+WEDGE/2 }; });
        const sleepSegs = sleep.filter(sp=>sp.end&&sp.end>dayStart&&sp.start<dayEnd).map(sp=>{
          const s1=Math.max(sp.start,dayStart), s2=Math.min(sp.end,dayEnd);
          let a1=(s1-dayStart)/86400000*360, a2=(s2-dayStart)/86400000*360;
          if(a2-a1<1.5) a2=a1+1.5;
          return { a1, a2 };
        });
        const cnt = (keys)=>records.filter(r=>keys.includes(r.key)&&inDay(r.timestamp)).length;
        const mlSum = (key)=>records.filter(r=>r.key===key&&inDay(r.timestamp)).reduce((x,r)=>x+(r.ml||0),0);
        const daySleepMs = sleep.filter(sp=>sp.end&&sp.end>dayStart&&sp.start<dayEnd)
          .reduce((x,sp)=>x+(Math.min(sp.end,dayEnd)-Math.max(sp.start,dayStart)),0);
        const tempPts = records.filter(r=>r.key==="temp"&&inDay(r.timestamp))
          .map(r=>{ const d=new Date(r.timestamp); return { h:d.getHours()+d.getMinutes()/60, v:parseFloat(r.value) }; })
          .filter(p=>!isNaN(p.v)).sort((x,y)=>x.h-y.h);

        const ALL_CARDS = {
          milk:       { title:"🍼 ミルク",   color:"#F4A261", segs:()=>pointSegs(["milk"]),          sub:()=>`${mlSum("milk")}ml・${cnt(["milk"])}回` },
          pumped:     { title:"🥛 搾母乳",   color:"#FFB347", segs:()=>pointSegs(["pumped"]),        sub:()=>`${mlSum("pumped")}ml・${cnt(["pumped"])}回` },
          breastfeed: { title:"🤱 母乳",     color:"#F08080", segs:()=>pointSegs(["breastfeed"]),    sub:()=>{ const m=records.filter(r=>r.key==="breastfeed"&&inDay(r.timestamp)).reduce((x,r)=>x+(parseFloat(r.value)||0),0); return m>0?`${cnt(["breastfeed"])}回・${m}分`:`${cnt(["breastfeed"])}回`; } },
          pee:        { title:"💧 おしっこ", color:"#4ECDC4", segs:()=>pointSegs(["pee","pee_poo"]), sub:()=>`${cnt(["pee","pee_poo"])}回` },
          poo:        { title:"💩 うんち",   color:"#C8A870", segs:()=>pointSegs(["poo","pee_poo"]), sub:()=>`${cnt(["poo","pee_poo"])}回` },
          sleep:      { title:"😴 睡眠",     color:SLEEP_C,   segs:()=>sleepSegs,                    sub:()=>daySleepMs>0?fmtDur(daySleepMs):"0分" },
          temp:       { title:"🌡️ 体温",    color:"#FF8C8C", line:true,                             sub:()=>tempPts.length?`${tempPts[tempPts.length-1].v}℃`:"記録なし" },
        };
        const TAB_CARDS = {
          nursing:   ["milk","pumped","breastfeed"],
          sleep:     ["sleep"],
          excretion: ["pee","poo"],
          health:    ["temp"],
          all:       ["milk","breastfeed","pee","poo","sleep","temp"],
        };
        const keys = TAB_CARDS[tab]||TAB_CARDS.all;
        const cols = wide ? 3 : 2;
        const pxSize = wide ? 230 : 190;

        return (
          <div style={{margin:"0 14px",display:"flex",flexDirection:"column",gap:14}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:16}}>
              <button onClick={()=>setDayOffset(o=>o-1)} style={{border:"none",background:"white",borderRadius:12,padding:wide?"10px 18px":"8px 14px",fontSize:wide?18:15,fontWeight:900,cursor:"pointer",color:"#3E8FC7",boxShadow:"0 2px 8px rgba(120,170,210,.14)"}}>◀</button>
              <span style={{fontSize:wide?22:17,fontWeight:900,minWidth:wide?110:80,textAlign:"center"}}>{dLabel}</span>
              <button onClick={()=>setDayOffset(o=>Math.min(0,o+1))} disabled={dayOffset===0}
                style={{border:"none",background:"white",borderRadius:12,padding:wide?"10px 18px":"8px 14px",fontSize:wide?18:15,fontWeight:900,cursor:"pointer",color:dayOffset===0?"#CFE0EA":"#3E8FC7",boxShadow:"0 2px 8px rgba(120,170,210,.14)"}}>▶</button>
            </div>
            <div style={{display:"grid",gridTemplateColumns:`repeat(${cols},minmax(0,1fr))`,gap:wide?14:10,paddingBottom:8}}>
              {keys.map(k=>{
                const c = ALL_CARDS[k];
                const segs = c.line ? [] : c.segs();
                return (
                  <div key={k} style={{background:"white",borderRadius:18,padding:wide?14:12,boxShadow:"0 4px 14px rgba(120,170,210,.14)",display:"flex",flexDirection:"column",gap:6}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:6}}>
                      <span style={{fontSize:wide?16:13,fontWeight:900,color:c.color,whiteSpace:"nowrap"}}>{c.title}</span>
                      <span style={{fontSize:wide?13:11,fontWeight:800,color:"#7A8A95",whiteSpace:"nowrap"}}>{c.sub()}</span>
                    </div>
                    {c.line
                      ? <TempLine size={pxSize} points={tempPts} color={c.color}/>
                      : <PieClock size={pxSize} color={c.color} segs={segs} emptyText={segs.length?null:"記録なし"}/>}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
      {cmpMetrics.length>0&&(
        <div style={{margin:"16px 14px 20px",display:"grid",gridTemplateColumns:wide?"1fr 1fr":"1fr",gap:14}}>
          <CompareCard title="📅 前週比" sub={`${periods.week.label} vs ${periods.week.prevLabel}`} cur={weekCur} prev={weekPrev} metrics={cmpMetrics} fmtDur={fmtDur} wide={wide}/>
          <CompareCard title="🗓 前月比" sub={`${periods.month.label} vs ${periods.month.prevLabel}`} cur={monthCur} prev={monthPrev} metrics={cmpMetrics} fmtDur={fmtDur} wide={wide}/>
        </div>
      )}
    </div>
  );
}
