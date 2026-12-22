/* et.app — «Проєкт / Схема»: мобільний 2D-проєктувальник сантехніки й опалення.
   Чисте SVG/JS, без бібліотек. Працює і окремо (sa-master.pro/app/planner.html), і всередині et.app (?embed=1, обмін через postMessage).

   Модель креслення (projectSchema) — зберігається в об'єкті et.app як p.plumbPlan (окремо — у localStorage["sa_planner_draft"]):
   {
     schema:"sa.planner", version:2, units:"mm", grid:50, title, createdAt, updatedAt,
     floor:{ width, depth, showRoom,
       bg:{ w, h, scale, opacity } | null,                       підкладка-фото (саме фото — лише на телефоні: localStorage "sa_planner_bg[_<projectId>]")
       rooms:[{ id, name, points:[{x,y}] }],                       кімнати довільної форми (контур по точках); є кімнати — прямокутник не малюється
       doors:[{ id, room, edge, off, width, flip, out }],             двері/проєм: кімната ("" — прямокутник), номер стіни, відступ від її початку, ширина, мм
       fixtures:[{ id, type, catalogKey, x, y, rotation, hW, hS }],   x,y — центр, мм; hW/hS — висота виводу води / каналізації від чистої підлоги
       pipes:[{ id, system:"cold"|"hot"|"heat_s"|"heat_r"|"sewer", diameter, catalogKey,
                group, side, axis,                                 подвійна траса: дві паралельні лінії з однією віссю
                points:[{x,y}], segments:[{from,to,length}], length, bends:[{at, angle:90|45, catalogKey}] }] },
     walls:[{ id, name, length, height, items:[{ id, type, catalogKey, x, h, system?, diameter? }] }],
     bom:{ brand:"universal", reserve:0.10 }
   }
   Специфікація: кожна позиція має catalogKey (pipe_16, elbow_90_16, tee_20_16_20, wallplate_16_12…) → назва/артикул/ціна з planner-lib.json. */
(() => {
"use strict";

const QS = new URLSearchParams(location.search);
const EMBED = QS.get("embed") === "1" && window.parent !== window;
const DRAFT_KEY = "sa_planner_draft", LIB_KEY = "sa_planner_lib";
const GRID = 50, PAIR = 100, RESERVE = 0.10;
const SYS = {
  cold:   { label:"ХВП", color:"#1E6FE8", water:true, ins:"blue" },
  hot:    { label:"ГВП", color:"#E5322D", water:true, ins:"red" },
  heat_s: { label:"Опалення, подача", short:"Под.", color:"#E8590C", water:true, ins:"red" },
  heat_r: { label:"Опалення, обратка", short:"Обр.", color:"#7048E8", water:true, ins:"red" },
  sewer:  { label:"Каналізація", short:"Кан.", color:"#7A828C" }
};
const sysShort = s => SYS[s].short || SYS[s].label;
const MODES = {
  dual:  { label:"ХВП+ГВП", sys:["cold", "hot"] },
  cold:  { label:"ХВП", sys:["cold"] },
  hot:   { label:"ГВП", sys:["hot"] },
  heat:  { label:"Опалення", sys:["heat_s", "heat_r"] },
  sewer: { label:"Кан.", sys:["sewer"] }
};
const DIAMS = { water:[16, 20, 25], sewer:[50, 110] };
const diamsFor = mode => (mode === "sewer" ? DIAMS.sewer : DIAMS.water);

/* Прилади плану: розмір (ширина × глибина при 0°), висоти виводів (мм від чистої підлоги), 3D-габарит */
const FIX = {
  collector: { label:"Колекторна шафа", short:"Колектор", key:"collector_cabinet", w:600, h:150, hW:400, hS:null, z:[200, 800] },
  wc:        { label:"Інсталяція",      short:"Інсталяція", key:"installation_wc", w:500, h:700, hW:1050, hS:230, z:[0, 1120] },
  sink:      { label:"Умивальник",      short:"Умивальник", key:"sink",            w:600, h:450, hW:550, hS:500, z:[800, 850] },
  bath:      { label:"Ванна",           short:"Ванна",      key:"bathtub",         w:1700, h:750, hW:800, hS:100, z:[0, 550] },
  cabin:     { label:"Душова кабіна",   short:"Душ. кабіна", key:"shower_cabin",    w:900, h:900, hW:1100, hS:60, z:[0, 150] },
  shower:    { label:"Змішувач душу",   short:"Душ",        key:"shower_mixer",    w:200, h:100, hW:1100, hS:null, z:[1050, 1200] },
  drain:     { label:"Душовий трап",    short:"Трап",       key:"shower_drain",    w:150, h:150, hW:null, hS:0, z:[0, 15] },
  boiler:    { label:"Бойлер",          short:"Бойлер",     key:"boiler",          w:450, h:450, hW:1200, hS:null, z:[1200, 2000] },
  riser:     { label:"Стояк",           short:"Стояк",      key:"riser_110",       w:160, h:160, hW:300, hS:300, z:[0, 0] },
  radiator:  { label:"Радіатор",        short:"Радіатор",   key:"radiator",        w:800, h:100, hW:150, hS:null, z:[150, 650] },
  towel:     { label:"Рушникосушка",    short:"Рушник.",    key:"towel_rail",      w:500, h:100, hW:600, hS:null, z:[600, 1400] },
  mixer:     { label:"Вбудований змішувач", short:"Вбуд. змішувач", key:"mixer_concealed", w:160, h:100, hW:1100, hS:null, z:[1020, 1180] },
  ksink:     { label:"Кухонна мийка",   short:"Кух. мийка", key:"kitchen_sink",    w:600, h:500, hW:550, hS:500, z:[850, 900] },
  washer:    { label:"Пральна машина",  short:"Пральна",    key:"washer",          w:600, h:600, hW:900, hS:600, z:[0, 850], cold:true },
  dryer:     { label:"Сушильна машина", short:"Сушильна",   key:"dryer",           w:600, h:600, hW:null, hS:600, z:[0, 850] },
  dish:      { label:"Посудомийна машина", short:"Посудомийка", key:"dishwasher",  w:600, h:600, hW:500, hS:500, z:[0, 820], cold:true },
  stove:     { label:"Електроплита",    short:"Плита",      key:"stove",           w:600, h:600, hW:null, hS:null, z:[0, 850] },
  fridge:    { label:"Холодильник",     short:"Холодильник", key:"fridge",         w:600, h:650, hW:null, hS:null, z:[0, 1850] },
  valve:     { label:"Запірно-регулюючий вузол", short:"Вузол ЗРВ", key:"heat_valve_node", w:300, h:120, hW:300, hS:null, z:[200, 450] }
};
/* Радіатори: тип задає розмір, висоту підключення й позицію специфікації */
const RAD = {
  panel:  { label:"Настінний",       short:"Радіатор",    key:"radiator_panel",   w:800,  h:100, hW:150, z:[150, 650] },
  design: { label:"Дизайнерський",   short:"Диз. радіатор", key:"radiator_design", w:500,  h:100, hW:100, z:[100, 1800] },
  floor:  { label:"Підлоговий",      short:"Підл. радіатор", key:"radiator_floor", w:1000, h:250, hW:50,  z:[0, 400] },
  trench: { label:"Конвектор у підлозі", short:"Конвектор", key:"convector_trench", w:1500, h:250, hW:0,   z:[-110, 0] }
};
/* Бойлери: круглий або плаский */
const BOIL = {
  round: { label:"Круглий", short:"Бойлер",        key:"boiler",      w:450, h:450, hW:1200, z:[1200, 2000] },
  flat:  { label:"Плаский", short:"Плаский бойлер", key:"boiler_flat", w:550, h:280, hW:1300, z:[1300, 2300] }
};
function fdef(f){ const d = FIX[f.type];
  if(f.type === "boiler"){ const b = BOIL[f.kind] || BOIL.round; return { ...d, ...b, label:`Бойлер: ${b.label.toLowerCase()}` }; }
  if(f.type !== "radiator") return d; const r = RAD[f.kind] || RAD.panel; return { ...d, ...r, label:`Радіатор: ${r.label.toLowerCase()}` }; }
function fsize(f){ const d = fdef(f); return { w:f.w || d.w, h:f.d || d.h }; }
const SIZED = ["ksink", "washer", "dryer", "dish", "stove", "fridge", "cabin", "mixer", "wc", "sink", "bath", "radiator", "towel", "collector", "boiler", "shower", "drain", "valve"];
/* Елементи розгортки стіни */
const WITEM = {
  wp_cold: { label:"Водорозетка ХВП", short:"Розетка ХВП", w:60, h:60, defH:550, system:"cold", diameter:16, key:d => `wallplate_${d.diameter}_12` },
  wp_hot:  { label:"Водорозетка ГВП", short:"Розетка ГВП", w:60, h:60, defH:550, system:"hot", diameter:16, key:d => `wallplate_${d.diameter}_12` },
  mixer:   { label:"Вбудований змішувач", short:"Змішувач", w:160, h:160, defH:1100, key:() => "mixer_concealed" },
  frame:   { label:"Рама інсталяції", short:"Рама інст.", w:500, h:1120, defH:560, key:() => "installation_wc" },
  sew50:   { label:"Вивід каналізації Ø50", short:"Кан. Ø50", w:50, h:50, defH:500, system:"sewer", diameter:50, key:() => "sewer_outlet_50" },
  sew110:  { label:"Вивід каналізації Ø110", short:"Кан. Ø110", w:110, h:110, defH:230, system:"sewer", diameter:110, key:() => "sewer_outlet_110" },
  towel:   { label:"Рушникосушка", short:"Рушникосушка", w:500, h:800, defH:1100, key:() => "towel_rail" }
};

const $ = id => document.getElementById(id);
const svg = $("cv");
const uid = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
const now = () => new Date().toISOString();
const clone = o => JSON.parse(JSON.stringify(o));
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const snap = v => Math.round(v / GRID) * GRID;
const fmtM = mm => (mm / 1000).toFixed(1).replace(".", ",");
const numIn = v => Math.round(Number(String(v).replace(",", ".").replace(/[^\d.-]/g, "")));

/* ---------- Стан ---------- */
function newProject(){
  return { schema:"sa.planner", version:2, units:"mm", grid:GRID, title:"", createdAt:now(), updatedAt:now(),
    floor:{ width:2400, depth:1800, showRoom:true, bg:null, rooms:[], doors:[], fixtures:[], pipes:[] },
    walls:[newWall(1, 2400)], bom:{ brand:"universal", reserve:RESERVE } };
}
function newWall(n, length){ return { id:uid("w"), name:`Стіна ${n}`, length:length || 2400, height:2700, items:[] }; }
function normalize(p){
  if(!p || p.schema !== "sa.planner" || !p.floor || !Array.isArray(p.walls)) return newProject();
  p.version = 2;
  p.floor.showRoom = p.floor.showRoom !== false;
  p.floor.fixtures = (p.floor.fixtures || []).filter(f => FIX[f.type]);
  p.floor.fixtures.forEach(f => { const d = FIX[f.type]; if(f.hW === undefined) f.hW = d.hW; if(f.hS === undefined) f.hS = d.hS; });
  p.floor.rooms = (p.floor.rooms || []).filter(r => r && Array.isArray(r.points) && r.points.length >= 3).map(r => ({ id:r.id || uid("r"), name:String(r.name || "Кімната").slice(0, 40), points:r.points, ufh:r.ufh && r.ufh.step ? { step:r.ufh.step } : null }));
  p.floor.doors = (p.floor.doors || []).filter(d => d && Number.isFinite(d.edge) && d.width > 0);
  p.floor.pipes = (p.floor.pipes || []).filter(x => SYS[x.system] && Array.isArray(x.points) && x.points.length > 1);
  if(!p.walls.length) p.walls.push(newWall(1, p.floor.width));
  p.bom = Object.assign({ brand:"universal", reserve:RESERVE }, p.bom || {});
  return p;
}
let proj = EMBED ? newProject() : (() => { try{ return normalize(JSON.parse(localStorage.getItem(DRAFT_KEY) || "null")); }catch(e){ return newProject(); } })();
const S = {
  tab:"plan", wall:0, tool:"select", isoRoom:"", mode:"dual", diam:16, angle45:false, isoRot:0,
  sel:null, draft:null, calib:null, view:{},
  undo:[], redo:[],
  host:{ projectId:"", title:"", address:"", master:{}, cloud:false },   /* дані від et.app */
  ready:!EMBED, lib:null, bgImg:null
};

function bgKey(){ return "sa_planner_bg" + (S.host.projectId ? "_" + S.host.projectId : ""); }
function loadBg(){
  S.bgImg = null;
  try{ const b = JSON.parse(localStorage.getItem(bgKey()) || "null"); if(b && b.src) S.bgImg = b; }catch(e){}
}
let saveT = 0;
function save(){
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    proj.updatedAt = now();
    computeAll();
    if(EMBED) post({ type:"planner:save", plan:clone(proj) });
    else try{ localStorage.setItem(DRAFT_KEY, JSON.stringify(proj)); }catch(e){ toast("Не вдалося зберегти чернетку"); }
  }, EMBED ? 700 : 250);
}
function commit(){ S.undo.push(JSON.stringify(proj)); if(S.undo.length > 80) S.undo.shift(); S.redo = []; }
function undo(){
  if(S.draft){ S.draft.points.pop(); if(!S.draft.points.length) S.draft = null; return; }
  if(!S.undo.length) return;
  S.redo.push(JSON.stringify(proj)); proj = JSON.parse(S.undo.pop()); afterHistory();
}
function redo(){ if(!S.redo.length) return; S.undo.push(JSON.stringify(proj)); proj = JSON.parse(S.redo.pop()); afterHistory(); }
function afterHistory(){ if(S.wall >= wallList().length) S.wall = wallList().length - 1; if(S.sel && !selObj()) S.sel = null; save(); }

/* ---------- Геометрія ---------- */
function pipeGeometry(pipe){
  const pts = pipe.points, segments = [], bends = [];
  let length = 0;
  for(let i = 1; i < pts.length; i++){
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segments.push({ from:i - 1, to:i, length:Math.round(l) }); length += l;
  }
  for(let i = 1; i < pts.length - 1; i++){
    const a1 = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
    const a2 = Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x);
    let d = Math.abs((a2 - a1) * 180 / Math.PI) % 360; if(d > 180) d = 360 - d;
    if(d < 10) continue;
    const angle = d <= 67.5 ? 45 : 90;
    bends.push({ at:i, angle, catalogKey:pipe.system === "sewer" ? `sewer_bend_${angle === 90 ? 87 : 45}_${pipe.diameter}` : `elbow_${angle}_${pipe.diameter}` });
  }
  return { segments, length:Math.round(length), bends };
}
/* Прибрати короткі «гачки» на кінцях траси, що лежать у межах одного приладу (лишились від зсуву) */
function trimEndJogs(){
  const done = new Set();
  for(const p of proj.floor.pipes){
    const grp = groupOf(p), key = p.group || p.id; if(done.has(key)) continue; done.add(key);
    const base = pipeBase(p).map(q => ({ ...q })); let changed = false;
    const jog = (a, b) => Math.hypot(b.x - a.x, b.y - a.y) <= PAIR * 1.6 && fixtureAt(a) && fixtureAt(a) === fixtureAt(b);
    while(base.length > 2 && jog(base[base.length - 2], base[base.length - 1])){ base.pop(); changed = true; }
    while(base.length > 2 && jog(base[1], base[0])){ base.shift(); changed = true; }
    if(!changed) continue;
    for(const q of grp){
      if(q.group){ q.axis = base; q.points = offsetLine(base, q.side * PAIR / 2); joinEnds(q); }
      else q.points = base.map(x => ({ ...x }));
      Object.assign(q, pipeGeometry(q));
    }
  }
}
function computeAll(){
  for(const p of proj.floor.pipes){ Object.assign(p, pipeGeometry(p)); p.catalogKey = p.system === "sewer" ? `sewer_pipe_${p.diameter}` : `pipe_${p.diameter}`; }
  for(const f of proj.floor.fixtures) f.catalogKey = fdef(f).key;
  for(const w of proj.walls) for(const it of w.items) it.catalogKey = WITEM[it.type].key(it);
}
/* Паралельна лінія (зміщення з «косим» з'єднанням у кутах — працює для 90° і 45°) */
function offsetLine(pts, off){
  const n = pts.length, out = [];
  const dir = (a, b) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x:(b.x - a.x) / l, y:(b.y - a.y) / l }; };
  for(let i = 0; i < n; i++){
    const d1 = i > 0 ? dir(pts[i - 1], pts[i]) : null, d2 = i < n - 1 ? dir(pts[i], pts[i + 1]) : null;
    const n1 = d1 ? { x:-d1.y, y:d1.x } : null, n2 = d2 ? { x:-d2.y, y:d2.x } : null;
    let m;
    if(n1 && n2){ const dot = n1.x * n2.x + n1.y * n2.y, k = off / (1 + dot); m = { x:(n1.x + n2.x) * k, y:(n1.y + n2.y) * k }; }
    else { const nn = n1 || n2; m = { x:nn.x * off, y:nn.y * off }; }
    out.push({ x:Math.round(pts[i].x + m.x), y:Math.round(pts[i].y + m.y) });
  }
  return out;
}
/* ---------- Кімнати довільної форми ---------- */
const rooms = () => proj.floor.rooms || [];
const hasRooms = () => rooms().length > 0;
function polyArea(pts){ let a = 0; for(let i = 0; i < pts.length; i++){ const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return a / 2; }
function polyLabelPt(pts){
  /* центр мас; якщо він поза кімнатою (Г-подібна) — середина найширшого горизонтального перерізу */
  const A = polyArea(pts) || 1; let cx = 0, cy = 0;
  for(let i = 0; i < pts.length; i++){ const p = pts[i], q = pts[(i + 1) % pts.length], c = p.x * q.y - q.x * p.y; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c; }
  const c = { x:cx / (6 * A), y:cy / (6 * A) };
  if(inPoly(c, pts)) return c;
  const ys = pts.map(p => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best = c, bw = 0;
  for(let i = 1; i < 10; i++){
    const y = y0 + (y1 - y0) * i / 10, xs = [];
    for(let j = 0; j < pts.length; j++){ const p = pts[j], q = pts[(j + 1) % pts.length]; if((p.y > y) !== (q.y > y)) xs.push(p.x + (y - p.y) * (q.x - p.x) / (q.y - p.y)); }
    xs.sort((a, b) => a - b);
    for(let j = 0; j + 1 < xs.length; j += 2) if(xs[j + 1] - xs[j] > bw){ bw = xs[j + 1] - xs[j]; best = { x:(xs[j] + xs[j + 1]) / 2, y }; }
  }
  return best;
}
function inPoly(pt, pts){
  let ins = false;
  for(let i = 0, j = pts.length - 1; i < pts.length; j = i++){ const a = pts[i], b = pts[j]; if((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) ins = !ins; }
  return ins;
}
/* Межі креслення: кімнати (або прямокутник) + фото-підкладка */
function contentBox(){
  const F = proj.floor;
  let x0 = 0, y0 = 0, x1 = F.width, y1 = F.depth;
  if(hasRooms()){ const pts = rooms().flatMap(r => r.points); x0 = Math.min(x0, ...pts.map(p => p.x)); y0 = Math.min(y0, ...pts.map(p => p.y)); x1 = Math.max(x1, ...pts.map(p => p.x)); y1 = Math.max(y1, ...pts.map(p => p.y)); }   /* робоче поле (розміри) + кімнати */
  if(F.bg && S.bgImg){ x0 = Math.min(x0, 0); y0 = Math.min(y0, 0); x1 = Math.max(x1, F.bg.w * F.bg.scale); y1 = Math.max(y1, F.bg.h * F.bg.scale); }
  return { x0, y0, x1, y1 };
}
const WALL_T = 100;   /* умовна товщина стіни на кресленні */
/* ---------- Тепла підлога (по кімнаті) ---------- */
const UFH_LOOP = 90000;   /* мм труби на один контур, не більше */
function ufhCalc(r){
  if(!r || !r.ufh) return null;
  let area = Math.abs(polyArea(r.points)) / 1e6;
  for(const f of proj.floor.fixtures){
    if(!["bath", "wc", "collector", "shower"].includes(f.type) && !(f.type === "radiator" && (f.kind === "floor" || f.kind === "trench"))) continue;
    if(!inPoly({ x:f.x, y:f.y }, r.points)) continue;
    const b = fixBox(f); area -= b.w * b.h / 1e6;
  }
  area = Math.max(0, area);
  const col = proj.floor.fixtures.find(f => f.type === "collector"), c = polyLabelPt(r.points);
  const lead = col ? 2 * (Math.abs(col.x - c.x) + Math.abs(col.y - c.y)) : 0;
  const len = area * 1e6 / r.ufh.step + lead;
  let perim = 0; r.points.forEach((p, i) => { const q = r.points[(i + 1) % r.points.length]; perim += Math.hypot(q.x - p.x, q.y - p.y); });
  return { area, len, perim, loops:Math.max(1, Math.ceil(len / UFH_LOOP)), lead };
}
function ufhSvg(r, k){
  const s = 1 / k, st = r.ufh.step, xs = r.points.map(p => p.x), ys = r.points.map(p => p.y);
  const x0 = Math.min(...xs) + 100, x1 = Math.max(...xs) - 100, y0 = Math.min(...ys) + 100, y1 = Math.max(...ys) - 100;
  let d = "", i = 0;
  for(let y = y0; y <= y1; y += st, i++) d += i ? `${i % 2 ? `H${x1}` : `H${x0}`}V${Math.min(y + st, y1)}` : `M${x0} ${y}H${x1}V${Math.min(y + st, y1)}`;
  const id = "uf" + r.id;
  return `<clipPath id="${id}"><polygon points="${r.points.map(p => `${p.x},${p.y}`).join(" ")}"/></clipPath><path d="${d}" clip-path="url(#${id})" fill="none" stroke="#E8590C" stroke-opacity=".55" stroke-width="${Math.max(16, 1.2 * s)}"/>`;
}
function setUfh(v){
  const r = selObj(); if(!r || S.sel.kind !== "room") return;
  commit();
  if(v === "off") r.ufh = null; else r.ufh = { step:+v || 150 };
  save(); ui();
  const u = ufhCalc(r); if(u) toast(`Тепла підлога: ${u.area.toFixed(1).replace(".", ",")} м² · труба ≈ ${fmtM(u.len)} м · контурів: ${u.loops}`, 3200);
}
/* ---------- Двері / проєми ---------- */
const doors = () => proj.floor.doors || (proj.floor.doors = []);
function doorPoly(d){
  if(d.room){ const r = rooms().find(x => x.id === d.room); return r ? r.points : null; }
  const F = proj.floor; return [{ x:0, y:0 }, { x:F.width, y:0 }, { x:F.width, y:F.depth }, { x:0, y:F.depth }];
}
function doorGeo(d){
  const P = doorPoly(d); if(!P || d.edge >= P.length) return null;
  const p = P[d.edge], q = P[(d.edge + 1) % P.length], L = Math.hypot(q.x - p.x, q.y - p.y); if(L < 50) return null;
  const u = { x:(q.x - p.x) / L, y:(q.y - p.y) / L }, w = Math.min(d.width, L), off = Math.max(0, Math.min(L - w, d.off));
  let n = { x:-u.y, y:u.x };
  const m = { x:p.x + u.x * (off + w / 2), y:p.y + u.y * (off + w / 2) };
  if(!inPoly({ x:m.x + n.x * 40, y:m.y + n.y * 40 }, P)) n = { x:-n.x, y:-n.y };   /* n — усередину кімнати */
  const a = { x:p.x + u.x * off, y:p.y + u.y * off }, b = { x:a.x + u.x * w, y:a.y + u.y * w };
  return { p, q, L, u, n, a, b, w, off };
}
function doorSvg(d, k, exp){
  const G = doorGeo(d); if(!G) return "";
  const s = 1 / k, T = d.room ? WALL_T / 2 + 4 : WALL_T + 4, { a, b, n, u, w } = G;
  const sel = !exp && S.sel && S.sel.kind === "door" && S.sel.id === d.id, col = "#3A3F47";
  const q = (P, t) => `${P.x + n.x * t},${P.y + n.y * t}`;
  const t0 = -T, t1 = d.room ? T : 4;
  let o = `<g data-kind="door" data-id="${d.id}">`;
  o += `<polygon points="${q(a, t0)} ${q(b, t0)} ${q(b, t1)} ${q(a, t1)}" fill="${exp ? "#fff" : "#F7F9FC"}"/>`;
  if(d.kind === "window"){
    if(sel) o += `<path d="M${a.x} ${a.y}L${b.x} ${b.y}" stroke="#0A84FF" stroke-opacity=".3" stroke-width="${T * 2 + 14 * s}"/>`;
    [t0, (t0 + t1) / 2 - (d.room ? 0 : 0), t1].forEach((t, i) => { o += `<path d="M${q(a, t)}L${q(b, t)}" stroke="${i === 1 ? "#5AC8FA" : col}" stroke-width="${(i === 1 ? 2.4 : 1.3) * s}"/>`; });
    o += `<path d="M${q(a, t0)}L${q(a, t1)}M${q(b, t0)}L${q(b, t1)}" stroke="${col}" stroke-width="${1.5 * s}"/>`;
    if(!exp) o += `<polygon points="${q(a, t0 - 60)} ${q(b, t0 - 60)} ${q(b, t1 + 60)} ${q(a, t1 + 60)}" fill="transparent"/>`;
    o += `</g>`;
    const lab = { x:(a.x + b.x) / 2 - n.x * (T + 18 * s), y:(a.y + b.y) / 2 - n.y * (T + 18 * s) };
    const vert = Math.abs(u.y) > Math.abs(u.x), txt = `${Math.round(w)}`, tw = (txt.length * 7.5 + 14) * s;
    if(sel) o += `<g data-dim="dw" transform="translate(${lab.x} ${lab.y})${vert ? " rotate(-90)" : ""}"><rect x="${-tw / 2 - 4 * s}" y="${-13 * s}" width="${tw + 8 * s}" height="${26 * s}" rx="${6 * s}" fill="#0A84FF"/><text y="${4.5 * s}" font-size="${12.5 * s}" font-weight="800" text-anchor="middle" fill="#fff">${txt}</text></g>`;
    else if(k * w > 40) o += label(lab.x, lab.y + (vert ? 0 : 4 * s), d.full ? `${txt} · в підлогу` : `${txt} · підв. ${d.sill}`, k, { size:9.5, color:"#3A3F47", rot:vert ? -90 : 0 });
    if(sel && G.off * k > 40){ const c = { x:G.p.x - n.x * (T + 18 * s), y:G.p.y - n.y * (T + 18 * s) }; o += dim(c.x, c.y, c.x + u.x * G.off, c.y + u.y * G.off, `${Math.round(G.off)}`, k, { edit:"do" }); }
    return o;
  }
  const H = d.flip ? b : a, E = d.flip ? a : b, dir = d.out ? -1 : 1;
  const tip = { x:H.x + n.x * w * dir, y:H.y + n.y * w * dir };
  const sweep = ((tip.x - H.x) * (E.y - H.y) - (tip.y - H.y) * (E.x - H.x)) > 0 ? 1 : 0;
  if(sel) o += `<path d="M${H.x} ${H.y}L${tip.x} ${tip.y}M${a.x} ${a.y}L${b.x} ${b.y}" stroke="#0A84FF" stroke-opacity=".3" stroke-width="${14 * s}" stroke-linecap="round"/>`;
  o += `<path d="M${H.x} ${H.y}L${tip.x} ${tip.y}" stroke="${col}" stroke-width="${(sel ? 3 : 2.2) * s}"/>`;
  o += `<path d="M${tip.x} ${tip.y}A${w} ${w} 0 0 ${sweep} ${E.x} ${E.y}" fill="none" stroke="${col}" stroke-width="${1.1 * s}" stroke-dasharray="${5 * s} ${4 * s}"/>`;
  o += `<path d="M${q(a, t0)}L${q(a, t1)}M${q(b, t0)}L${q(b, t1)}" stroke="${col}" stroke-width="${1.5 * s}"/>`;
  if(!exp) o += `<polygon points="${q(a, -T)} ${q(b, -T)} ${q(b, w * dir > 0 ? w : T)} ${q(a, w * dir > 0 ? w : T)}" fill="transparent"/>`;
  o += `</g>`;
  /* ширина проєму — синя цифра (натиснути — ввести), і відступ від кута */
  const lab = { x:(a.x + b.x) / 2 - n.x * (T + 18 * s), y:(a.y + b.y) / 2 - n.y * (T + 18 * s) };
  const vert = Math.abs(u.y) > Math.abs(u.x), txt = `${Math.round(w)}`, tw = (txt.length * 7.5 + 14) * s;
  if(sel) o += `<g data-dim="dw" transform="translate(${lab.x} ${lab.y})${vert ? " rotate(-90)" : ""}"><rect x="${-tw / 2 - 4 * s}" y="${-13 * s}" width="${tw + 8 * s}" height="${26 * s}" rx="${6 * s}" fill="#0A84FF"/><text y="${4.5 * s}" font-size="${12.5 * s}" font-weight="800" text-anchor="middle" fill="#fff">${txt}</text></g>`;
  else if(k * w > 40) o += label(lab.x, lab.y + (vert ? 0 : 4 * s), txt, k, { size:10, color:"#3A3F47", rot:vert ? -90 : 0 });
  if(sel && G.off * k > 40){
    const c = { x:G.p.x - n.x * (T + 18 * s), y:G.p.y - n.y * (T + 18 * s) };
    o += dim(c.x, c.y, c.x + u.x * G.off, c.y + u.y * G.off, `${Math.round(G.off)}`, k, { edit:"do" });
  }
  return o;
}
/* Найближча стіна (будь-якої кімнати або прямокутника) до точки */
function nearestEdge(w){
  const polys = hasRooms() ? rooms().map(r => [r.id, r.points]) : proj.floor.showRoom ? [["", doorPoly({ room:"" })]] : [];
  let best = null;
  for(const [id, P] of polys) P.forEach((p, i) => { const q = P[(i + 1) % P.length], r = distToSeg(w, p, q); if(!best || r.d < best.d) best = { room:id, edge:i, d:r.d, t:r.t, L:Math.hypot(q.x - p.x, q.y - p.y) }; });
  return best;
}
function addDoor(kind){
  const win = kind === "window";
  const e = nearestEdge(S.sel && S.sel.kind === "room" ? polyLabelPt(selObj().points) : viewCenter());
  if(!e){ toast("Спершу задайте кімнату — «Кімната» або розміри"); return; }
  commit();
  const width = Math.min(win ? 1200 : 800, Math.max(300, e.L - 100)), d = { id:uid("d"), room:e.room, edge:e.edge, off:snap(Math.max(0, e.L * e.t - width / 2)), width, flip:false, out:false };
  if(win){ d.kind = "window"; d.sill = 850; d.height = 1500; }
  /* не накладати на інший проєм тієї ж стіни: ставимо поруч, якщо є місце */
  const busy = doors().filter(o => (o.room || "") === (d.room || "") && o.edge === d.edge).map(o => [o.off, o.off + o.width]);
  const hit = () => busy.some(([x0, x1]) => d.off < x1 + 100 && d.off + d.width > x0 - 100);
  if(hit()){ const cand = busy.map(([, x1]) => x1 + 200).concat(busy.map(([x0]) => x0 - 200 - d.width)).filter(x => x >= 0 && x + d.width <= e.L); for(const c of cand){ d.off = snap(c); if(!hit()) break; } }
  doors().push(d); S.tool = "select"; S.draft = null; S.sel = { kind:"door", id:d.id };
  save(); ui(); toast(`${win ? "Вікно" : "Двері"}: перетягніть уздовж стіни, синя цифра — ширина проєму`);
}
function setDoor(k, v){
  const d = selObj(); if(!d || S.sel.kind !== "door") return;
  if(k === "flip" || k === "out"){ commit(); d[k] = !d[k]; save(); ui(); return; }
  if(k === "full"){ commit(); d.full = !d.full; save(); ui(); return; }
  if(k === "sill" || k === "height"){ const n = numIn(v); if(!Number.isFinite(n) || n < 0 || n > 4000){ ctx(); return; } commit(); d[k] = n; d.full = false; save(); ui(); return; }
  const n = numIn(v); if(!Number.isFinite(n) || n < (k === "width" ? 300 : 0) || n > 5000){ toast(k === "width" ? "Ширина проєму — від 300 мм" : "Вкажіть мм"); ctx(); return; }
  commit(); d[k] = n;
  const G = doorGeo(d); if(G){ d.width = Math.min(d.width, Math.round(G.L)); d.off = Math.max(0, Math.min(Math.round(G.L - d.width), d.off)); }
  save(); ui();
}
/* Гільзи: де траса перетинає стіну кімнати (обидві грані однієї стіни між кімнатами — одна гільза) */
function segX(a, b, c, d){
  const r = { x:b.x - a.x, y:b.y - a.y }, q = { x:d.x - c.x, y:d.y - c.y }, den = r.x * q.y - r.y * q.x;
  if(Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.y - (c.y - a.y) * q.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1 ? t : null;
}
function sleeves(){
  const out = [];
  if(!hasRooms()) return out;
  const edges = rooms().flatMap(r => r.points.map((p, i) => [p, r.points[(i + 1) % r.points.length]]));
  for(const p of proj.floor.pipes){
    const hits = [];
    let run = 0;
    for(let i = 1; i < p.points.length; i++){
      const a = p.points[i - 1], b = p.points[i], L = Math.hypot(b.x - a.x, b.y - a.y);
      for(const [c, d] of edges){ const t = segX(a, b, c, d); if(t != null) hits.push({ at:run + t * L, x:a.x + (b.x - a.x) * t, y:a.y + (b.y - a.y) * t, ang:Math.atan2(b.y - a.y, b.x - a.x) }); }
      run += L;
    }
    hits.sort((u, v) => u.at - v.at);
    let last = -1e9;
    const gaps = doors().filter(d => d.kind !== "window").map(doorGeo).filter(Boolean);
    for(const h of hits){ if(gaps.some(G => distToSeg(h, G.a, G.b).d < 5)) continue; if(h.at - last > WALL_T * 2.5){ out.push({ ...h, d:p.diameter, system:p.system, n:1 }); last = h.at; } else { const o = out[out.length - 1]; o.x = (o.x + h.x) / 2; o.y = (o.y + h.y) / 2; } }
  }
  return out;
}

function fixBox(f){ const d = fsize(f), r = f.rotation % 180 !== 0; return { w:r ? d.h : d.w, h:r ? d.w : d.h }; }
/* Кінець труби біля приладу (у його габариті + 80 мм) */
function fixtureAt(pt){
  let best = null, bd = Infinity;
  for(const f of proj.floor.fixtures){
    const b = fixBox(f);
    const dx = Math.abs(pt.x - f.x) - b.w / 2, dy = Math.abs(pt.y - f.y) - b.h / 2;
    const d = Math.max(dx, dy);
    if(d <= 80 && d < bd){ bd = d; best = f; }
  }
  return best;
}
function distToSeg(p, a, b){
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return { d:Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)), t };
}

/* ---------- Специфікація (BOM) ---------- */
const GEN = [
  [/^pipe_(\d+)$/, m => `Труба металопластикова Ø${m[1]}`, "м", "Труби"],
  [/^insul_blue_(\d+)$/, m => `Теплоізоляція синя для труби Ø${m[1]}`, "м", "Теплоізоляція"],
  [/^insul_red_(\d+)$/, m => `Теплоізоляція червона для труби Ø${m[1]}`, "м", "Теплоізоляція"],
  [/^elbow_(90|45)_(\d+)$/, m => `Кутник ${m[1]}° Ø${m[2]}`, "шт", "Фітинги"],
  [/^tee_(\d+)_(\d+)_(\d+)$/, m => `Трійник ${m[1]}×${m[2]}×${m[3]}`, "шт", "Фітинги"],
  [/^coupling_(\d+)$/, m => `Муфта Ø${m[1]}`, "шт", "Фітинги"],
  [/^reducer_(\d+)_(\d+)$/, m => `Перехідна муфта Ø${m[1]}→Ø${m[2]}`, "шт", "Фітинги"],
  [/^wallplate_(\d+)_12$/, m => `Водорозетка Ø${m[1]} × Rp 1/2″`, "шт", "Підключення приладів"],
  [/^rad_conn_(\d+)$/, m => `Підключення радіатора Ø${m[1]} (кутник на євроконус)`, "шт", "Підключення приладів"],
  [/^collector_adapter_(\d+)$/, m => `Євроконус на колектор Ø${m[1]}`, "шт", "Колектор"],
  [/^collector_(\d+)$/, m => `Колектор на ${m[1]} вих.`, "шт", "Колектор"],
  [/^collector_cabinet$/, () => "Колекторна шафа", "шт", "Колектор"],
  [/^sewer_pipe_(\d+)$/, m => `Труба каналізаційна Ø${m[1]}`, "м", "Каналізація"],
  [/^sewer_bend_(87|45)_(\d+)$/, m => `Відвід каналізаційний ${m[1]}° Ø${m[2]}`, "шт", "Каналізація"],
  [/^sewer_tee_(\d+)_(\d+)$/, m => `Трійник каналізаційний ${m[1]}×${m[2]}`, "шт", "Каналізація"],
  [/^sewer_coupling_(\d+)$/, m => `Муфта каналізаційна Ø${m[1]}`, "шт", "Каналізація"],
  [/^sewer_reducer_(\d+)_(\d+)$/, m => `Редукція каналізаційна ${m[1]}×${m[2]}`, "шт", "Каналізація"],
  [/^installation_wc$/, () => "Інсталяція для підвісного унітазу", "шт", "Інсталяції, трапи, змішувачі"],
  [/^shower_drain$/, () => "Душовий трап", "шт", "Інсталяції, трапи, змішувачі"],
  [/^mixer_concealed$/, () => "Вбудований змішувач (прихована частина)", "шт", "Інсталяції, трапи, змішувачі"],
  [/^radiator_panel$/, () => "Радіатор настінний (панельний)", "шт", "Опалення"],
  [/^radiator_design$/, () => "Радіатор дизайнерський", "шт", "Опалення"],
  [/^radiator_floor$/, () => "Радіатор підлоговий", "шт", "Опалення"],
  [/^convector_trench$/, () => "Конвектор внутрішньопідлоговий", "шт", "Опалення"],
  [/^heat_valve_node$/, () => "Запірно-регулюючий вузол (трійникова система)", "шт", "Опалення"],
  [/^ufh_pipe_16$/, () => "Труба для теплої підлоги PE-Xa / PE-RT 16×2,0", "м", "Тепла підлога"],
  [/^ufh_insulation$/, () => "Теплоізоляційні мати під теплу підлогу", "м²", "Тепла підлога"],
  [/^ufh_damper$/, () => "Демпферна стрічка", "м", "Тепла підлога"],
  [/^ufh_collector_(\d+)$/, m => `Колектор теплої підлоги на ${m[1]} контур(и)`, "шт", "Тепла підлога"],
  [/^ufh_mixing$/, () => "Змішувальний вузол теплої підлоги", "шт", "Тепла підлога"],
  [/^ufh_adapter_16$/, () => "Євроконус 16×2,0 на колектор теплої підлоги", "шт", "Тепла підлога"],
  [/^sleeve_(\d+)$/, m => `Гільза для проходу труби Ø${m[1]} крізь стіну`, "шт", "Гільзи"]
];
const CATS = ["Труби", "Теплоізоляція", "Фітинги", "Гільзи", "Підключення приладів", "Колектор", "Каналізація", "Опалення", "Тепла підлога", "Інсталяції, трапи, змішувачі"];
function genItem(key){
  for(const [re, name, unit, cat] of GEN){ const m = key.match(re); if(m) return { name:name(m), unit, cat }; }
  return { name:key, unit:"шт", cat:"Фітинги" };
}
const BRAND_FREE = /^(sewer_|insul_|installation_|shower_|mixer_|sleeve_|collector_cabinet|radiator_|convector_|heat_valve|ufh_)/;   /* бренд не залежить від системи труб */
function libSystems(){ return (S.lib && S.lib.systems) || { universal:{ title:"Універсальна", currency:"UAH", items:{} } }; }
function itemInfo(key, brand){
  const g = genItem(key), sys = libSystems(), b = sys[brand] || sys.universal || {};
  const src = (!BRAND_FREE.test(key) && b.items && b.items[key]) || (sys.universal && sys.universal.items && sys.universal.items[key]) || null;
  const branded = !BRAND_FREE.test(key) && brand !== "universal";
  return {
    key, cat:g.cat,
    name:(src && src.name) || (branded ? `${b.title || brand} — ${g.name}` : g.name),
    article:(src && src.article) || "", unit:(src && src.unit) || g.unit,
    price:Number(src && src.price) || 0, currency:(src && src.currency) || b.currency || "UAH"
  };
}
/* Аналіз трас: повертає {key: qty} + нотатки */
function computeBom(){
  computeAll();
  const F = proj.floor, q = {}, notes = [];
  const add = (k, n = 1) => { q[k] = (q[k] || 0) + n; };
  const lenBy = {};               /* catalogKey труби → мм */
  const insBy = {};
  const colOut = new Map();       /* колектор+система → кількість виходів */
  let free = 0;
  const pairDone = new Set();
  for(const p of F.pipes){
    const water = SYS[p.system].water;
    let len = p.length;
    for(const b of p.bends) add(b.catalogKey);
    [0, p.points.length - 1].forEach(idx => {
      const pt = p.points[idx];
      const fx = fixtureAt(pt);
      if(fx){
        const H = water ? fx.hW : fx.hS;
        if(fx.type === "collector"){
          if(water){ add(`collector_adapter_${p.diameter}`); colOut.set(fx.id + "|" + p.system, (colOut.get(fx.id + "|" + p.system) || 0) + 1); len += Number(fx.hW) || 0; add(`elbow_90_${p.diameter}`); }
          return;
        }
        if(fx.type === "riser"){
          if(water){ add(`coupling_${p.diameter}`); }
          else add(`sewer_tee_110_${p.diameter}`);
          return;
        }
        if(fx.type === "drain"){ return; }   /* трап має власний вихід */
        if(H > 0){ len += H; add(water ? `elbow_90_${p.diameter}` : `sewer_bend_87_${p.diameter}`); }   /* підйом із підлоги на стіну */
        if(fx.type === "valve" || fx.type === "mixer") return;   /* у змішувача — власні вхідні патрубки */   /* вузол має власні з'єднання */
        if(water) add(fx.type === "radiator" || fx.type === "towel" ? `rad_conn_${p.diameter}` : `wallplate_${p.diameter}_12`);
        return;
      }
      /* Кінець на іншій трасі тієї ж системи */
      for(const o of F.pipes){
        if(o === p || o.system !== p.system) continue;
        for(let i = 1; i < o.points.length; i++){
          const r = distToSeg(pt, o.points[i - 1], o.points[i]);
          if(r.d > 60) continue;
          const atEnd = (i === 1 && r.t < 0.02) || (i === o.points.length - 1 && r.t > 0.98);
          if(atEnd){
            const key = [p.id, o.id].sort().join("|");
            if(!pairDone.has(key)){
              pairDone.add(key);
              const a = Math.max(p.diameter, o.diameter), b = Math.min(p.diameter, o.diameter);
              add(water ? (a === b ? `coupling_${a}` : `reducer_${a}_${b}`) : (a === b ? `sewer_coupling_${a}` : `sewer_reducer_${a}_${b}`));
            }
          }else add(water ? `tee_${o.diameter}_${p.diameter}_${o.diameter}` : `sewer_tee_${o.diameter}_${p.diameter}`);
          return;
        }
      }
      free++;
    });
    lenBy[p.catalogKey] = (lenBy[p.catalogKey] || 0) + len;
    if(water){ const k = `insul_${SYS[p.system].ins}_${p.diameter}`; insBy[k] = (insBy[k] || 0) + len; }
  }
  const res = proj.bom.reserve || 0;
  for(const [k, mm] of Object.entries(lenBy)) q[k] = Math.ceil(mm / 1000 * (1 + res));
  for(const [k, mm] of Object.entries(insBy)) q[k] = Math.ceil(mm / 1000 * (1 + res));
  for(const n of colOut.values()) add(`collector_${n}`);
  for(const sl of sleeves()) add(`sleeve_${sl.d}`);
  /* Прилади й елементи розгорток: інсталяції, трапи, шафи; водорозетки — за більшим із плану та розгорток */
  const cnt = t => F.fixtures.filter(f => f.type === t).length;
  const wi = t => proj.walls.reduce((s, w) => s + w.items.filter(x => x.type === t).length, 0);
  const wc = Math.max(cnt("wc"), wi("frame")); if(wc) q.installation_wc = wc;
  if(cnt("drain")) q.shower_drain = cnt("drain");
  if(cnt("collector")) q.collector_cabinet = cnt("collector");
  F.fixtures.forEach(f => { if(f.type === "radiator" || f.type === "valve") add(fdef(f).key); });
  /* Тепла підлога */
  for(const r of rooms()){
    const u = ufhCalc(r); if(!u) continue;
    q.ufh_pipe_16 = (q.ufh_pipe_16 || 0) + Math.ceil(u.len / 1000 * (1 + res));
    q.ufh_insulation = (q.ufh_insulation || 0) + Math.ceil(u.area * 1.05);
    q.ufh_damper = (q.ufh_damper || 0) + Math.ceil(u.perim / 1000 * 1.05);
    q.ufh_loop = (q.ufh_loop || 0) + u.loops;
  }
  if(q.ufh_loop){ add(`ufh_collector_${q.ufh_loop}`); q.ufh_mixing = 1; q.ufh_adapter_16 = q.ufh_loop * 2; delete q.ufh_loop; }
  if(wi("mixer") || cnt("mixer")) q.mixer_concealed = Math.max(wi("mixer"), cnt("mixer"));
  const wpWall = {};
  proj.walls.forEach(w => w.items.forEach(x => { if(x.type === "wp_cold" || x.type === "wp_hot"){ const k = `wallplate_${x.diameter || 16}_12`; wpWall[k] = (wpWall[k] || 0) + 1; } }));
  for(const [k, n] of Object.entries(wpWall)) q[k] = Math.max(q[k] || 0, n);
  if(free) notes.push(`Вільних кінців труб: ${free} — підведіть їх до приладу або іншої труби, інакше фітинг не порахується.`);
  return { q, notes };
}
function bomRows(brand){
  const { q, notes } = computeBom();
  const rows = Object.entries(q).filter(([, n]) => n > 0).map(([k, n]) => ({ ...itemInfo(k, brand), qty:n }));
  rows.sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.name.localeCompare(b.name, "uk", { numeric:true }));
  return { rows, notes };
}
function totals(){
  computeAll();
  const len = {}; let e90 = 0, e45 = 0;
  for(const p of proj.floor.pipes){ len[p.system] = (len[p.system] || 0) + p.length; for(const b of p.bends) b.angle === 90 ? e90++ : e45++; }
  return { len, e90, e45 };
}

/* ---------- Вигляд ---------- */
function cvSize(){ const r = svg.getBoundingClientRect(); return { w:r.width || 360, h:r.height || 400 }; }
function planBounds(){
  const b = contentBox();
  return { x:b.x0 - 250, y:b.y0 - 300, w:b.x1 - b.x0 + 500, h:b.y1 - b.y0 + 550 };
}
function bounds(){
  if(S.tab === "plan") return planBounds();
  if(S.tab === "iso") return isoBounds();
  const w = curWall();
  return { x:-350, y:-w.height - 300, w:w.length + 700, h:w.height + 800 };
}
function viewKey(){ return S.tab === "wall" ? "wall:" + curWall().id : S.tab + (S.tab === "iso" ? S.isoRot : ""); }
function getView(){ return S.view[viewKey()] || fitView(); }
function setView(v){ S.view[viewKey()] = v; }
function fitView(){
  const b = bounds(), c = cvSize(), k = Math.min(c.w / b.w, c.h / b.h);
  const v = { k, tx:(c.w - b.w * k) / 2 - b.x * k, ty:(c.h - b.h * k) / 2 - b.y * k };
  setView(v); return v;
}
function toWorld(cx, cy){ const v = getView(), r = svg.getBoundingClientRect(); return { x:(cx - r.left - v.tx) / v.k, y:(cy - r.top - v.ty) / v.k }; }
function zoomAt(f, cx, cy){
  const v = getView(), r = svg.getBoundingClientRect();
  const k = Math.max(0.02, Math.min(3, v.k * f)); f = k / v.k;
  const px = cx - r.left, py = cy - r.top;
  setView({ k, tx:px - (px - v.tx) * f, ty:py - (py - v.ty) * f }); draw();
}
/* Розгортки: кожна стіна кімнати (або прямокутника) — окрема розгортка, прилади й виводи беруться з плану */
const WGEO = new Map();
function autoWalls(){
  const polys = hasRooms() ? rooms().map(r => [r.id, r.name, r.points]) : proj.floor.showRoom ? [["", "Кімната", doorPoly({ room:"" })]] : [];
  const out = [];
  for(const [rid, name, P] of polys){
    let n = 0;
    P.forEach((p, i) => {
      const q = P[(i + 1) % P.length], L = Math.round(Math.hypot(q.x - p.x, q.y - p.y)); if(L < 300) return;
      const u = { x:(q.x - p.x) / L, y:(q.y - p.y) / L }; let nn = { x:-u.y, y:u.x };
      const m = { x:(p.x + q.x) / 2, y:(p.y + q.y) / 2 }; if(!inPoly({ x:m.x + nn.x * 40, y:m.y + nn.y * 40 }, P)) nn = { x:-nn.x, y:-nn.y };
      /* дивимося на стіну зсередини кімнати: ліворуч — той кут, що ліворуч від глядача */
      const flip = (u.x * nn.y - u.y * nn.x) < 0;
      out.push({ key:`${rid}:${i}`, room:rid, edge:i, name:`${name} · стіна ${++n}`, length:L, p:flip ? q : p, q:flip ? p : q, u:flip ? { x:-u.x, y:-u.y } : u, n:nn });
    });
  }
  return out;
}
function wallList(){
  const A = autoWalls(), keys = new Set(A.map(a => a.key));
  proj.walls = proj.walls.filter(w => !w.auto || keys.has(w.auto) || w.items.length);
  const res = A.map(a => {
    let w = proj.walls.find(x => x.auto === a.key);
    if(!w){ w = { id:uid("w"), auto:a.key, name:a.name, length:a.length, height:2700, items:[] }; proj.walls.push(w); }
    w.name = a.name; w.length = a.length; WGEO.set(w.id, a);
    return w;
  });
  const manual = proj.walls.filter(w => !w.auto && (w.keep || w.items.length || !A.length));
  const all = res.concat(manual);
  if(!all.length){ const w = newWall(1, proj.floor.width); w.keep = true; proj.walls.push(w); all.push(w); }
  return all;
}
const curWall = () => { const L = wallList(); return L[S.wall] || L[0]; };
/* Прилади з плану, що стоять біля цієї стіни */
/* Наскільки прилад «притулений» до стіни G: зазор від задньої грані до стіни, або Infinity */
function wallGapOf(G, f){
  const b = fixBox(f), dx = f.x - G.p.x, dy = f.y - G.p.y;
  const t = dx * G.u.x + dy * G.u.y, dist = dx * G.n.x + dy * G.n.y;
  const half = Math.abs(G.n.x) * b.w / 2 + Math.abs(G.n.y) * b.h / 2, wid = Math.abs(G.u.x) * b.w + Math.abs(G.u.y) * b.h;
  if(dist < -50 || dist - half > 250 || t < 0 || t > G.length) return { gap:Infinity };
  if(G.room){ const r = rooms().find(x => x.id === G.room); if(r && !inPoly({ x:f.x, y:f.y }, r.points)) return { gap:Infinity }; }
  return { gap:Math.max(0, dist - half), t, wid };
}
function wallFixtures(W){
  const G = WGEO.get(W.id); if(!G) return [];
  const out = [], all = autoWalls();
  for(const f of proj.floor.fixtures){
    if(f.type === "riser") continue;
    const m = wallGapOf(G, f); if(m.gap === Infinity) continue;
    /* кожен прилад — лише на одній стіні: до якої він ближче (кути не дублюються) */
    if(all.some(A => { if(A.key === G.key) return false; const o = wallGapOf(A, f); return o.gap < m.gap - 1 || (Math.abs(o.gap - m.gap) <= 1 && (o.wid > m.wid + 1 || (Math.abs(o.wid - m.wid) <= 1 && A.key < G.key))); })) continue;
    const t = m.t, wid = m.wid;
    const sys = new Set();
    for(const p of proj.floor.pipes) [p.points[0], p.points[p.points.length - 1]].forEach(pt => { if(fixtureAt(pt) === f) sys.add(p.system); });
    out.push({ f, x:Math.round(t), wid:Math.round(wid), sys });
  }
  return out;
}
/* Прилад на розгортці — впізнаваний силует, світлий, щоб виводи й труби були головними */
function elevTop(f, z1){ return ({ cabin:2000,  wc:1150, sink:880, bath:560, mixer:1200, shower:2000, drain:20 })[f.type] || z1; }
function elevShape(f, x, wid, k, sel){
  const s = 1 / k, st = `stroke="${sel ? "#0A84FF" : "#9AA3AE"}" stroke-width="${(sel ? 2.4 : 1.2) * s}"`, fill = sel ? "rgba(10,132,255,.07)" : "#F4F6F9";
  const L = x - wid / 2, R = x + wid / 2, d = fdef(f);
  switch(f.type){
    case "bath": return `<path d="M${L} 0V-560H${R}V0Z" fill="${fill}" ${st}/><path d="M${L + 30} -500H${R - 30}" ${st}/><path d="M${L + 60} 0V-40M${R - 60} 0V-40" ${st}/>`;
    case "sink": { const w = Math.min(wid, 600); return `<path d="M${x - w / 2} -850H${x + w / 2}L${x + w / 2 - 40} -700Q${x} -660 ${x - w / 2 + 40} -700Z" fill="${fill}" ${st}/><path d="M${x} -680V-500H${x + 80}" fill="none" ${st} stroke-dasharray="${5 * s} ${4 * s}"/>`; }
    case "wc": return `<rect x="${x - 250}" y="-1120" width="500" height="1120" fill="none" ${st} stroke-dasharray="${7 * s} ${5 * s}"/><rect x="${x - 125}" y="-1150" width="250" height="160" rx="12" fill="#fff" ${st}/><path d="M${x - 180} -420H${x + 180}L${x + 150} -320Q${x} -280 ${x - 150} -320Z" fill="${fill}" ${st}/>`;
    case "mixer": return `<rect x="${x - 80}" y="${-f.hW - 80}" width="160" height="160" rx="20" fill="${fill}" ${st}/><circle cx="${x}" cy="${-f.hW}" r="45" fill="#fff" ${st}/>`;
    case "shower": return `<path d="M${x} ${-f.hW}V-2000" ${st}/><circle cx="${x}" cy="-2000" r="90" fill="${fill}" ${st}/>`;
    case "cabin": return `<rect x="${L}" y="-150" width="${wid}" height="150" fill="${fill}" ${st}/><rect x="${L + 20}" y="-2000" width="${wid - 40}" height="1850" fill="rgba(90,200,250,.08)" ${st}/><path d="M${x} -2000V-1850" ${st}/><circle cx="${x}" cy="-1850" r="70" fill="#fff" ${st}/>`;
    case "ksink": return `<rect x="${L}" y="-900" width="${wid}" height="900" fill="none" ${st} stroke-dasharray="${7 * s} ${5 * s}"/><rect x="${L - 20}" y="-900" width="${wid + 40}" height="40" fill="${fill}" ${st}/><path d="M${x - wid / 2 + 60} -860V-700H${x + wid / 2 - 60}V-860" fill="none" ${st}/><path d="M${x + 60} -900V-1150H${x - 40}" fill="none" ${st}/>`;
    case "washer": case "dryer": case "dish": case "stove": case "fridge": { const z1 = d.z[1], top = f.type === "dish" ? 820 : z1;
      let o = `<rect x="${L}" y="${-top}" width="${wid}" height="${top}" rx="16" fill="${fill}" ${st}/>`;
      if(f.type === "washer" || f.type === "dryer") o += `<path d="M${L} ${-top + 140}H${R}" ${st}/><circle cx="${x}" cy="${-top / 2 + 40}" r="${Math.min(wid, 600) * 0.3}" fill="#fff" ${st}/>`;
      else if(f.type === "dish") o += `<path d="M${L} ${-top + 110}H${R}M${L} -100H${R}" ${st}/>`;
      else if(f.type === "stove") o += `<path d="M${L} ${-top + 120}H${R}" ${st}/><rect x="${L + 60}" y="${-top + 220}" width="${wid - 120}" height="${top - 360}" rx="12" fill="#fff" ${st}/>`;
      else o += `<path d="M${L} -1150H${R}M${R - 60} -1050V-900M${R - 60} -1300V-1450" ${st}/>`;
      return o; }
    case "drain": return `<rect x="${L}" y="-20" width="${wid}" height="20" fill="${fill}" ${st}/>`;
    case "radiator": { const z0 = Math.max(0, d.z[0]), z1 = Math.max(z0 + 40, d.z[1]); if(f.kind === "trench") return `<rect x="${L}" y="-15" width="${wid}" height="15" fill="${fill}" ${st}/>`;
      const n = Math.max(3, Math.floor(wid / 90)); return `<rect x="${L}" y="${-z1}" width="${wid}" height="${z1 - z0}" rx="20" fill="${fill}" ${st}/>${Array.from({ length:n - 1 }, (_, i) => `<path d="M${L + wid * (i + 1) / n} ${-z1 + 20}V${-z0 - 20}" ${st}/>`).join("")}`; }
    default: { const z0 = Math.max(0, d.z[0]), z1 = Math.max(z0 + 40, d.z[1]); return `<rect x="${L}" y="${-z1}" width="${wid}" height="${z1 - z0}" rx="${f.type === "boiler" ? 60 : 12}" fill="${fill}" ${st}/>`; }
  }
}
/* Вікна й двері цієї стіни */
function wallOpenings(W){
  const G = WGEO.get(W.id); if(!G) return [];
  return doors().filter(d => (d.room || "") === G.room && d.edge === G.edge).map(d => {
    const g = doorGeo(d); if(!g) return null;
    const ta = (g.a.x - G.p.x) * G.u.x + (g.a.y - G.p.y) * G.u.y, tb = (g.b.x - G.p.x) * G.u.x + (g.b.y - G.p.y) * G.u.y;
    const win = d.kind === "window";
    return { d, x0:Math.min(ta, tb), x1:Math.max(ta, tb), z0:win ? (d.full ? 0 : d.sill) : 0, z1:win ? (d.full ? W.height : Math.min(W.height, d.sill + d.height)) : Math.min(W.height, 2100), win };
  }).filter(Boolean);
}
function selObj(){
  if(!S.sel) return null;
  if(S.sel.kind === "fix") return proj.floor.fixtures.find(x => x.id === S.sel.id);
  if(S.sel.kind === "pipe") return proj.floor.pipes.find(x => x.id === S.sel.id);
  if(S.sel.kind === "wi") return curWall().items.find(x => x.id === S.sel.id);
  if(S.sel.kind === "room") return rooms().find(x => x.id === S.sel.id);
  if(S.sel.kind === "door") return doors().find(x => x.id === S.sel.id);
  return null;
}
const groupOf = p => (p.group ? proj.floor.pipes.filter(x => x.group === p.group) : [p]);

/* ---------- Редагування: зсув відрізка траси, стіни кімнати ---------- */
function cleanPts(pts){
  const o = [];
  for(const q of pts){ const l = o[o.length - 1]; if(l && Math.abs(l.x - q.x) < 1 && Math.abs(l.y - q.y) < 1) continue; o.push({ x:Math.round(q.x), y:Math.round(q.y) }); }
  for(let i = o.length - 2; i >= 1; i--){
    const a = o[i - 1], b = o[i], c = o[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if(Math.abs(cross) < 1 && dot > 0) o.splice(i, 1);
  }
  return o;
}
const pipeBase = p => (p.group && p.axis ? p.axis : p.points);
function nearestSeg(pts, w){
  let bi = 1, bd = Infinity;
  for(let i = 1; i < pts.length; i++){ const d = distToSeg(w, pts[i - 1], pts[i]).d; if(d < bd){ bd = d; bi = i; } }
  return { i:bi, d:bd };
}
/* Зсунути відрізок i траси (разом із парною лінією) паралельно на dist мм */
function shiftSeg(pid, i, dist){
  const p0 = proj.floor.pipes.find(x => x.id === pid); if(!p0) return;
  const grp = groupOf(p0), pts = pipeBase(p0).map(q => ({ ...q }));
  const A = pts[i - 1], B = pts[i], L = Math.hypot(B.x - A.x, B.y - A.y); if(!L || !dist) return;
  const d = { x:Math.round(-(B.y - A.y) / L * dist), y:Math.round((B.x - A.x) / L * dist) };
  const oldSegs = grp.map(p => [{ ...p.points[i - 1] }, { ...p.points[i] }]);
  const last = pts.length - 1;
  /* кінець біля приладу або на іншій трасі (трійник) лишається на місці — додаємо злам */
  const onOther = (p, pt) => proj.floor.pipes.some(o => !grp.includes(o) && o.system === p.system && o.points.some((q, j) => j > 0 && distToSeg(pt, o.points[j - 1], q).d < PAIR));
  const anchorS = i - 1 === 0 && grp.some(p => fixtureAt(p.points[0]) || onOther(p, p.points[0]));
  const anchorE = i === last && grp.some(p => fixtureAt(p.points[p.points.length - 1]) || onOther(p, p.points[p.points.length - 1]));
  pts[i - 1] = { x:A.x + d.x, y:A.y + d.y }; pts[i] = { x:B.x + d.x, y:B.y + d.y };
  /* кінець і далі в межах того самого приладу — просто зсуваємо, без зламу */
  const stays = (old, nw) => { const f0 = fixtureAt(old); return f0 && fixtureAt(nw) === f0; };
  if(anchorS && !stays(A, pts[0])) pts.unshift({ ...A });
  if(anchorE && !stays(B, pts[pts.length - 1])) pts.push({ ...B });
  const np = cleanPts(pts);
  if(np.length < 2) return;
  /* відгалуження, що впиралися в цей відрізок, їдуть разом із ним */
  for(const o of proj.floor.pipes){
    if(grp.includes(o)) continue;
    let moved = false;
    [0, o.points.length - 1].forEach(e => {
      grp.forEach((p, gi) => {
        if(moved && e === 0) return;
        if(p.system !== o.system || distToSeg(o.points[e], oldSegs[gi][0], oldSegs[gi][1]).d > 3) return;
        o.points[e] = { x:o.points[e].x + d.x, y:o.points[e].y + d.y };
        if(o.axis && o.axis[e]) o.axis[e] = { x:o.axis[e].x + d.x, y:o.axis[e].y + d.y };
        moved = true;
      });
    });
    if(moved) Object.assign(o, pipeGeometry(o));
  }
  for(const p of grp){
    if(p.group){ p.axis = np; p.points = offsetLine(np, p.side * PAIR / 2); joinEnds(p); }
    else p.points = np.map(q => ({ ...q }));
    Object.assign(p, pipeGeometry(p));
  }
}
/* Відстань від відрізка до найближчої паралельної стіни — підказка під час зсуву */
/* Найближча паралельна стіна до відрізка A–B: зазор, точка на трубі й на стіні (по середині перекриття) */
function wallFoot(A, B){
  const L = Math.hypot(B.x - A.x, B.y - A.y); if(!L) return null;
  const ux = (B.x - A.x) / L, uy = (B.y - A.y) / L, nx = -uy, ny = ux;
  const edges = [];
  if(hasRooms()) rooms().forEach(r => r.points.forEach((p, i) => edges.push([p, r.points[(i + 1) % r.points.length]])));
  else if(proj.floor.showRoom){ const F = proj.floor, c = [{ x:0, y:0 }, { x:F.width, y:0 }, { x:F.width, y:F.depth }, { x:0, y:F.depth }]; c.forEach((p, i) => edges.push([p, c[(i + 1) % 4]])); }
  let best = null;
  for(const [p, q] of edges){
    const l = Math.hypot(q.x - p.x, q.y - p.y); if(!l) continue;
    if(Math.abs(((q.x - p.x) * uy - (q.y - p.y) * ux) / l) > 0.01) continue;
    const t1 = (p.x - A.x) * ux + (p.y - A.y) * uy, t2 = (q.x - A.x) * ux + (q.y - A.y) * uy;
    const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(L, Math.max(t1, t2)); if(hi - lo < 50) continue;
    const sd = (p.x - A.x) * nx + (p.y - A.y) * ny, gap = Math.abs(sd); if(gap > 2500) continue;
    if(!best || gap < best.gap){ const tm = (lo + hi) / 2, a = { x:A.x + ux * tm, y:A.y + uy * tm }; best = { gap:Math.round(gap), a, b:{ x:a.x + nx * sd, y:a.y + ny * sd }, away:{ x:-nx * Math.sign(sd), y:-ny * Math.sign(sd) } }; }
  }
  return best;
}
/* Розміри «стіна → труба» для кожного прямого відрізка траси */
function pipeWallDims(k, exp){
  const s = 1 / k; let o = "";
  for(const p of proj.floor.pipes){
    const grp = groupOf(p); if(grp[0] !== p) continue;
    const selP = !exp && S.sel && S.sel.kind === "pipe" && selObj() && groupOf(selObj()).includes(p);
    for(let i = 1; i < p.points.length; i++){
      let best = null;
      for(const q of grp){ const A = q.points[i - 1], B = q.points[i]; if(!A || !B) continue; if(Math.hypot(B.x - A.x, B.y - A.y) * k < 40) continue; const w = wallFoot(A, B); if(w && (!best || w.gap < best.gap)) best = w; }
      if(!best || best.gap < 20 || best.gap * k < 14) continue;
      const col = selP ? "#0A84FF" : "#5A616B";
      o += dim(best.b.x, best.b.y, best.a.x, best.a.y, `${best.gap}`, k, { color:col, edit:selP ? `pg:${p.id}:${i}` : "" });
    }
  }
  return o;
}
function setPipeGap(pid, i, v){
  const p = proj.floor.pipes.find(x => x.id === pid); if(!p) return;
  const grp = groupOf(p); let best = null;
  for(const q of grp){ const w = wallFoot(q.points[i - 1], q.points[i]); if(w && (!best || w.gap < best.gap)) best = w; }
  const n = numIn(v); if(!best || !Number.isFinite(n) || n < 0 || n > 5000){ toast("Вкажіть мм"); return; }
  const B = pipeBase(p), a = B[i - 1], b = B[i], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, ns = { x:-(b.y - a.y) / l, y:(b.x - a.x) / l };
  const dist = (n - best.gap) * (ns.x * best.away.x + ns.y * best.away.y);
  if(!Math.round(dist)) return;
  commit(); shiftSeg(p.id, i, Math.round(dist)); save(); ui();
}
function wallGap(A, B){
  const L = Math.hypot(B.x - A.x, B.y - A.y); if(!L) return null;
  const ux = (B.x - A.x) / L, uy = (B.y - A.y) / L, nx = -uy, ny = ux;
  const edges = [];
  if(hasRooms()) rooms().forEach(r => r.points.forEach((p, i) => edges.push([p, r.points[(i + 1) % r.points.length]])));
  else { const F = proj.floor, c = [{ x:0, y:0 }, { x:F.width, y:0 }, { x:F.width, y:F.depth }, { x:0, y:F.depth }]; c.forEach((p, i) => edges.push([p, c[(i + 1) % 4]])); }
  let best = null;
  for(const [p, q] of edges){
    const l = Math.hypot(q.x - p.x, q.y - p.y); if(!l) continue;
    if(Math.abs(((q.x - p.x) * uy - (q.y - p.y) * ux) / l) > 0.01) continue;
    const t1 = (p.x - A.x) * ux + (p.y - A.y) * uy, t2 = (q.x - A.x) * ux + (q.y - A.y) * uy;
    if(Math.max(t1, t2) < 0 || Math.min(t1, t2) > L) continue;
    const gap = Math.abs((p.x - A.x) * nx + (p.y - A.y) * ny);
    if(best == null || gap < best) best = gap;
  }
  return best == null ? null : Math.max(0, Math.round(best - WALL_T / 2 * 0));
}
/* Стіни кімнати: зсув стіни i паралельно та точна довжина */
function shiftRoomWall(r, i, dist){
  const n = r.points.length, p = r.points[i], q = r.points[(i + 1) % n], L = Math.hypot(q.x - p.x, q.y - p.y); if(!L) return;
  const d = { x:Math.round(-(q.y - p.y) / L * dist), y:Math.round((q.x - p.x) / L * dist) };
  [i, (i + 1) % n].forEach(j => { r.points[j] = { x:r.points[j].x + d.x, y:r.points[j].y + d.y }; });
}
function setRoomWall(i, val){
  const r = selObj(); if(!r || S.sel.kind !== "room") return;
  const v = numIn(val); if(!Number.isFinite(v) || v < 100){ toast("Вкажіть довжину в мм"); return; }
  const n = r.points.length, p = r.points[i], q = r.points[(i + 1) % n], L = Math.hypot(q.x - p.x, q.y - p.y); if(!L) return;
  const ux = (q.x - p.x) / L, uy = (q.y - p.y) / L, dd = v - L;
  const test = r.points.map(x => ({ ...x }));
  (n > 3 ? [(i + 1) % n, (i + 2) % n] : [(i + 1) % n]).forEach(j => { test[j] = { x:Math.round(test[j].x + ux * dd), y:Math.round(test[j].y + uy * dd) }; });
  if(Math.abs(polyArea(test)) < 0.1e6){ toast("Так кімната зникне — перевірте розмір"); return; }
  commit(); r.points = test; save(); ui();
  toast(`Стіна: ${Math.round(v)} мм`);
}

/* ---------- Малювання: спільне ---------- */
function grid(x0, y0, w, h, k){
  const s = 1 / k; let out = "";
  if(k * GRID >= 5){
    let d = "";
    for(let x = Math.ceil(x0 / GRID) * GRID; x <= x0 + w; x += GRID) if(x % 500) d += `M${x} ${y0}V${y0 + h}`;
    for(let y = Math.ceil(y0 / GRID) * GRID; y <= y0 + h; y += GRID) if(y % 500) d += `M${x0} ${y}H${x0 + w}`;
    out += `<path d="${d}" stroke="rgba(31,107,242,.09)" stroke-width="${s}"/>`;
  }
  let D = "";
  for(let x = Math.ceil(x0 / 500) * 500; x <= x0 + w; x += 500) D += `M${x} ${y0}V${y0 + h}`;
  for(let y = Math.ceil(y0 / 500) * 500; y <= y0 + h; y += 500) D += `M${x0} ${y}H${x0 + w}`;
  return out + `<path d="${D}" stroke="rgba(31,107,242,.2)" stroke-width="${s}"/>`;
}
function dim(x1, y1, x2, y2, text, k, o = {}){
  const s = 1 / k, len = Math.hypot(x2 - x1, y2 - y1);
  if(len < 1) return "";
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len, a = 9 * s, b = 4 * s;
  const head = (x, y, dx, dy) => `M${x} ${y}L${x - dx * a - dy * b} ${y - dy * a + dx * b}L${x - dx * a + dy * b} ${y - dy * a - dx * b}Z`;
  const col = o.color || "#0A84FF", mx = (x1 + x2) / 2, my = (y1 + y2) / 2, vert = Math.abs(uy) > Math.abs(ux);
  const fs = 13 * s, tw = (String(text).length * 7.6 + 14) * s, th = 22 * s;
  return `<g>${o.ext || ""}<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${col}" stroke-width="${1.4 * s}"/>
    <path d="${head(x2, y2, ux, uy)}${head(x1, y1, -ux, -uy)}" fill="${col}"/>
    <g ${o.edit ? `data-dim="${o.edit}"` : ""} transform="translate(${mx} ${my})${vert ? " rotate(-90)" : ""}">
      <rect x="${-tw / 2}" y="${-th / 2}" width="${tw}" height="${th}" rx="${5 * s}" fill="${o.edit ? col : "#fff"}" stroke="${col}" stroke-width="${1.2 * s}"/>
      <text x="0" y="${fs * 0.36}" font-size="${fs}" font-weight="800" text-anchor="middle" fill="${o.edit ? "#fff" : col}">${esc(text)}</text></g></g>`;
}
function label(x, y, text, k, o = {}){
  const s = 1 / k, fs = (o.size || 11) * s;
  return `<text x="${x}" y="${y}" font-size="${fs}" font-weight="${o.weight || 700}" text-anchor="${o.anchor || "middle"}" fill="${o.color || "#3A3F47"}" ${o.rot ? `transform="rotate(${o.rot} ${x} ${y})"` : ""} paint-order="stroke" stroke="#fff" stroke-width="${3 * s}">${esc(text)}</text>`;
}
/* Інженерна виноска: тонка лінія + підпис у рамці */
function callout(x, y, dx, dy, text, k, col){
  const s = 1 / k, tx = x + dx * s, ty = y + dy * s, fs = 10.5 * s, tw = (String(text).length * 6.4 + 10) * s;
  const right = dx >= 0;
  return `<path d="M${x} ${y}L${tx} ${ty}H${tx + (right ? tw : -tw)}" fill="none" stroke="${col}" stroke-width="${1 * s}"/>
    <circle cx="${x}" cy="${y}" r="${2.2 * s}" fill="${col}"/>
    <text x="${tx + (right ? tw / 2 : -tw / 2)}" y="${ty - 3 * s}" font-size="${fs}" font-weight="800" text-anchor="middle" fill="${col}" paint-order="stroke" stroke="#fff" stroke-width="${3 * s}">${esc(text)}</text>`;
}

/* ---------- 2D план ---------- */
function fixShape(f, k, selected){
  const d = fdef(f), sz = fsize(f), s = 1 / k, w = sz.w, h = sz.h;
  const st = `stroke="${selected ? "#0A84FF" : "#3A3F47"}" stroke-width="${(selected ? 2.4 : 1.5) * s}"`;
  switch(f.type){
    case "collector": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="8" fill="#FFF7E6" ${st}/>${[-180, -60, 60, 180].map(x => `<circle cx="${x}" cy="0" r="22" fill="none" ${st}/>`).join("")}`;
    case "wc": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="160" rx="10" fill="#EEF3F9" ${st}/><ellipse cx="0" cy="${-h / 2 + 430}" rx="180" ry="270" fill="#fff" ${st}/><ellipse cx="0" cy="${-h / 2 + 450}" rx="110" ry="180" fill="none" ${st}/>`;
    case "sink": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="40" fill="#fff" ${st}/><ellipse cx="0" cy="40" rx="${w / 2 - 70}" ry="${h / 2 - 80}" fill="#EEF3F9" ${st}/><circle cx="0" cy="${-h / 2 + 60}" r="18" fill="none" ${st}/>`;
    case "bath": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="30" fill="#fff" ${st}/><rect x="${-w / 2 + 70}" y="${-h / 2 + 70}" width="${w - 140}" height="${h - 140}" rx="${(h - 140) / 2}" fill="#EEF3F9" ${st}/><circle cx="${-w / 2 + 200}" cy="0" r="30" fill="none" ${st}/>`;
    case "shower": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="20" fill="#EEF3F9" ${st}/><circle cx="0" cy="0" r="30" fill="#fff" ${st}/>`;
    case "drain": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="8" fill="#EEF3F9" ${st}/><path d="M${-w / 2 + 30} -30H${w / 2 - 30}M${-w / 2 + 30} 0H${w / 2 - 30}M${-w / 2 + 30} 30H${w / 2 - 30}" ${st}/>`;
    case "boiler":
      if(f.kind === "flat") return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${Math.min(60, h / 3)}" fill="#FFF1F0" ${st}/><rect x="${-w / 2 + 50}" y="${-h / 2 + 50}" width="${w - 100}" height="${h - 100}" rx="20" fill="none" ${st}/>`;
      return `<circle r="${w / 2}" fill="#FFF1F0" ${st}/><circle r="${w / 2 - 60}" fill="none" ${st}/>`;
    case "riser": return `<circle r="${w / 2}" fill="#E4E7EB" ${st}/><circle r="${w / 2 - 25}" fill="none" ${st}/>`;
    case "mixer": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="12" fill="#F5F7FA" ${st}/><circle cx="0" cy="0" r="${Math.min(w, h) / 2 - 15}" fill="#fff" ${st}/>`;
    case "cabin": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="20" fill="#EEF3F9" ${st}/><rect x="${-w / 2 + 40}" y="${-h / 2 + 40}" width="${w - 80}" height="${h - 80}" rx="12" fill="none" ${st}/><path d="M${-w / 2 + 40} ${-h / 2 + 40}L${w / 2 - 40} ${h / 2 - 40}M${w / 2 - 40} ${-h / 2 + 40}L${-w / 2 + 40} ${h / 2 - 40}" stroke="${selected ? "#0A84FF" : "#3A3F47"}" stroke-width="${0.8 * s}" stroke-dasharray="${6 * s} ${5 * s}"/><circle r="45" fill="#fff" ${st}/><path d="M${w / 2} ${h / 2 - Math.min(w, h) * 0.55}A${Math.min(w, h) * 0.55} ${Math.min(w, h) * 0.55} 0 0 0 ${w / 2 - Math.min(w, h) * 0.55} ${h / 2}" fill="none" stroke="${selected ? "#0A84FF" : "#3A3F47"}" stroke-width="${0.8 * s}" stroke-dasharray="${5 * s} ${4 * s}"/>`;
    case "ksink": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="16" fill="#fff" ${st}/><rect x="${-w / 2 + 60}" y="${-h / 2 + 90}" width="${w - 120}" height="${h - 150}" rx="40" fill="#EEF3F9" ${st}/><circle cx="0" cy="${h / 2 - 160}" r="25" fill="#fff" ${st}/><circle cx="0" cy="${-h / 2 + 45}" r="22" fill="#fff" ${st}/>`;
    case "washer": case "dryer": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="20" fill="#F5F7FA" ${st}/><path d="M${-w / 2} ${-h / 2 + 110}H${w / 2}" ${st}/><circle cx="0" cy="40" r="${Math.min(w, h) * 0.3}" fill="#fff" ${st}/>${f.type === "dryer" ? `<path d="M-80 40c25-30 55 30 80 0s55 30 80 0" fill="none" ${st}/>` : `<circle cx="0" cy="40" r="${Math.min(w, h) * 0.18}" fill="none" ${st}/>`}`;
    case "dish": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="20" fill="#F5F7FA" ${st}/><path d="M${-w / 2 + 60} ${-h / 2 + 120}H${w / 2 - 60}M${-w / 2 + 60} 0H${w / 2 - 60}M${-w / 2 + 60} ${h / 2 - 120}H${w / 2 - 60}" ${st} stroke-dasharray="${6 * s} ${5 * s}"/>`;
    case "stove": { const r = Math.min(w, h) * 0.17; return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="16" fill="#F5F7FA" ${st}/>${[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => `<circle cx="${a * w / 4}" cy="${b * h / 4}" r="${r}" fill="#fff" ${st}/>`).join("")}`; }
    case "fridge": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="16" fill="#F5F7FA" ${st}/><path d="M${-w / 2 + 40} ${h / 2 - 60}H${w / 2 - 40}" ${st}/><path d="M${-w / 2 + 80} ${-h / 2 + 80}L${w / 2 - 80} ${h / 2 - 120}M${w / 2 - 80} ${-h / 2 + 80}L${-w / 2 + 80} ${h / 2 - 120}" stroke="${selected ? "#0A84FF" : "#3A3F47"}" stroke-width="${0.8 * s}" stroke-dasharray="${6 * s} ${5 * s}"/>`;
    case "valve": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="10" fill="#FFF4EC" ${st}/><path d="M${-w / 2 + 40} 0H${w / 2 - 40}" ${st}/><path d="M-40 -35L40 35M-40 35L40 -35" ${st}/><path d="M-40 -35V35M40 -35V35" ${st}/>`;
    case "radiator":
      if(f.kind === "trench") return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="6" fill="#FFF4EC" ${st} stroke-dasharray="${8 * s} ${5 * s}"/>${Array.from({ length:Math.max(3, Math.floor(w / 60)) }, (_, i) => `<path d="M${-w / 2 + 30 + i * 60} ${-h / 2 + 30}V${h / 2 - 30}" ${st}/>`).join("")}`;
      if(f.kind === "design") return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="#FFF4EC" ${st}/>${[-0.35, -0.2, -0.05, 0.1, 0.25].map(q => `<circle cx="${w * q + w * 0.05}" cy="0" r="${h / 4}" fill="none" ${st}/>`).join("")}`;
      if(f.kind === "floor") return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="16" fill="#FFE3CC" ${st}/>${[-0.3, -0.1, 0.1, 0.3].map(q => `<path d="M${w * q} ${-h / 2}V${h / 2}" ${st}/>`).join("")}`;
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="10" fill="#FFF4EC" ${st}/>${[-0.3, -0.1, 0.1, 0.3].map(f => `<path d="M${w * f} ${-h / 2}V${h / 2}" ${st}/>`).join("")}`;
    case "towel": return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="30" fill="#FFF4EC" ${st}/><path d="M${-w / 2 + 60} 0H${w / 2 - 60}" ${st}/>`;
  }
  return "";
}
const pipeW = d => (d <= 25 ? 22 + (d - 16) * 1.5 : d);
function pipeSvg(p, k, exp){
  const s = 1 / k, col = SYS[p.system].color;
  const sel = !exp && S.sel && S.sel.kind === "pipe" && selObj() && groupOf(selObj()).includes(p);
  const pts = p.points.map(q => `${q.x},${q.y}`).join(" ");
  let o = `<g data-kind="pipe" data-id="${p.id}">`;
  if(!exp) o += `<polyline points="${pts}" fill="none" stroke="transparent" stroke-width="${26 * s}" stroke-linecap="round" stroke-linejoin="round"/>`;
  if(sel) o += `<polyline points="${pts}" fill="none" stroke="#0A84FF" stroke-opacity=".3" stroke-width="${pipeW(p.diameter) + 12 * s}" stroke-linecap="round" stroke-linejoin="round"/>`;
  o += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${pipeW(p.diameter)}" stroke-linecap="round" stroke-linejoin="round"${p.system === "sewer" ? ` stroke-opacity=".85"` : ""}/>`;
  if(sel && groupOf(p)[0] === p && S.tab === "plan"){
    const B = pipeBase(p);
    for(let i = 1; i < B.length; i++){
      const a = B[i - 1], b = B[i], l = Math.hypot(b.x - a.x, b.y - a.y); if(l * k < 34) continue;
      const vert = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
      o += `<g transform="translate(${(a.x + b.x) / 2} ${(a.y + b.y) / 2})"><rect x="${-11 * s}" y="${-11 * s}" width="${22 * s}" height="${22 * s}" rx="${11 * s}" fill="#fff" stroke="#0A84FF" stroke-width="${2 * s}"/><path d="${vert ? `M${-5 * s} 0H${5 * s}M${-5 * s} ${-3 * s}L${-7 * s} 0L${-5 * s} ${3 * s}M${5 * s} ${-3 * s}L${7 * s} 0L${5 * s} ${3 * s}` : `M0 ${-5 * s}V${5 * s}M${-3 * s} ${-5 * s}L0 ${-7 * s}L${3 * s} ${-5 * s}M${-3 * s} ${5 * s}L0 ${7 * s}L${3 * s} ${5 * s}`}" stroke="#0A84FF" stroke-width="${1.6 * s}" fill="none"/></g>`;
    }
  }
  o += `</g>`;
  /* Виноска діаметра на найдовшому відрізку — з боку цієї лінії */
  let best = 0, bi = -1;
  for(let i = 1; i < p.points.length; i++){ const l = Math.hypot(p.points[i].x - p.points[i - 1].x, p.points[i].y - p.points[i - 1].y); if(l > best){ best = l; bi = i; } }
  if(bi > 0 && best * k > 45){
    const a = p.points[bi - 1], b = p.points[bi], l = best;
    const nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, side = p.side || -1;
    const mx = (a.x + b.x) / 2 + nx * side * 16 * s, my = (a.y + b.y) / 2 + ny * side * 16 * s;
    const vert = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
    o += label(mx, my + (vert ? 0 : 4 * s), `${sysShort(p.system)} Ø${p.diameter}`, k, { size:10, color:col, weight:850, rot:vert ? -90 : 0 });
  }
  return o;
}
/* Виноски висот виводів біля приладів, до яких підведені труби */
function heightCallouts(k){
  const s = 1 / k; let o = "";
  for(const f of proj.floor.fixtures){
    if(f.type === "riser") continue;
    const ends = [];
    for(const p of proj.floor.pipes) [p.points[0], p.points[p.points.length - 1]].forEach(pt => { if(fixtureAt(pt) === f) ends.push(SYS[p.system].water ? "w" : "s"); });
    const b = fixBox(f), lines = [];
    if(ends.includes("w") && f.hW != null) lines.push([`H = ${f.hW}`, "#1C1C1E"]);
    if(ends.includes("s") && f.hS != null && f.type !== "drain") lines.push([`Hк = ${f.hS}`, SYS.sewer.color]);
    /* виноска — у бік від найближчих стін, щоб не налазила на розміри кімнати */
    const F = proj.floor, right = f.x > F.width * 0.6, top = f.y - b.h / 2 < 400;
    const ax = right ? f.x - b.w / 2 : f.x + b.w / 2, ay = top ? f.y + b.h / 2 : f.y - b.h / 2;
    lines.forEach(([t, c], i) => { o += callout(ax, ay + (top ? 1 : -1) * i * 24 * s, right ? -18 : 18, top ? 16 + i * 2 : -14, t, k, c); });
  }
  return o;
}
/* Підпис довжини стіни — зовні контуру */
function wallLen(p, q, L, k, poly, edit){
  const s = 1 / k, mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  let nx = -(q.y - p.y) / len, ny = (q.x - p.x) / len;
  if(poly && inPoly({ x:mx + nx * 30, y:my + ny * 30 }, poly)){ nx = -nx; ny = -ny; }
  const o = (poly ? WALL_T / 2 : 0) + 16 * s, x = mx + nx * o, y = my + ny * o, tw = (String(L).length * 7 + 12) * s;
  if(edit != null){ const w2 = tw + 10 * s; return `<g data-dim="rw${edit}" transform="translate(${x} ${y})"><rect x="${-w2 / 2}" y="${-13 * s}" width="${w2}" height="${26 * s}" rx="${6 * s}" fill="#0A84FF"/><text y="${4.5 * s}" font-size="${12.5 * s}" font-weight="800" text-anchor="middle" fill="#fff">${L}</text></g>`; }
  return `<g transform="translate(${x} ${y})"><rect x="${-tw / 2}" y="${-10 * s}" width="${tw}" height="${20 * s}" rx="${5 * s}" fill="#fff" stroke="#0A84FF" stroke-width="${s}"/><text y="${4 * s}" font-size="${11 * s}" font-weight="800" text-anchor="middle" fill="#0A84FF">${L}</text></g>`;
}
function drawPlan(k, exp){
  const F = proj.floor, s = 1 / k, b = planBounds();
  let out = "";
  if(!exp && F.bg && S.bgImg) out += `<image href="${S.bgImg.src}" x="0" y="0" width="${F.bg.w * F.bg.scale}" height="${F.bg.h * F.bg.scale}" opacity="${F.bg.opacity}" preserveAspectRatio="none"/>`;
  if(!exp) out += grid(b.x, b.y, b.w, b.h, k);
  const t = WALL_T;
  if(hasRooms()){
    for(const r of rooms()){
      const pts = r.points.map(p => `${p.x},${p.y}`).join(" "), sel = !exp && S.sel && S.sel.kind === "room" && S.sel.id === r.id;
      out += `<polygon points="${pts}" fill="none" stroke="#9AA3AE" stroke-opacity=".55" stroke-width="${t}" stroke-linejoin="miter"/>`;
      out += `<polygon data-kind="room" data-id="${r.id}" points="${pts}" fill="${exp ? "#fff" : sel ? "rgba(10,132,255,.08)" : "rgba(255,255,255,.3)"}" stroke="${sel ? "#0A84FF" : "#3A3F47"}" stroke-width="${(sel ? 2.4 : 1.5) * s}"/>`;
    }
    for(const r of rooms()){
      const c = polyLabelPt(r.points);
      out += label(c.x, c.y, r.name, k, { size:13, weight:850, color:"#1C1C1E" });
      out += label(c.x, c.y + 16 * s, `${(Math.abs(polyArea(r.points)) / 1e6).toFixed(1).replace(".", ",")} м²`, k, { size:10.5, weight:600, color:"#5A616B" });
    }
    /* довжини стін вибраної кімнати */
    const sr = !exp && S.sel && S.sel.kind === "room" && rooms().find(r => r.id === S.sel.id);
    if(sr) sr.points.forEach((p, i) => { const q = sr.points[(i + 1) % sr.points.length], L = Math.round(Math.hypot(q.x - p.x, q.y - p.y)); if(L * k > 30) out += wallLen(p, q, L, k, sr.points, i); });
  }else if(F.showRoom){
    out += `<path d="M${-t} ${-t}H${F.width + t}V${F.depth + t}H${-t}Z M0 0V${F.depth}H${F.width}V0Z" fill="#9AA3AE" fill-rule="evenodd" opacity=".55"/>`;
    out += `<rect x="0" y="0" width="${F.width}" height="${F.depth}" fill="${exp ? "#fff" : "rgba(255,255,255,.25)"}" stroke="#3A3F47" stroke-width="${1.5 * s}"/>`;
    out += dim(0, -t - 90, F.width, -t - 90, `${F.width}`, k, { color:"#3A3F47" });
    out += dim(-t - 90, 0, -t - 90, F.depth, `${F.depth}`, k, { color:"#3A3F47" });
  }
  for(const r of rooms()) if(r.ufh) out += ufhSvg(r, k);
  for(const d of doors()) out += doorSvg(d, k, exp);
  for(const f of F.fixtures){
    const sel = !exp && S.sel && S.sel.kind === "fix" && S.sel.id === f.id;
    out += `<g data-kind="fix" data-id="${f.id}" transform="translate(${f.x} ${f.y}) rotate(${f.rotation})">${fixShape(f, k, sel)}</g>`;
    out += label(f.x, f.y + fixBox(f).h / 2 + 16 * s, fdef(f).short, k, { size:10.5 });
  }
  const order = ["sewer", "heat_r", "heat_s", "cold", "hot"];
  F.pipes.slice().sort((a, c) => order.indexOf(a.system) - order.indexOf(c.system)).forEach(p => { out += pipeSvg(p, k, exp); });
  out += pipeWallDims(k, exp);
  for(const sl of sleeves()){
    const w = pipeW(sl.d) + 36, L = WALL_T * 2.2;
    out += `<rect x="${-L / 2}" y="${-w / 2}" width="${L}" height="${w}" rx="${w / 2}" fill="none" stroke="#FF9500" stroke-width="${Math.max(2 * s, 8)}" transform="translate(${sl.x} ${sl.y}) rotate(${sl.ang * 180 / Math.PI})"/>`;
  }
  out += heightCallouts(k);
  if(!exp && S.guides && S.guides.length){ const bb = planBounds(); for(const gd of S.guides) out += gd.x != null ? `<path d="M${gd.x} ${bb.y}V${bb.y + bb.h}" stroke="#AF52DE" stroke-width="${1.4 / k}" stroke-dasharray="${8 / k} ${6 / k}" pointer-events="none"/>` : `<path d="M${bb.x} ${gd.y}H${bb.x + bb.w}" stroke="#AF52DE" stroke-width="${1.4 / k}" stroke-dasharray="${8 / k} ${6 / k}" pointer-events="none"/>`; }
  { const so2 = !exp && selObj(); if(so2 && S.sel.kind === "fix" && hasRooms()){ out += `<g pointer-events="none">${fixWallDims(so2, k)}<path d="M${so2.x - 60} ${so2.y}H${so2.x + 60}M${so2.x} ${so2.y - 60}V${so2.y + 60}" stroke="#AF52DE" stroke-width="${1.2 / k}"/></g>`; } }
  const so = !exp && selObj();
  if(so && S.sel.kind === "fix" && !hasRooms()){
    const bb = fixBox(so), l = so.x - bb.w / 2, tp = so.y - bb.h / 2;
    if(l > 0) out += dim(0, so.y, l, so.y, `${Math.round(l)}`, k);
    if(tp > 0) out += dim(so.x, 0, so.x, tp, `${Math.round(tp)}`, k);
  }
  if(S.draft && S.draft.kind === "room" && !exp){
    const pts = S.draft.points.concat(S.draft.cursor ? [S.draft.cursor] : []);
    out += `<polyline points="${pts.map(p => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="#1C1C1E" stroke-width="${3 * s}" stroke-linejoin="round"/>`;
    for(let i = 1; i < pts.length; i++){ const L = Math.round(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)); if(L) out += wallLen(pts[i - 1], pts[i], L, k, null); }
    S.draft.points.forEach(pt => { out += `<circle cx="${pt.x}" cy="${pt.y}" r="${6 * s}" fill="#1C1C1E"/>`; });
    const f0 = S.draft.points[0];
    if(S.draft.points.length >= 3) out += `<circle cx="${f0.x}" cy="${f0.y}" r="${14 * s}" fill="none" stroke="#0A84FF" stroke-width="${2.5 * s}"/>`;
    if(S.draft.cursor) out += `<circle cx="${S.draft.cursor.x}" cy="${S.draft.cursor.y}" r="${9 * s}" fill="none" stroke="#1C1C1E" stroke-width="${2 * s}"/>`;
  }else if(S.draft && !exp){
    const pts = S.draft.points.concat(S.draft.cursor ? [S.draft.cursor] : []);
    const sy = MODES[S.mode].sys;
    if(sy.length === 2 && pts.length > 1) sy.forEach((x, i) => { out += `<polyline points="${offsetLine(pts, (i ? 1 : -1) * PAIR / 2).map(p => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${SYS[x].color}" stroke-width="${pipeW(S.diam)}" stroke-linejoin="round" opacity=".6"/>`; });
    else out += `<polyline points="${pts.map(p => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${SYS[sy[0]].color}" stroke-width="${pipeW(S.diam)}" stroke-linecap="round" stroke-linejoin="round" opacity=".6"/>`;
    out += `<polyline points="${pts.map(p => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="#1C1C1E" stroke-width="${1 * s}" stroke-dasharray="${5 * s} ${4 * s}"/>`;
    S.draft.points.forEach(pt => { out += `<circle cx="${pt.x}" cy="${pt.y}" r="${6 * s}" fill="#1C1C1E"/>`; });
    if(S.draft.cursor){
      const a = S.draft.points[S.draft.points.length - 1], c = S.draft.cursor;
      out += `<circle cx="${c.x}" cy="${c.y}" r="${9 * s}" fill="none" stroke="#1C1C1E" stroke-width="${2 * s}"/>`;
      const l = Math.round(Math.hypot(c.x - a.x, c.y - a.y));
      if(l) out += label((a.x + c.x) / 2, (a.y + c.y) / 2 - 14 * s, `${l} мм`, k, { size:12, color:"#1C1C1E", weight:850 });
    }
  }
  if(S.calib && !exp){
    S.calib.pts.forEach(pt => { out += `<circle cx="${pt.x}" cy="${pt.y}" r="${8 * s}" fill="#FF9500" stroke="#fff" stroke-width="${2 * s}"/>`; });
    if(S.calib.pts.length === 2) out += `<path d="M${S.calib.pts[0].x} ${S.calib.pts[0].y}L${S.calib.pts[1].x} ${S.calib.pts[1].y}" stroke="#FF9500" stroke-width="${3 * s}"/>`;
  }
  return out;
}

/* ---------- 3D-ізометрія (автоматично з плану) ---------- */
const C30 = Math.cos(Math.PI / 6), S30 = 0.5, WALL_H = 2400;
function isoRotPt(x, y){
  const b = contentBox(), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  let dx = x - cx, dy = y - cy;
  for(let i = 0; i < S.isoRot; i++){ const t = dx; dx = -dy; dy = t; }
  return { x:cx + dx, y:cy + dy };
}
function iso(x, y, z){ const r = isoRotPt(x, y); return { x:(r.x - r.y) * C30, y:(r.x + r.y) * S30 - z }; }
const P2 = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
function isoBounds(){
  const F = proj.floor, pts = [], b = contentBox();
  (hasRooms() ? isoRooms().flatMap(r => r.points).map(p => [p.x, p.y]) : [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]).forEach(([x, y]) => { pts.push(iso(x, y, 0), iso(x, y, WALL_H)); });
  F.fixtures.forEach(f => pts.push(iso(f.x, f.y, 0)));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x:x0 - 250, y:y0 - 200, w:Math.max(...xs) - x0 + 500, h:Math.max(...ys) - y0 + 400 };
}
function footprint(f, part){
  const d = fsize(f); let x0 = -d.w / 2, y0 = -d.h / 2, x1 = d.w / 2, y1 = d.h / 2;
  if(f.type === "wc" && part === "frame") y1 = y0 + 160;
  if(f.type === "wc" && part === "bowl"){ y0 = -d.h / 2 + 160; x0 = -180; x1 = 180; }
  const a = f.rotation * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x:f.x + x * ca - y * sa, y:f.y + x * sa + y * ca }));
}
function isoBox(fp, z0, z1, fill, s){
  /* видимі грані — ті, що «дивляться» на глядача (до +x+y після повороту) */
  let o = "";
  const ctr = fp.reduce((a, p) => ({ x:a.x + p.x / 4, y:a.y + p.y / 4 }), { x:0, y:0 });
  for(let i = 0; i < 4; i++){
    const a = fp[i], b = fp[(i + 1) % 4];
    const m = isoRotPt((a.x + b.x) / 2, (a.y + b.y) / 2), c = isoRotPt(ctr.x, ctr.y);
    if((m.x - c.x) + (m.y - c.y) <= 0.5) continue;
    o += `<polygon points="${[iso(a.x, a.y, z0), iso(b.x, b.y, z0), iso(b.x, b.y, z1), iso(a.x, a.y, z1)].map(P2).join(" ")}" fill="${fill}" fill-opacity=".55" stroke="#3A3F47" stroke-width="${1 * s}"/>`;
  }
  o += `<polygon points="${fp.map(p => P2(iso(p.x, p.y, z1))).join(" ")}" fill="${fill}" fill-opacity=".75" stroke="#3A3F47" stroke-width="${1 * s}"/>`;
  return o;
}
/* 3D: усі кімнати або одна вибрана */
function isoRooms(){ const r = rooms(); if(S.isoRoom){ const one = r.filter(x => x.id === S.isoRoom); if(one.length) return one; } return r; }
function drawIso(k, exp){
  const F = proj.floor, s = 1 / k;
  let out = "";
  if(hasRooms()){
    /* кімнати довільної форми: підлога + напівпрозорі стіни по контурах (від дальніх до ближніх) */
    const rs = isoRooms(), walls = [];
    rs.forEach(r => { out += `<polygon points="${r.points.map(p => P2(iso(p.x, p.y, 0))).join(" ")}" fill="#F1F3F6" stroke="#3A3F47" stroke-width="${1.2 * s}"/>`; r.points.forEach((p, i) => walls.push([p, r.points[(i + 1) % r.points.length]])); });
    const depth = ([a, b]) => { const m = isoRotPt((a.x + b.x) / 2, (a.y + b.y) / 2); return m.x + m.y; };
    walls.sort((e1, e2) => depth(e1) - depth(e2)).forEach(([a, b]) => {
      out += `<polygon points="${[iso(a.x, a.y, 0), iso(b.x, b.y, 0), iso(b.x, b.y, WALL_H), iso(a.x, a.y, WALL_H)].map(P2).join(" ")}" fill="#9AA3AE" fill-opacity=".1" stroke="#7A828C" stroke-opacity=".8" stroke-width="${0.8 * s}"/>`;
    });
    rs.forEach(r => { const c = polyLabelPt(r.points), t = iso(c.x, c.y, 0); out += label(t.x, t.y, r.name, k, { size:11, weight:850, color:"#1C1C1E" }); });
  }
  const corners = [[0, 0], [F.width, 0], [F.width, F.depth], [0, F.depth]].map(([x, y]) => ({ x, y }));
  if(!hasRooms()) out += `<polygon points="${corners.map(p => P2(iso(p.x, p.y, 0))).join(" ")}" fill="#F1F3F6" stroke="#3A3F47" stroke-width="${1.4 * s}"/>`;
  /* сітка підлоги через 500 мм */
  let g = "";
  for(let x = 500; x < F.width; x += 500) g += `M${P2(iso(x, 0, 0))}L${P2(iso(x, F.depth, 0))}`;
  for(let y = 500; y < F.depth; y += 500) g += `M${P2(iso(0, y, 0))}L${P2(iso(F.width, y, 0))}`;
  if(!hasRooms()) out += `<path d="${g}" stroke="rgba(31,107,242,.18)" stroke-width="${s}"/>`;
  /* напівпрозорі стіни: дві задні — повні, передні — лише контур */
  if(F.showRoom && !hasRooms()){
    const edges = corners.map((a, i) => [a, corners[(i + 1) % 4]]);
    const depth = ([a, b]) => { const m = isoRotPt((a.x + b.x) / 2, (a.y + b.y) / 2); return m.x + m.y; };
    const sorted = edges.slice().sort((e1, e2) => depth(e1) - depth(e2));
    sorted.slice(0, 2).forEach(([a, b]) => {
      out += `<polygon points="${[iso(a.x, a.y, 0), iso(b.x, b.y, 0), iso(b.x, b.y, WALL_H), iso(a.x, a.y, WALL_H)].map(P2).join(" ")}" fill="#9AA3AE" fill-opacity=".16" stroke="#7A828C" stroke-width="${1 * s}"/>`;
    });
    sorted.slice(2).forEach(([a, b]) => {
      out += `<path d="M${P2(iso(a.x, a.y, WALL_H))}L${P2(iso(b.x, b.y, WALL_H))}" stroke="#9AA3AE" stroke-width="${1 * s}" stroke-dasharray="${6 * s} ${5 * s}"/>`;
    });
    corners.forEach(c => { out += `<path d="M${P2(iso(c.x, c.y, 0))}L${P2(iso(c.x, c.y, WALL_H))}" stroke="#9AA3AE" stroke-width="${0.8 * s}"/>`; });
  }
  /* прилади — від дальніх до ближніх */
  const fx = F.fixtures.slice().sort((a, b) => { const ra = isoRotPt(a.x, a.y), rb = isoRotPt(b.x, b.y); return (ra.x + ra.y) - (rb.x + rb.y); });
  const fill = { collector:"#FFE8B3", wc:"#E6ECF3", sink:"#FFFFFF", bath:"#FFFFFF", shower:"#E6ECF3", drain:"#C9D1DB", boiler:"#FFD9D6", radiator:"#FFE3CC", towel:"#FFE3CC", valve:"#FFE3CC", mixer:"#F5F7FA", cabin:"#E6ECF3", ksink:"#FFFFFF", washer:"#F5F7FA", dryer:"#F5F7FA", dish:"#F5F7FA", stove:"#F5F7FA", fridge:"#F5F7FA" };
  for(const f of fx){
    const d = fdef(f);
    if(f.type === "riser"){
      const a = iso(f.x, f.y, 0), b = iso(f.x, f.y, WALL_H);
      out += `<path d="M${P2(a)}L${P2(b)}" stroke="#7A828C" stroke-width="${110}" stroke-opacity=".55" stroke-linecap="butt"/>`;
      out += label(b.x, b.y - 10 * s, "Стояк Ø110", k, { size:10 });
      continue;
    }
    if(f.type === "wc"){
      out += isoBox(footprint(f, "frame"), 0, 1120, fill.wc, s);
      out += isoBox(footprint(f, "bowl"), 300, 420, "#FFFFFF", s);
    }else out += isoBox(footprint(f, ""), d.z[0], d.z[1], fill[f.type] || "#fff", s);
    const top = iso(f.x, f.y, d.z[1]);
    out += label(top.x, top.y - 12 * s, d.short, k, { size:10 });
  }
  /* труби: горизонталь по підлозі + вертикальні підйоми/опуски до виводів */
  const order = ["sewer", "heat_r", "heat_s", "cold", "hot"];
  const pipes = F.pipes.slice().sort((a, b) => order.indexOf(a.system) - order.indexOf(b.system));
  const vert = [];
  for(const p of pipes){
    const col = SYS[p.system].color, w = Math.max(pipeW(p.diameter) * 0.9, 2.2 * s);
    const z = SYS[p.system].water ? 30 : 0;
    out += `<polyline points="${p.points.map(q => P2(iso(q.x, q.y, z))).join(" ")}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
    [p.points[0], p.points[p.points.length - 1]].forEach(pt => {
      const f = fixtureAt(pt); if(!f || f.type === "riser" || f.type === "drain") return;
      const H = SYS[p.system].water ? f.hW : f.hS;
      if(!(H > z)) return;
      vert.push({ pt, z, H, col, w, sys:p.system, fid:f.id });
    });
    /* діаметр на найдовшому відрізку */
    let best = 0, bi = -1;
    for(let i = 1; i < p.points.length; i++){ const l = Math.hypot(p.points[i].x - p.points[i - 1].x, p.points[i].y - p.points[i - 1].y); if(l > best){ best = l; bi = i; } }
    if(bi > 0 && best * k > 60){ const m = iso((p.points[bi - 1].x + p.points[bi].x) / 2, (p.points[bi - 1].y + p.points[bi].y) / 2, z); out += label(m.x, m.y - 8 * s, `Ø${p.diameter}`, k, { size:9.5, color:col, weight:850 }); }
  }
  const labeled = new Set();
  for(const v of vert){
    const a = iso(v.pt.x, v.pt.y, v.z), b = iso(v.pt.x, v.pt.y, v.H);
    out += `<path d="M${P2(a)}L${P2(b)}" stroke="${v.col}" stroke-width="${v.w}" stroke-linecap="round"/>`;
    out += `<circle cx="${b.x}" cy="${b.y}" r="${Math.max(v.w * 0.9, 3 * s)}" fill="#fff" stroke="${v.col}" stroke-width="${1.6 * s}"/>`;
    const key = `${v.fid}|${SYS[v.sys].water ? "w" : "s"}`;   /* одна виноска на прилад, навіть якщо підходять ХВП і ГВП */
    if(!labeled.has(key)){ labeled.add(key); out += callout(b.x, b.y, SYS[v.sys].water ? 16 : -16, -16, `H = ${v.H}`, k, SYS[v.sys].water ? "#1C1C1E" : SYS.sewer.color); }
  }
  return out;
}

/* ---------- Розгортка стіни ---------- */
function witemShape(it, k, sel){
  const d = WITEM[it.type], s = 1 / k, w = d.w, h = d.h, y = -it.h;
  const stc = sel ? "#0A84FF" : "#3A3F47", st = `stroke="${stc}" stroke-width="${(sel ? 2.4 : 1.5) * s}"`;
  switch(it.type){
    case "wp_cold": case "wp_hot": { const col = SYS[it.system].color;
      return `<circle cx="${it.x}" cy="${y}" r="${Math.max(30, 8 * s)}" fill="${col}" stroke="${sel ? "#0A84FF" : "#fff"}" stroke-width="${(sel ? 3 : 1.5) * s}"/><circle cx="${it.x}" cy="${y}" r="${Math.max(12, 3 * s)}" fill="#fff"/>`; }
    case "mixer": return `<rect x="${it.x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="14" fill="#F5F7FA" ${st}/><circle cx="${it.x}" cy="${y}" r="45" fill="#fff" ${st}/><path d="M${it.x - 45} ${y}H${it.x + 45}" ${st}/>`;
    case "frame": return `<rect x="${it.x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" fill="rgba(122,130,140,.08)" ${st}/><path d="M${it.x - w / 2} ${y - h / 2}L${it.x + w / 2} ${y + h / 2}M${it.x + w / 2} ${y - h / 2}L${it.x - w / 2} ${y + h / 2}" stroke="${stc}" stroke-width="${0.8 * s}" stroke-dasharray="${6 * s} ${5 * s}"/><rect x="${it.x - 125}" y="${y - h / 2 + 120}" width="250" height="160" rx="10" fill="#fff" ${st}/>`;
    case "sew50": case "sew110": { const r = Math.max(d.w / 2, 7 * s);
      return `<circle cx="${it.x}" cy="${y}" r="${r}" fill="#7A828C" stroke="${sel ? "#0A84FF" : "#fff"}" stroke-width="${(sel ? 3 : 1.5) * s}"/><circle cx="${it.x}" cy="${y}" r="${r * 0.55}" fill="#fff"/>`; }
    case "towel": return `<rect x="${it.x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="20" fill="none" ${st}/>${[0.2, 0.4, 0.6, 0.8].map(f => `<path d="M${it.x - w / 2} ${y - h / 2 + h * f}H${it.x + w / 2}" ${st}/>`).join("")}`;
  }
  return "";
}
function drawWall(k, exp, wall){
  const W = wall || curWall(), s = 1 / k;
  let out = "";
  if(!exp) out += grid(-250, -W.height - 250, W.length + 600, W.height + 550, k);
  out += `<rect x="0" y="${-W.height}" width="${W.length}" height="${W.height}" fill="${exp ? "#fff" : "rgba(255,255,255,.45)"}" stroke="#3A3F47" stroke-width="${1.5 * s}"/>`;
  out += `<path d="M-200 0H${W.length + 200}" stroke="#1C1C1E" stroke-width="${3 * s}"/>`;
  out += `<path d="M-200 0H${W.length + 200}" stroke="#9AA3AE" stroke-width="${16 * s}" stroke-opacity=".25" transform="translate(0 ${9 * s})"/>`;
  out += label(-12 * s, 4 * s, "±0.000", k, { anchor:"end", size:11, weight:850, color:"#1C1C1E" });
  out += label(W.length + 30 * s, 16 * s, "чистова підлога", k, { anchor:"end", size:10, color:"#5A616B" });
  out += dim(0, -W.height - 110, W.length, -W.height - 110, `${W.length}`, k, { color:"#3A3F47" });
  out += dim(W.length + 120, 0, W.length + 120, -W.height, `${W.height}`, k, { color:"#3A3F47" });
  out += label(W.length / 2, -W.height - 110 - 26 * s, W.name, k, { size:13, weight:850 });
  /* вікна й двері */
  for(const o of wallOpenings(W)){
    out += `<rect x="${o.x0}" y="${-o.z1}" width="${o.x1 - o.x0}" height="${o.z1 - o.z0}" fill="${o.win ? "rgba(90,200,250,.18)" : "rgba(154,163,174,.12)"}" stroke="#3A3F47" stroke-width="${1.3 * s}"/>`;
    if(o.win) out += `<path d="M${(o.x0 + o.x1) / 2} ${-o.z1}V${-o.z0}" stroke="#3A3F47" stroke-width="${0.8 * s}"/>`;
    else out += `<path d="M${o.x0} ${-o.z1}L${(o.x0 + o.x1) / 2} 0L${o.x1} ${-o.z1}" fill="none" stroke="#3A3F47" stroke-width="${0.8 * s}" stroke-dasharray="${5 * s} ${4 * s}"/>`;
    out += label((o.x0 + o.x1) / 2, -o.z1 + 18 * s, o.win ? (o.d.full ? "Вікно в підлогу" : `Вікно · підв. ${o.z0}`) : "Двері", k, { size:10, color:"#5A616B" });
  }
  /* труби, що йдуть уздовж цієї стіни (у підлозі), і підйоми до виводів */
  const fl = wallFixtures(W), chain = [];
  const G = WGEO.get(W.id);
  if(G){
    const ZP = { cold:40, hot:110, heat_s:40, heat_r:110, sewer:0 }, order = ["sewer", "heat_r", "heat_s", "cold", "hot"];
    const pr = pt => ({ t:(pt.x - G.p.x) * G.u.x + (pt.y - G.p.y) * G.u.y, d:(pt.x - G.p.x) * G.n.x + (pt.y - G.p.y) * G.n.y });
    const labels = new Set();
    proj.floor.pipes.slice().sort((a, b) => order.indexOf(a.system) - order.indexOf(b.system)).forEach(p => {
      const col = SYS[p.system].color, sew = p.system === "sewer", z = sew ? p.diameter / 2 + 5 : ZP[p.system], sw = sew ? p.diameter : Math.max(pipeW(p.diameter), 3 * s);
      for(let i = 1; i < p.points.length; i++){
        const A = pr(p.points[i - 1]), B = pr(p.points[i]);
        if(Math.abs(A.d - B.d) > 5) continue;                       /* лише паралельні стіні */
        if(A.d < -60 || A.d > 600) continue;                         /* біля стіни, з боку кімнати */
        const x0 = Math.max(0, Math.min(A.t, B.t)), x1 = Math.min(W.length, Math.max(A.t, B.t)); if(x1 - x0 < 20) continue;
        out += `<path d="M${x0} ${-z}H${x1}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"${sew ? ` stroke-opacity=".8"` : ""}/>`;
        const key = p.system + p.diameter;
        if(!labels.has(key) && (x1 - x0) * k > 70){ labels.add(key); out += label((x0 + x1) / 2, -z - 14 * s, `${sysShort(p.system)} Ø${p.diameter}`, k, { size:10, color:col, weight:850 }); }
      }
    });
  }
  /* прилади з плану й виводи з висотами (сині цифри — натиснути, щоб змінити) */
  fl.forEach(({ f, x, wid, sys }, i) => {
    const d = fdef(f), sel = !exp && S.sel && S.sel.kind === "fix" && S.sel.id === f.id;
    const z0 = Math.max(0, d.z[0]), z1 = Math.max(z0 + 20, d.z[1]);
    const top = elevTop(f, z1);
    out += `<g data-kind="fix" data-id="${f.id}">${elevShape(f, x, wid, k, sel)}</g>`;
    out += label(x, -top - 10 * s, d.short, k, { size:10, color:"#7A828C", weight:700 });
    const outs = [];
    const hasW = d.hW != null && f.type !== "drain", hasS = d.hS != null && f.type !== "drain" && f.type !== "riser";
    const water = ["cold", "hot", "heat_s", "heat_r"].filter(x => sys.has(x));
    if(hasW){
      const list = water.length ? water : (f.type === "radiator" || f.type === "towel" || f.type === "valve" ? ["heat_s", "heat_r"] : d.cold ? ["cold"] : ["cold", "hot"]);
      list.forEach((sy, j) => outs.push({ sy, x:x + (j - (list.length - 1) / 2) * 150, z:f.hW, key:"hW", planned:!sys.has(sy) }));
    }
    if(hasS && (sys.has("sewer") || !water.length)) outs.push({ sy:"sewer", x:x + (hasW ? 0 : 0), z:f.hS, key:"hS", planned:!sys.has("sewer") });
    outs.forEach(o => {
      if(o.planned || !G) return;
      const col = SYS[o.sy].color, zf = o.sy === "sewer" ? 30 : ({ cold:40, hot:110, heat_s:40, heat_r:110 })[o.sy];
      const sw = o.sy === "sewer" ? 50 : Math.max(pipeW(16), 3 * s);
      if(o.z > zf) out += `<path d="M${x} ${-zf}H${o.x}V${-o.z}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linejoin="round"${o.sy === "sewer" ? ` stroke-opacity=".8"` : ""}/>`;
    });
    outs.forEach(o => {
      const col = SYS[o.sy].color, r = o.sy === "sewer" ? 45 : 30;
      out += `<circle cx="${o.x}" cy="${-o.z}" r="${Math.max(r, 6 * s)}" fill="${o.planned ? "#fff" : col}" stroke="${col}" stroke-width="${2 * s}"/>${o.planned ? "" : `<circle cx="${o.x}" cy="${-o.z}" r="${Math.max(r * 0.4, 2.4 * s)}" fill="#fff"/>`}`;
    });
    /* одна мітка H на кожну висоту приладу */
    [["hW", "H", "#0A84FF"], ["hS", "Hк", "#5A616B"]].forEach(([key, nm, col], j) => {
      const o = outs.filter(q => q.key === key); if(!o.length) return;
      const left = key === "hS", z = f[key], txt = `${nm} ${z}`, tw = (txt.length * 7.2 + 14) * s;
      const xr = left ? Math.min(...o.map(q => q.x)) - 60 : Math.max(...o.map(q => q.x)) + 60, lx = left ? xr - tw / 2 - 8 * s : xr + tw / 2 + 8 * s;
      out += `<path d="M${xr + (left ? 40 : -40)} ${-z}H${lx + (left ? tw / 2 : -tw / 2)}" stroke="${col}" stroke-width="${0.9 * s}"/>`;
      if(exp) out += label(lx, -z + 4 * s, txt, k, { size:10.5, color:"#1C1C1E", weight:850 });
      else out += `<g data-dim="fh:${f.id}:${key}" transform="translate(${lx} ${-z})"><rect x="${-tw / 2}" y="${-12 * s}" width="${tw}" height="${24 * s}" rx="${6 * s}" fill="${col}"/><text y="${4.5 * s}" font-size="${12 * s}" font-weight="800" text-anchor="middle" fill="#fff">${txt}</text></g>`;
    });
    /* відстань від лівого кута до осі приладу */
    outs.forEach(o => chain.push(Math.round(o.x)));
  });
  /* ланцюжок розмірів X під підлогою: від лівого кута до кожного виводу */
  const xs = [...new Set(chain.filter(v => v > 0 && v < W.length))].sort((a, b) => a - b);
  if(xs.length){
    const yy = 60 + 30 * s, pts = [0, ...xs, W.length];
    for(let i = 1; i < pts.length; i++) if(pts[i] - pts[i - 1] >= 1) out += dim(pts[i - 1], yy, pts[i], yy, `${pts[i] - pts[i - 1]}`, k, { color:"#3A3F47" });
    xs.forEach(v => { out += `<path d="M${v} 0V${yy + 8 * s}" stroke="#9AA3AE" stroke-width="${0.8 * s}" stroke-dasharray="${4 * s} ${3 * s}"/>`; });
  }
  for(const it of W.items){
    const sel = !exp && S.sel && S.sel.kind === "wi" && S.sel.id === it.id;
    out += `<g data-kind="wi" data-id="${it.id}">${witemShape(it, k, sel)}</g>`;
    if(exp || k > 0.12) out += label(it.x, -it.h - WITEM[it.type].h / 2 - Math.max(14 * s, 40), WITEM[it.type].short, k, { size:10 });
  }
  const list = exp ? W.items : W.items.filter(it => S.sel && S.sel.kind === "wi" && S.sel.id === it.id);
  list.forEach((it, i) => {
    const d = WITEM[it.type];
    const xOff = it.x + d.w / 2 + Math.max(80, 40 * s) + (exp ? (i % 3) * 30 * s : 0);
    const yOff = -it.h - d.h / 2 - Math.max(110, 52 * s) - (exp ? (i % 3) * 26 * s : 0);
    const extH = `<path d="M${it.x} ${-it.h}H${xOff + 10 * s}" stroke="#0A84FF" stroke-width="${0.8 * s}" stroke-dasharray="${4 * s} ${3 * s}"/>`;
    const extX = `<path d="M${it.x} ${-it.h}V${yOff - 10 * s}M0 0V${yOff - 10 * s}" stroke="#0A84FF" stroke-width="${0.8 * s}" stroke-dasharray="${4 * s} ${3 * s}"/>`;
    if(it.h > 0) out += dim(xOff, 0, xOff, -it.h, `H ${Math.round(it.h)}`, k, { edit:exp ? "" : "h", ext:extH });
    if(it.x > 0) out += dim(0, yOff, it.x, yOff, `X ${Math.round(it.x)}`, k, { edit:exp ? "" : "x", ext:extX });
  });
  return out;
}

function draw(){
  if(!S.ready){ svg.innerHTML = ""; return; }
  const v = getView();
  const body = S.tab === "plan" ? drawPlan(v.k, false) : S.tab === "iso" ? drawIso(v.k, false) : drawWall(v.k, false);
  svg.innerHTML = `<g transform="translate(${v.tx} ${v.ty}) scale(${v.k})" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif">${body}</g>`;
}

/* ---------- Інтерфейс ---------- */
const ICON = {
  select:'<path d="M5 3l14 7-6 2-2 6z"/>',
  pipe:'<path d="M3 18h6V8h12"/><circle cx="9" cy="18" r="1.6"/><circle cx="9" cy="8" r="1.6"/>',
  collector:'<rect x="3" y="8" width="18" height="8" rx="1.5"/><circle cx="8" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="16" cy="12" r="1.3"/>',
  wc:'<rect x="6" y="3" width="12" height="5" rx="1"/><ellipse cx="12" cy="14.5" rx="5" ry="6.5"/>',
  sink:'<rect x="3" y="6" width="18" height="13" rx="4"/><ellipse cx="12" cy="13.5" rx="6" ry="3.5"/>',
  bath:'<rect x="2" y="7" width="20" height="10" rx="2.5"/><rect x="4.5" y="9" width="15" height="6" rx="3"/>',
  shower:'<path d="M5 20V8a4 4 0 0 1 8 0"/><path d="M10 10h6"/><path d="M11 13v1M13 13v2M15 13v1"/>',
  drain:'<rect x="6" y="6" width="12" height="12" rx="1.5"/><path d="M9 10h6M9 12h6M9 14h6"/>',
  boiler:'<rect x="7" y="2.5" width="10" height="17" rx="5"/><path d="M10 22v-2.5M14 22v-2.5"/>',
  riser:'<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="3"/>',
  radiator:'<rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M7.5 6v12M12 6v12M16.5 6v12"/>',
  towel:'<path d="M7 3v18M17 3v18M7 7h10M7 11h10M7 15h10"/>',
  wp_cold:'<circle cx="12" cy="12" r="6" fill="#1E6FE8" stroke="none"/><circle cx="12" cy="12" r="2.2" fill="#fff" stroke="none"/>',
  wp_hot:'<circle cx="12" cy="12" r="6" fill="#E5322D" stroke="none"/><circle cx="12" cy="12" r="2.2" fill="#fff" stroke="none"/>',
  mixer:'<rect x="5" y="5" width="14" height="14" rx="2"/><circle cx="12" cy="12" r="3.5"/>',
  frame:'<rect x="6" y="2.5" width="12" height="19"/><rect x="9" y="5" width="6" height="4" rx="1"/>',
  sew50:'<circle cx="12" cy="12" r="5" fill="#7A828C" stroke="none"/><circle cx="12" cy="12" r="2.4" fill="#fff" stroke="none"/>',
  sew110:'<circle cx="12" cy="12" r="8" fill="#7A828C" stroke="none"/><circle cx="12" cy="12" r="4" fill="#fff" stroke="none"/>',
  rot:'<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>',
  valve:'<path d="M3 12h18"/><path d="M8 7l8 10M8 17l8-10M8 7v10M16 7v10"/>',
  window:'<path d="M3 9h18M3 15h18M3 9v6M21 9v6M12 9v6"/>',
  door:'<path d="M3 20h3M18 20h3M6 20V5"/><path d="M6 5a15 15 0 0 1 12 15" stroke-dasharray="2 2.4"/>',
  cabin:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 3l18 18M21 3L3 21" stroke-dasharray="2 2"/><circle cx="12" cy="12" r="2"/>',
  ksink:'<rect x="2" y="7" width="20" height="12" rx="2"/><rect x="5" y="10" width="14" height="7" rx="2"/><path d="M12 7V3h3"/>',
  washer:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M4 7h16"/><circle cx="12" cy="14" r="4.5"/>',
  dryer:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M4 7h16"/><circle cx="12" cy="14" r="4.5"/><path d="M9.5 14c1-1 2 1 2.5 0s1.5 1 2.5 0"/>',
  dish:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M4 6.5h16M7 11h10M7 15h10" stroke-dasharray="2 1.5"/>',
  stove:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="2.5"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/><circle cx="16" cy="16" r="2.5"/>',
  fridge:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 9h14M8 5v2M8 12v3"/>',
  room:'<path d="M3 3h12v5h6v13H3z"/><circle cx="3" cy="3" r="1.6"/><circle cx="15" cy="8" r="1.6"/>'
};
const ic = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n] || ""}</svg>`;

function ui(){
  ["Plan", "Iso", "Wall"].forEach(t => $("tab" + t).classList.toggle("on", S.tab === t.toLowerCase()));
  $("undoBtn").disabled = !S.undo.length && !S.draft;
  $("redoBtn").disabled = !S.redo.length;
  $("closeBtn").hidden = !EMBED;
  $("sizeBtn").innerHTML = S.tab === "wall"
    ? `<small>${esc(curWall().name)}</small> ${curWall().length} × ${curWall().height}`
    : hasRooms() ? `${proj.floor.bg && S.bgImg ? "📷 " : ""}⬚ ${rooms().length} ${rooms().length === 1 ? "кімната" : rooms().length < 5 ? "кімнати" : "кімнат"}`
    : `${proj.floor.bg && S.bgImg ? "📷 " : ""}${proj.floor.width} × ${proj.floor.depth}`;
  let pal = "";
  if(S.tab === "plan"){
    pal += `<button type="button" class="${S.tool === "select" ? "on" : ""}" onclick="P.setTool('select')">${ic("select")}Вибір</button>`;
    pal += `<button type="button" class="${S.tool === "room" ? "on" : ""}" onclick="P.setTool('room')">${ic("room")}Кімната</button>`;
    pal += `<button type="button" onclick="P.addDoor()">${ic("door")}Двері</button>`;
    pal += `<button type="button" onclick="P.addWindow()">${ic("window")}Вікно</button>`;
    pal += `<button type="button" class="${S.tool === "pipe" ? "on" : ""}" onclick="P.setTool('pipe')">${ic("pipe")}Траса</button><span class="sep"></span>`;
    pal += Object.entries(FIX).map(([t, d]) => `<button type="button" onclick="P.addFix('${t}')">${ic(t)}${esc(d.short)}</button>`).join("");
  }else if(S.tab === "iso"){
    pal += `<button type="button" onclick="P.isoRotate()">${ic("rot")}Повернути</button>`;
    if(hasRooms()) pal += `<span class="sep"></span><button type="button" class="${!S.isoRoom ? "on" : ""}" onclick="P.isoRoom('')" style="width:auto;padding:0 .625rem">Усі кімнати</button>` + rooms().map(r => `<button type="button" class="${S.isoRoom === r.id ? "on" : ""}" onclick="P.isoRoom('${r.id}')" style="width:auto;padding:0 .625rem">${esc(r.name)}</button>`).join("");
    else pal += `<span class="isoNote">3D будується з плану сам: підйоми до приладів — за висотами H. Змінити H — на «2D План», натиснувши прилад.</span>`;
  }else{
    pal += wallList().map((w, i) => `<button type="button" class="${i === S.wall ? "on" : ""}" onclick="P.setWall(${i})" style="width:auto;min-width:4.25rem;padding:0 .5rem;font-size:.8125rem">${esc(w.name)}</button>`).join("");
    pal += `<button type="button" onclick="P.addWall()" style="font-size:.8125rem"><b style="font-size:1.25rem;line-height:1">＋</b>Стіна</button><span class="sep"></span>`;
    pal += Object.entries(WITEM).map(([t, d]) => `<button type="button" onclick="P.addWi('${t}')">${ic(t)}${esc(d.short)}</button>`).join("");
  }
  $("pal").innerHTML = pal;
  ctx(); hint(); count(); draw();
}
function ctx(){
  const o = selObj();
  let h = "";
  if(S.tab === "plan" && S.calib){
    h = `<span class="lbl">Калібрування фото</span><button type="button" class="chip danger" onclick="P.calibCancel()">Скасувати</button>`;
  }else if(S.tab === "plan" && S.tool === "room"){
    const n = S.draft ? S.draft.points.length : 0;
    if(n >= 3) h += `<button type="button" class="chip p" onclick="P.finish()">Замкнути</button>`;
    if(n) h += `<button type="button" class="chip" onclick="P.undo()">↶ точка</button><button type="button" class="chip danger" onclick="P.cancelDraft()">Скасувати</button>`;
    h += `<button type="button" class="chip ${S.angle45 ? "on" : ""}" onclick="P.toggle45()">${S.angle45 ? "90°+45°" : "90°"}</button>`;
    if(!n) h += `<span class="lbl" style="font-weight:600">${proj.floor.bg && S.bgImg ? "Обведіть кімнату по фото" : "Обведіть кімнату по стінах"}</span>`;
  }else if(o && S.sel.kind === "room"){
    const a = Math.abs(polyArea(o.points)) / 1e6;
    h += `<button type="button" class="chip on" onclick="P.renameRoom()">✎ ${esc(o.name)}</button><span class="lbl">${a.toFixed(1).replace(".", ",")} м² · стін: ${o.points.length}</span><button type="button" class="chip ${o.ufh ? "on" : ""}" onclick="P.setUfh('${o.ufh ? "off" : 150}')">♨ Тепла підлога</button>`;
    if(o.ufh) h += [100, 150, 200].map(st => `<button type="button" class="chip ${o.ufh.step === st ? "on" : ""}" onclick="P.setUfh(${st})">крок ${st}</button>`).join("");
    h += `<button type="button" class="chip danger" onclick="P.del()">Видалити кімнату</button>`;
  }else if(o && S.sel.kind === "door"){
    const G = doorGeo(o);
    if(o.kind === "window"){
      h += `<span class="lbl">Вікно</span><span class="num">Ширина <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(o.width)}" onchange="P.setDoor('width',this.value)" onfocus="this.select()"></span>`;
      h += `<button type="button" class="chip ${o.full ? "on" : ""}" onclick="P.setDoor('full')">Від підлоги до стелі</button>`;
      if(!o.full) h += `<span class="num">Підвіконня <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(o.sill)}" onchange="P.setDoor('sill',this.value)" onfocus="this.select()"></span><span class="num">Висота <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(o.height)}" onchange="P.setDoor('height',this.value)" onfocus="this.select()"></span>`;
      h += `<span class="num">Від кута <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(G ? G.off : o.off)}" onchange="P.setDoor('off',this.value)" onfocus="this.select()"></span><button type="button" class="chip danger" onclick="P.del()">Видалити</button>`;
    }else{
    h += `<span class="lbl">Двері</span><span class="num">Проєм <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(o.width)}" onchange="P.setDoor('width',this.value)" onfocus="this.select()"></span>`;
    h += [600, 700, 800, 900].map(w => `<button type="button" class="chip ${o.width === w ? "on" : ""}" onclick="P.setDoor('width',${w})">${w}</button>`).join("");
    h += `<span class="num">Від кута <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(G ? G.off : o.off)}" onchange="P.setDoor('off',this.value)" onfocus="this.select()"></span>`;
    h += `<button type="button" class="chip" onclick="P.setDoor('flip')">⇄ Петлі</button><button type="button" class="chip" onclick="P.setDoor('out')">${o.out ? "Відчин. назовні" : "Відчин. всередину"}</button><button type="button" class="chip danger" onclick="P.del()">Видалити</button>`;
    }
  }else if(S.tab === "plan" && S.tool === "pipe"){
    h += Object.entries(MODES).map(([m, d]) => `<button type="button" class="chip ${S.mode === m ? "on" : ""}" onclick="P.setMode('${m}')">${d.sys.map(x => `<span class="dot" style="background:${SYS[x].color}"></span>`).join("")}${d.label}</button>`).join("");
    h += `<span class="vsep"></span>` + diamsFor(S.mode).map(d => `<button type="button" class="chip ${S.diam === d ? "on" : ""}" onclick="P.setDiam(${d})">Ø${d}</button>`).join("");
    h += `<button type="button" class="chip ${S.angle45 ? "on" : ""}" onclick="P.toggle45()">${S.angle45 ? "90°+45°" : "90°"}</button>`;
    if(S.draft && S.draft.points.length) h = `<button type="button" class="chip p" onclick="P.finish()">Готово</button><button type="button" class="chip danger" onclick="P.cancelDraft()">Скасувати</button><span class="vsep"></span>` + h;
  }else if(o && S.sel.kind === "fix"){
    const d = fdef(o), sz = fsize(o);
    h += `<span class="lbl">${esc(d.label)}</span>`;
    if(o.type === "boiler") h += Object.entries(BOIL).map(([k2, b]) => `<button type="button" class="chip ${(o.kind || "round") === k2 ? "on" : ""}" onclick="P.setBoil('${k2}')">${b.label}</button>`).join("");
    if(o.type === "radiator") h += Object.entries(RAD).map(([k2, r]) => `<button type="button" class="chip ${(o.kind || "panel") === k2 ? "on" : ""}" onclick="P.setRad('${k2}')">${r.label}</button>`).join("");
    if(S.tab === "plan") h += `<button type="button" class="chip" onclick="P.rotate()">⟳ 90°</button>`;
    else { const it = wallFixtures(curWall()).find(q => q.f === o); if(it) h += `<span class="num">X <input inputmode="numeric" pattern="[0-9]*" value="${it.x}" onchange="P.setFixX(this.value)" onfocus="this.select()"></span>`; }
    if(SIZED.includes(o.type)) h += `<span class="num">Ш <input inputmode="numeric" pattern="[0-9]*" value="${sz.w}" onchange="P.setFixSize('w',this.value)" onfocus="this.select()"></span><span class="num">Г <input inputmode="numeric" pattern="[0-9]*" value="${sz.h}" onchange="P.setFixSize('d',this.value)" onfocus="this.select()"></span>`;
    if(d.hW != null) h += `<span class="num">H <input inputmode="numeric" pattern="[0-9]*" value="${o.hW}" onchange="P.setFixH('hW',this.value)" onfocus="this.select()"></span>`;
    if(d.hS != null && o.type !== "drain") h += `<span class="num">Hк <input inputmode="numeric" pattern="[0-9]*" value="${o.hS}" onchange="P.setFixH('hS',this.value)" onfocus="this.select()"></span>`;
    h += `<button type="button" class="chip danger" onclick="P.del()">Видалити</button>`;
  }else if(o && S.sel.kind === "pipe"){
    const grp = groupOf(o), sewer = o.system === "sewer";
    h += `<span class="lbl">${grp.map(x => sysShort(x.system)).join(" + ")} · ${fmtM(grp.reduce((a, x) => a + (x.length || 0), 0))} м</span>`;
    h += (sewer ? DIAMS.sewer : DIAMS.water).map(d => `<button type="button" class="chip ${o.diameter === d ? "on" : ""}" onclick="P.pipeDiam(${d})">Ø${d}</button>`).join("");
    h += `<button type="button" class="chip danger" onclick="P.del()">Видалити</button>`;
  }else if(o && S.sel.kind === "wi"){
    h += `<span class="lbl">${esc(WITEM[o.type].label)}</span>
      <span class="num">X <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(o.x)}" onchange="P.setXY('x',this.value)" onfocus="this.select()"></span>
      <span class="num">H <input inputmode="numeric" pattern="[0-9]*" value="${Math.round(o.h)}" onchange="P.setXY('h',this.value)" onfocus="this.select()"></span>
      <button type="button" class="chip danger" onclick="P.del()">Видалити</button>`;
  }
  if(!h && S.tab === "wall"){ const L = wallList(); h = `<button type="button" class="chip" onclick="P.setWall(${S.wall - 1})">‹</button><span class="lbl">${S.wall + 1} / ${L.length} · ${esc(curWall().name)}</span><button type="button" class="chip" onclick="P.setWall(${S.wall + 1})">›</button>`; }
  if(!h && S.tab === "plan" && hasRooms()) h = rooms().map(r => `<button type="button" class="chip" onclick="P.selRoom('${r.id}')">${esc(r.name)}</button>`).join("") + `<button type="button" class="chip" onclick="P.setTool('room')">＋ Кімната</button>`;
  $("ctx").innerHTML = h || `<span class="lbl" style="font-weight:600">${S.tab === "plan" ? "Натисніть прилад або трасу, щоб змінити" : S.tab === "iso" ? "Два пальці — масштаб і зсув" : "Натисніть елемент, щоб побачити висоти"}</span>`;
}
function hint(){
  let t = "";
  if(S.calib) t = S.calib.pts.length ? "Тепер торкніться другого кінця цієї стіни на фото" : "Торкніться початку стіни, довжину якої знаєте (на фото)";
  else if(S.tab === "plan" && S.tool === "room") t = !S.draft ? "Торкніться кута кімнати й ведіть пальцем уздовж стін. Ніша чи виступ — просто ще точки"
    : S.draft.points.length >= 3 ? `Ведіть пальцем уздовж стін — ${S.angle45 ? "90° або 45°" : "90°"}. Дотик у першу (синю) точку замикає контур` : `Ведіть пальцем уздовж стін — ${S.angle45 ? "90° або 45°" : "90°"}. Відпустіть — кут кімнати`;
  else if(S.tab === "plan" && S.tool === "pipe") t = !S.draft ? `${MODES[S.mode].label}: торкніться початку траси. Пересунути креслення — двома пальцями`
    : `Ведіть пальцем — лінія тримає ${S.angle45 ? "90° або 45°" : "90°"}. Відпустіть — точка. Дотик у ту саму точку або до приладу — кінець`;
  else if(S.tab === "plan" && !proj.floor.fixtures.length && !proj.floor.pipes.length) t = hasRooms() ? "Додайте прилади з панелі внизу й перетягніть. Потім — «Траса»" : "Складна кімната чи кілька кімнат — «Кімната» внизу. Або додайте прилади й «Трасу»";
  else if(S.tab === "wall" && WGEO.get(curWall().id) && wallList().length > 1 && !S.sel && !S.wallHinted){ t = "Гортайте пальцем вліво/вправо — наступна стіна. Сині цифри H — натисніть, щоб змінити висоту"; clearTimeout(S.wht); S.wht = setTimeout(() => { S.wallHinted = true; hint(); }, 3500); }
  else if(S.tab === "wall" && !curWall().items.length && !wallFixtures(curWall()).length) t = "Біля цієї стіни на плані немає приладів. Можна додати водорозетку, змішувач чи вивід вручну";
  else if(S.sel && S.sel.kind === "wi") t = "Натисніть синю цифру H або X, щоб ввести точне значення";
  else if(S.tab === "plan" && S.sel && S.sel.kind === "pipe") t = "Потягніть відрізок траси (за кружечок або саму лінію) — він зсунеться паралельно, разом із парною трубою";
  else if(S.tab === "plan" && S.sel && S.sel.kind === "door") t = `Тягніть ${selObj() && selObj().kind === "window" ? "вікно" : "двері"} вздовж стіни. Синя цифра — ширина проєму, стрілка — відстань від кута`;
  else if(S.tab === "plan" && S.sel && S.sel.kind === "room") t = "Натисніть синю цифру — точна довжина стіни. Або потягніть стіну пальцем";
  $("hint").innerHTML = t ? `<span>${esc(t)}</span>` : "";
}
function count(){
  const t = totals(), L = t.len;
  let h = `<span class="c">ХВП: <b>${fmtM(L.cold || 0)}</b> м</span> · <span class="h">ГВП: <b>${fmtM(L.hot || 0)}</b> м</span>`;
  if(L.heat_s || L.heat_r) h += ` · <span style="color:${SYS.heat_s.color}">Опал.: <b>${fmtM((L.heat_s || 0) + (L.heat_r || 0))}</b> м</span>`;
  if(L.sewer) h += ` · <span class="s">Кан.: <b>${fmtM(L.sewer)}</b> м</span>`;
  const q = computeBom().q, el = Object.entries(q).filter(([k]) => /^elbow_/.test(k)).reduce((n, [, v]) => n + v, 0);
  h += ` · Кутників: <b>${el}</b> шт.`;
  const sl = Object.entries(q).filter(([k]) => /^sleeve_/.test(k)).reduce((n, [, v]) => n + v, 0);
  if(sl) h += ` · <span style="color:#B25000">Гільз: <b>${sl}</b></span>`;   /* разом із підйомами на стіну — як у специфікації */
  $("count").innerHTML = h;
}
let toastT = 0;
function toast(t, ms){ const el = $("toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), ms || 2400); }

/* ---------- Дії ---------- */
function setTab(t){ if(S.tab === t) return; S.draft = null; S.calib = null; S.sel = null; S.tool = "select"; S.tab = t; ui(); }
function setTool(t){ S.tool = t; S.draft = null; S.sel = null; ui(); }
function setMode(m){ S.mode = m; if(!diamsFor(m).includes(S.diam)) S.diam = diamsFor(m)[0]; ui(); }
function setDiam(d){ S.diam = d; ui(); }
function toggle45(){ S.angle45 = !S.angle45; ui(); }
function isoRotate(){ S.isoRot = (S.isoRot + 1) % 4; ui(); }
function viewCenter(){ const r = svg.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); }
function placeFix(f, x, y, exact){
  const b = fixBox(f), F = proj.floor, cb = contentBox();
  const free = !F.showRoom && !hasRooms();
  const X0 = hasRooms() ? cb.x0 : 0, Y0 = hasRooms() ? cb.y0 : 0;
  const W = free ? Math.max(F.width, 20000) : hasRooms() ? cb.x1 : F.width, D = free ? Math.max(F.depth, 20000) : hasRooms() ? cb.y1 : F.depth;
  /* центр приладу — на сітку (щоб осі приладів збігались), або точно, якщо вже вирівняно */
  f.x = Math.max(X0 + b.w / 2, Math.min(W - b.w / 2, exact ? Math.round(x) : snap(x)));
  f.y = Math.max(Y0 + b.h / 2, Math.min(D - b.h / 2, exact ? Math.round(y) : snap(y)));
}
/* Розумна прив'язка під час перетягування: осі інших приладів, впритул до стін, інакше — центр на сітку */
function wallLines(){
  const xs = [], ys = [];
  if(hasRooms()) rooms().forEach(r => r.points.forEach((p, i) => { const q = r.points[(i + 1) % r.points.length]; if(Math.abs(p.x - q.x) < 1) xs.push(p.x); if(Math.abs(p.y - q.y) < 1) ys.push(p.y); }));
  else if(proj.floor.showRoom){ xs.push(0, proj.floor.width); ys.push(0, proj.floor.depth); }
  return { xs, ys };
}
function smartPlace(f, x, y){
  const tol = 14 / getView().k, b = fixBox(f), wl = wallLines(), others = proj.floor.fixtures.filter(o => o !== f);
  const pick = (v, cands) => { let best = null; for(const c of cands){ const d = Math.abs(c.v - v); if(d <= tol && (!best || d < best.d)) best = { ...c, d }; } return best; };
  const cx = [...others.map(o => ({ v:o.x, guide:true })), ...wl.xs.flatMap(w => [{ v:w + b.w / 2 }, { v:w - b.w / 2 }])];
  const cy = [...others.map(o => ({ v:o.y, guide:true })), ...wl.ys.flatMap(w => [{ v:w + b.h / 2 }, { v:w - b.h / 2 }])];
  const px = pick(x, cx), py = pick(y, cy);
  S.guides = [];
  if(px && px.guide) S.guides.push({ x:px.v }); if(py && py.guide) S.guides.push({ y:py.v });
  const nx = px ? px.v : snap(x), ny = py ? py.v : snap(y);
  placeFix(f, nx, ny, true);
}
/* Розміри від стін до центру вибраного приладу */
function fixWallDims(f, k){
  const edges = [];
  if(hasRooms()) rooms().forEach(r => r.points.forEach((p, i) => edges.push([p, r.points[(i + 1) % r.points.length]])));
  else if(proj.floor.showRoom){ const F = proj.floor, c = [{ x:0, y:0 }, { x:F.width, y:0 }, { x:F.width, y:F.depth }, { x:0, y:F.depth }]; c.forEach((p, i) => edges.push([p, c[(i + 1) % 4]])); }
  let L = null, T = null;
  for(const [p, q] of edges){
    if(Math.abs(p.x - q.x) < 1 && f.y >= Math.min(p.y, q.y) && f.y <= Math.max(p.y, q.y) && p.x < f.x && (!L || p.x > L)) L = p.x;
    if(Math.abs(p.y - q.y) < 1 && f.x >= Math.min(p.x, q.x) && f.x <= Math.max(p.x, q.x) && p.y < f.y && (!T || p.y > T)) T = p.y;
  }
  let o = "";
  if(L != null && f.x - L > 20) o += dim(L, f.y, f.x, f.y, `${Math.round(f.x - L)}`, k, { color:"#AF52DE" });
  if(T != null && f.y - T > 20) o += dim(f.x, T, f.x, f.y, `${Math.round(f.y - T)}`, k, { color:"#AF52DE" });
  return o;
}
function addFix(type){
  commit();
  const F = proj.floor, c = viewCenter(), d = FIX[type];
  const f = { id:uid("f"), type, catalogKey:d.key, x:0, y:0, rotation:0, hW:d.hW, hS:d.hS };
  const cb = contentBox();
  placeFix(f, Math.max(cb.x0, Math.min(cb.x1, c.x)), Math.max(cb.y0, Math.min(cb.y1, c.y)));
  F.fixtures.push(f);
  S.tool = "select"; S.draft = null; S.sel = { kind:"fix", id:f.id };
  save(); ui(); toast(`${d.label}: перетягніть на місце`);
}
function rotate(){ const f = selObj(); if(!f || S.sel.kind !== "fix") return; commit(); f.rotation = (f.rotation + 90) % 360; placeFix(f, f.x, f.y); save(); ui(); }
function setFixX(v){
  const f = selObj(); if(!f || S.sel.kind !== "fix") return;
  const W = curWall(), G = WGEO.get(W.id), it = G && wallFixtures(W).find(q => q.f === f); if(!it) return;
  const n = numIn(v); if(!Number.isFinite(n) || n < 0 || n > G.length){ toast(`Від 0 до ${G.length} мм`); return; }
  commit(); f.x = Math.round(f.x + G.u.x * (n - it.x)); f.y = Math.round(f.y + G.u.y * (n - it.x)); save(); ui();
}
function setFixSize(k, v){
  const f = selObj(); if(!f || S.sel.kind !== "fix") return;
  const n = numIn(v); if(!Number.isFinite(n) || n < 50 || n > 4000){ toast("Розмір — від 50 до 4000 мм"); ctx(); return; }
  commit(); f[k] = n; if(S.tab === "plan") placeFix(f, f.x, f.y); save(); ui();
}
function setBoil(kind){
  const f = selObj(); if(!f || f.type !== "boiler") return;
  commit(); f.kind = kind; delete f.w; delete f.d; f.hW = BOIL[kind].hW; if(S.tab === "plan") placeFix(f, f.x, f.y); save(); ui();
}
function setRad(kind){
  const f = selObj(); if(!f || f.type !== "radiator") return;
  commit(); f.kind = kind; delete f.w; delete f.d; f.hW = RAD[kind].hW; if(S.tab === "plan") placeFix(f, f.x, f.y); save(); ui();
}
function setFixH(k, v){ const f = selObj(); if(!f) return; const n = numIn(v); if(!Number.isFinite(n) || n < 0 || n > 3000){ ctx(); return; } commit(); f[k] = n; save(); ui(); }
function del(){
  const o = selObj(); if(!o) return;
  commit();
  if(S.sel.kind === "fix") proj.floor.fixtures = proj.floor.fixtures.filter(x => x !== o);
  if(S.sel.kind === "pipe"){ const g = groupOf(o); proj.floor.pipes = proj.floor.pipes.filter(x => !g.includes(x)); }
  if(S.sel.kind === "wi") curWall().items = curWall().items.filter(x => x !== o);
  if(S.sel.kind === "room"){ proj.floor.rooms = rooms().filter(x => x !== o); proj.floor.doors = doors().filter(d => d.room !== o.id); }
  if(S.sel.kind === "door") proj.floor.doors = doors().filter(x => x !== o);
  S.sel = null; S.view = {}; save(); ui();
}
function pipeDiam(d){ const p = selObj(); if(!p) return; commit(); groupOf(p).forEach(x => { x.diameter = d; }); save(); ui(); }
function setWall(i){ const n = wallList().length; S.wall = ((i % n) + n) % n; S.sel = null; ui(); }
function addWall(){ commit(); const n = proj.walls.filter(w => !w.auto).length + 1, w = newWall(n, n % 2 ? proj.floor.width : proj.floor.depth); w.name = `Стіна ${n}`; w.keep = true; proj.walls.push(w); S.wall = Math.max(0, wallList().indexOf(w)); S.sel = null; save(); ui(); }
function addWi(type){
  commit();
  const W = curWall(), d = WITEM[type];
  const it = { id:uid("i"), type, catalogKey:"", x:Math.min(W.length - 100, snap(300 + (W.items.length % 5) * 400)), h:d.defH };
  if(d.system){ it.system = d.system; it.diameter = d.diameter; }
  it.catalogKey = d.key(it);
  W.items.push(it); S.sel = { kind:"wi", id:it.id }; save(); ui();
}
function setXY(axis, val){
  const it = selObj(); if(!it || S.sel.kind !== "wi") return;
  const n = numIn(val); if(!Number.isFinite(n)){ ctx(); return; }
  commit();
  const W = curWall();
  if(axis === "x") it.x = Math.max(0, Math.min(W.length, n)); else it.h = Math.max(0, Math.min(W.height, n));
  save(); ui();
}
function askNumber(title, value, onOk){
  $("sheet").innerHTML = `<h3>${esc(title)}</h3><div class="row"><label>Міліметри<input id="mNum" inputmode="numeric" pattern="[0-9]*" value="${value}"></label></div>
    <div class="acts"><button type="button" onclick="P.closeModal()">Скасувати</button><button type="button" class="p" id="mOk">Готово</button></div>`;
  $("modal").classList.add("open");
  const inp = $("mNum"); inp.focus(); inp.select();
  const ok = () => { const v = inp.value; closeModal(); onOk(v); };
  $("mOk").onclick = ok; inp.onkeydown = e => { if(e.key === "Enter") ok(); };
}
function closeModal(){ $("modal").classList.remove("open"); }

/* Підкладка: розміри кімнати або фото плану дизайнера */
function openSize(){
  if(S.tab === "wall"){
    const W = curWall();
    $("sheet").innerHTML = `<h3>Стіна</h3><div class="row"><label>Назва<input id="sN" value="${esc(W.name)}" style="font-weight:700"></label></div>
      <div class="row"><label>Довжина, мм<input id="sA" inputmode="numeric" pattern="[0-9]*" value="${W.length}" ${W.auto ? "readonly" : ""}></label><label>Висота, мм<input id="sB" inputmode="numeric" pattern="[0-9]*" value="${W.height}"></label></div>
      ${W.auto ? `<div class="sub" style="font-weight:500">Довжина береться з плану кімнати. Висота стелі — тут.</div>` : ""}
      <div class="acts">${!W.auto && wallList().length > 1 ? `<button type="button" class="danger" onclick="P.delWall()">Видалити стіну</button>` : `<button type="button" onclick="P.closeModal()">Скасувати</button>`}<button type="button" class="p" onclick="P.applySize()">Готово</button></div>`;
  }else{
    const F = proj.floor, bg = F.bg && S.bgImg;
    $("sheet").innerHTML = `<h3>Підкладка креслення</h3>
      ${EMBED ? "" : `<div class="row"><label>Назва об'єкта<input id="sT" value="${esc(proj.title)}" placeholder="Санвузол, кв. 12" style="font-weight:700"></label></div>`}
      <div class="row"><label>Ширина, мм<input id="sA" inputmode="numeric" pattern="[0-9]*" value="${F.width}"></label><label>Глибина, мм<input id="sB" inputmode="numeric" pattern="[0-9]*" value="${F.depth}"></label></div>
      <label class="tgl"><input type="checkbox" id="sR" ${F.showRoom ? "checked" : ""}> Малювати стіни кімнати (і в 3D)</label>
      <div class="sub">Фото плану дизайнера${bg ? " — завантажено" : ""}</div>
      <div class="acts" style="margin-top:.25rem">
        <button type="button" onclick="P.pickBg()">${bg ? "Інше фото" : "Завантажити фото"}</button>
        ${bg ? `<button type="button" onclick="P.calibStart()">Калібрувати за стіною</button>` : ""}
      </div>
      ${bg ? `<div class="acts"><button type="button" onclick="P.bgOpacity()">Прозорість ${Math.round(F.bg.opacity * 100)}%</button><button type="button" class="danger" onclick="P.bgRemove()">Прибрати фото</button></div>` : ""}
      <div class="sub" style="font-weight:500">Фото зберігається лише на цьому телефоні й не потрапляє на аркуш і в Паспорт.</div>
      <div class="acts"><button type="button" onclick="P.closeModal()">Скасувати</button><button type="button" class="p" onclick="P.applySize()">Готово</button></div>`;
  }
  $("modal").classList.add("open");
}
function applySize(){
  const a = numIn($("sA").value), b = numIn($("sB").value);
  if(!(a >= 300 && a <= 30000 && b >= 300 && b <= 30000)){ toast("Вкажіть від 300 до 30000 мм"); return; }
  commit();
  if(S.tab === "wall"){ const W = curWall(); if(!W.auto) W.length = a; W.height = b; const nm = $("sN").value.trim(); if(nm) W.name = nm.slice(0, 30); delete S.view["wall:" + W.id]; }
  else{ proj.floor.width = a; proj.floor.depth = b; proj.floor.showRoom = $("sR").checked; if($("sT")) proj.title = $("sT").value.trim().slice(0, 80); S.view = {}; }
  closeModal(); save(); ui();
}
function pickBg(){
  const i = document.createElement("input"); i.type = "file"; i.accept = "image/*";
  i.onchange = () => {
    const f = i.files && i.files[0]; if(!f) return;
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => {
      const m = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * m); c.height = Math.round(img.height * m);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let src = c.toDataURL("image/jpeg", 0.75);
      const rec = { src, w:c.width, h:c.height };
      try{ localStorage.setItem(bgKey(), JSON.stringify(rec)); }
      catch(e){ src = c.toDataURL("image/jpeg", 0.5); rec.src = src; try{ localStorage.setItem(bgKey(), JSON.stringify(rec)); }catch(e2){ toast("Фото завелике для пам'яті телефона"); } }
      S.bgImg = rec;
      commit();
      proj.floor.bg = { w:c.width, h:c.height, scale:proj.floor.width / c.width, opacity:0.5 };
      proj.floor.showRoom = false;   /* стіни вже є на фото; увімкнути контур можна в «Підкладці» */
      S.view = {}; save(); closeModal(); ui();
      calibStart();
    };
    img.onerror = () => toast("Не вдалося відкрити фото");
    img.src = url;
  };
  i.click();
}
function calibStart(){ closeModal(); S.tool = "select"; S.draft = null; S.sel = null; S.calib = { pts:[] }; ui(); }
function calibCancel(){ S.calib = null; ui(); }
function calibTap(w){
  S.calib.pts.push({ x:w.x, y:w.y });
  if(S.calib.pts.length < 2){ ui(); return; }
  draw();
  const [a, b] = S.calib.pts, dist = Math.hypot(b.x - a.x, b.y - a.y);
  askNumber("Справжня довжина цієї стіни, мм", "", v => {
    const mm = numIn(v);
    if(!(mm > 100) || !(dist > 1)){ toast("Не вдалося — спробуйте ще раз"); S.calib = null; ui(); return; }
    commit();
    const F = proj.floor, f = mm / dist;
    F.bg.scale *= f;
    F.fixtures.forEach(x => { x.x *= f; x.y *= f; });
    F.pipes.forEach(p => { p.points.forEach(q => { q.x = Math.round(q.x * f); q.y = Math.round(q.y * f); }); });
    F.width = snap(F.bg.w * F.bg.scale); F.depth = snap(F.bg.h * F.bg.scale);
    S.calib = null; S.view = {}; save(); ui();
    toast(`Масштаб задано: ${mm} мм. Тепер усі розміри — в мм`, 3000);
  });
}
function bgOpacity(){ const b = proj.floor.bg; if(!b) return; const o = [0.3, 0.5, 0.8]; b.opacity = o[(o.indexOf(b.opacity) + 1) % o.length]; save(); openSize(); draw(); }
function bgRemove(){ commit(); proj.floor.bg = null; S.bgImg = null; try{ localStorage.removeItem(bgKey()); }catch(e){} S.view = {}; save(); closeModal(); ui(); }
function delWall(){
  const W = curWall();
  if(W.auto){ toast("Ця стіна — з плану кімнати; змінюється на «2D План»"); return; }
  if(wallList().length < 2 || !confirm(`Видалити «${W.name}» разом з елементами?`)) return;
  commit(); proj.walls = proj.walls.filter(x => x !== W); S.wall = Math.max(0, S.wall - 1); S.sel = null; closeModal(); save(); ui();
}
function clearTab(){
  const wall = S.tab === "wall";
  const empty = wall ? !curWall().items.length : !proj.floor.fixtures.length && !proj.floor.pipes.length;
  if(empty){ toast("Тут ще порожньо"); return; }
  if(!confirm(wall ? `Очистити «${curWall().name}»?` : "Очистити план? Прилади й траси буде видалено (можна повернути кнопкою «Скасувати»).")) return;
  commit();
  if(wall) curWall().items = []; else { proj.floor.fixtures = []; proj.floor.pipes = []; }
  S.sel = null; S.draft = null; save(); ui();
}

/* ---------- Траса: точки з вирівнюванням, подвійна траса ---------- */
function snapTargets(){
  const t = [];
  if(S.tool === "room"){
    /* кути інших кімнат не «притягують» — стіни між кімнатами мають товщину; вистачає сітки 50 мм */
    if(S.draft && S.draft.points.length >= 3) t.push(S.draft.points[0]);
    return t;
  }
  const sys = MODES[S.mode].sys;
  for(const f of proj.floor.fixtures) t.push({ x:f.x, y:f.y });
  for(const p of proj.floor.pipes){
    if(!sys.includes(p.system)) continue;
    (sys.length === 2 && p.axis ? p.axis : p.points).forEach(q => t.push(q));
  }
  return t;
}
function nearTarget(pt, tol, not){
  let best = null, bd = tol;
  for(const q of snapTargets()){ if(not && Math.abs(q.x - not.x) < 1 && Math.abs(q.y - not.y) < 1) continue; const d = Math.hypot(q.x - pt.x, q.y - pt.y); if(d <= bd){ bd = d; best = q; } }
  return best;
}
function constrain(w){
  const tol = 22 / getView().k, pts = S.draft ? S.draft.points : [];
  if(!pts.length){ const t = nearTarget(w, tol); return t ? { x:t.x, y:t.y } : { x:snap(w.x), y:snap(w.y) }; }
  const a = pts[pts.length - 1], dx = w.x - a.x, dy = w.y - a.y;
  const ang = Math.atan2(dy, dx) * 180 / Math.PI, m = ((ang % 90) + 90) % 90;
  let p;
  if(S.angle45 && m > 22.5 && m < 67.5){ const d = snap((Math.abs(dx) + Math.abs(dy)) / 2); p = { x:a.x + Math.sign(dx) * d, y:a.y + Math.sign(dy) * d }; }
  else if(Math.abs(dx) >= Math.abs(dy)) p = { x:snap(dx) + a.x, y:a.y };
  else p = { x:a.x, y:snap(dy) + a.y };
  /* вільна координата прямого відрізка — на вісь приладу, якщо поруч (траса рівно по центру змішувача) */
  if(S.tool === "pipe" && (Math.abs(p.y - a.y) < 1 || Math.abs(p.x - a.x) < 1)){
    const hor = Math.abs(p.y - a.y) < 1, t2 = 12 / getView().k;
    for(const fx of proj.floor.fixtures){ const c = hor ? fx.x : fx.y, v = hor ? p.x : p.y; if(Math.abs(c - v) <= t2){ if(hor) p.x = c; else p.y = c; break; } }
  }
  const t = nearTarget(p, Math.min(tol, Math.hypot(p.x - a.x, p.y - a.y) * 0.6), a);   /* не «відскакує» назад у попередню точку */
  if(t && (Math.abs(t.x - a.x) < 1 || Math.abs(t.y - a.y) < 1 || (S.angle45 && Math.abs(Math.abs(t.x - a.x) - Math.abs(t.y - a.y)) < 1))) p = { x:t.x, y:t.y };
  return p;
}
const isTarget = p => snapTargets().some(q => Math.abs(q.x - p.x) < 1 && Math.abs(q.y - p.y) < 1);
function pipeTap(w){
  const p = constrain(w);
  if(!S.draft){ S.draft = { kind:S.tool, points:[p], cursor:null }; ui(); return; }
  const pts = S.draft.points, a = pts[pts.length - 1];
  if(S.draft.kind === "room"){
    if(pts.length >= 3 && Math.abs(p.x - pts[0].x) < 1 && Math.abs(p.y - pts[0].y) < 1){ finish(); return; }   /* дотик у першу точку */
    if(Math.hypot(p.x - a.x, p.y - a.y) < 1) return;
    if(pts.length >= 2){ const b = pts[pts.length - 2]; const cross = (a.x - b.x) * (p.y - a.y) - (a.y - b.y) * (p.x - a.x), dot = (a.x - b.x) * (p.x - a.x) + (a.y - b.y) * (p.y - a.y); if(Math.abs(cross) < 1 && dot > 0) pts.pop(); }
    pts.push(p); S.draft.cursor = null; ui(); return;
  }
  if(Math.hypot(p.x - a.x, p.y - a.y) < 1){ finish(); return; }
  if(pts.length >= 2){
    const b = pts[pts.length - 2];
    const cross = (a.x - b.x) * (p.y - a.y) - (a.y - b.y) * (p.x - a.x), dot = (a.x - b.x) * (p.x - a.x) + (a.y - b.y) * (p.y - a.y);
    if(Math.abs(cross) < 1 && dot > 0) pts.pop();
  }
  pts.push(p); S.draft.cursor = null;
  if(pts.length >= 2 && isTarget(p)){ finish(); return; }
  ui();
}
/* Кінець нової лінії, що впирається в трасу тієї ж системи, — точно на неї (під трійник) */
function joinEnds(pipe){
  const others = proj.floor.pipes.filter(o => o.system === pipe.system && o.group !== pipe.group);
  [[0, 1], [pipe.points.length - 1, pipe.points.length - 2]].forEach(([e, n]) => {
    const E = pipe.points[e], N = pipe.points[n];
    if(fixtureAt(E)) return;
    const dx = E.x - N.x, dy = E.y - N.y;
    for(const o of others) for(let i = 1; i < o.points.length; i++){
      const A = o.points[i - 1], B = o.points[i];
      if(distToSeg(E, A, B).d > PAIR) continue;
      const ex = B.x - A.x, ey = B.y - A.y, den = dx * ey - dy * ex;
      if(Math.abs(den) < 1e-6) continue;
      const t = ((A.x - N.x) * ey - (A.y - N.y) * ex) / den, u = ((A.x - N.x) * dy - (A.y - N.y) * dx) / den;
      if(u < 0 || u > 1) continue;
      const P = { x:Math.round(N.x + dx * t), y:Math.round(N.y + dy * t) };
      if(Math.hypot(P.x - E.x, P.y - E.y) > PAIR * 1.2) continue;
      pipe.points[e] = P; return;
    }
  });
}
const ROOM_NAMES = ["Санвузол", "Ванна", "Туалет", "Кухня", "Коридор", "Котельня", "Пральня", "Кімната"];
function finishRoom(){
  let pts = S.draft.points.map(q => ({ x:Math.round(q.x), y:Math.round(q.y) }));
  if(pts.length < 3){ toast("Потрібно щонайменше 3 кути"); return; }
  /* остання стіна теж має бути 90°/45°: якщо ні — додаємо кут */
  const a = pts[pts.length - 1], f0 = pts[0], dx = f0.x - a.x, dy = f0.y - a.y;
  if(Math.abs(dx) > 1 && Math.abs(dy) > 1 && Math.abs(Math.abs(dx) - Math.abs(dy)) > 1) pts.push({ x:f0.x, y:a.y });
  if(Math.abs(polyArea(pts)) < 0.1e6){ toast("Кімната замала — перевірте точки"); return; }
  commit();
  const used = new Set(rooms().map(r => r.name));
  const name = ROOM_NAMES.find(n => !used.has(n)) || `Кімната ${rooms().length + 1}`;
  const r = { id:uid("r"), name, points:pts };
  if(!proj.floor.rooms) proj.floor.rooms = [];
  proj.floor.rooms.push(r);
  S.draft = null; S.tool = "select"; S.sel = { kind:"room", id:r.id }; S.view = {};
  save(); ui();
  renameRoom(true);
}
function renameRoom(fresh){
  const r = selObj(); if(!r || S.sel.kind !== "room") return;
  $("sheet").innerHTML = `<h3>${fresh ? "Кімнату замкнуто — як назвати?" : "Назва кімнати"}</h3>
    <div class="brands">${ROOM_NAMES.map(n => `<button type="button" class="chip" onclick="document.getElementById('rName').value='${n}'">${n}</button>`).join("")}</div>
    <div class="row"><label>Назва<input id="rName" value="${esc(r.name)}" style="font-weight:700"></label></div>
    <div class="acts"><button type="button" onclick="P.closeModal()">Залишити</button><button type="button" class="p" id="rOk">Готово</button></div>`;
  $("modal").classList.add("open");
  $("rOk").onclick = () => { const v = $("rName").value.trim().slice(0, 40); if(v && v !== r.name){ commit(); r.name = v; save(); } closeModal(); ui(); };
}
function selRoom(id){ S.sel = { kind:"room", id }; ui(); }
function isoRoomSet(id){ S.isoRoom = id || ""; ui(); }
function finish(){
  if(!S.draft) return;
  if(S.draft.kind === "room"){ finishRoom(); return; }
  const pts = S.draft.points.map(q => ({ x:Math.round(q.x), y:Math.round(q.y) }));
  if(pts.length >= 2){
    commit();
    const sys = MODES[S.mode].sys, group = sys.length === 2 ? uid("g") : null;
    const made = sys.map((sy, i) => {
      const pipe = { id:uid("p"), system:sy, diameter:S.diam, catalogKey:"", points:group ? offsetLine(pts, (i ? 1 : -1) * PAIR / 2) : pts.map(q => ({ ...q })) };
      if(group){ pipe.group = group; pipe.side = i ? 1 : -1; pipe.axis = pts; }
      return pipe;
    });
    made.forEach(p => { joinEnds(p); Object.assign(p, pipeGeometry(p)); proj.floor.pipes.push(p); });
    save();
    toast(`${MODES[S.mode].label} Ø${S.diam}: ${fmtM(made[0].length)} м${made.length > 1 ? " × 2" : ""}`);
  }
  S.draft = null; ui();
}
function cancelDraft(){ S.draft = null; ui(); }

/* ---------- Дотики ---------- */
const ptrs = new Map();
let g = null;
svg.addEventListener("pointerdown", e => {
  e.preventDefault();
  try{ svg.setPointerCapture(e.pointerId); }catch(_){}
  ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if(ptrs.size === 2){
    const [a, b] = [...ptrs.values()];
    if(S.draft) S.draft.cursor = null;
    g = { mode:"pinch", d0:Math.hypot(a.x - b.x, a.y - b.y), m0:{ x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 }, v0:{ ...getView() } };
    return;
  }
  if(ptrs.size > 2) return;
  const hitEl = e.target.closest ? e.target.closest("[data-kind],[data-dim]") : null;
  const hit = hitEl ? { kind:hitEl.dataset.kind, id:hitEl.dataset.id, dim:hitEl.dataset.dim } : null;
  g = { mode:"tap", x0:e.clientX, y0:e.clientY, moved:false, hit, w0:toWorld(e.clientX, e.clientY), v0:{ ...getView() } };
  if(S.tab === "plan" && S.calib){ g.mode = "calib"; return; }
  if(S.tab === "plan" && (S.tool === "pipe" || S.tool === "room")){ g.mode = "pipe"; if(S.draft){ S.draft.cursor = constrain(g.w0); draw(); } return; }
  if(S.tab === "iso" || (hit && hit.dim)) return;
  if(S.tab === "plan" && hit && hit.kind === "pipe" && S.sel && S.sel.kind === "pipe"){
    const so = selObj(), p = proj.floor.pipes.find(x => x.id === hit.id);
    if(so && p && groupOf(so).includes(p)){
      const lead = groupOf(p)[0], B = pipeBase(lead), sg = nearestSeg(B, g.w0);
      const a = B[sg.i - 1], b = B[sg.i], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      g.mode = "seg"; g.pid = lead.id; g.seg = sg.i; g.n = { x:-(b.y - a.y) / l, y:(b.x - a.x) / l }; g.snap = JSON.stringify(proj.floor.pipes); g.last = 0;
      return;
    }
  }
  if(S.tab === "plan" && hit && hit.kind === "room" && S.sel && S.sel.kind === "room" && S.sel.id === hit.id){
    const r = selObj(), sg = nearestSeg([...r.points, r.points[0]], g.w0);
    if(sg.d * getView().k < 34){
      const i = sg.i - 1, p = r.points[i], q = r.points[(i + 1) % r.points.length], l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      g.mode = "wall"; g.room = r.id; g.wi = i; g.n = { x:-(q.y - p.y) / l, y:(q.x - p.x) / l }; g.snapPts = JSON.stringify(r.points); g.last = 0;
      return;
    }
  }
  if(S.tab === "plan" && hit && hit.kind === "door"){
    const d = doors().find(x => x.id === hit.id);
    if(d){ g.mode = "door"; g.obj = d; if(!S.sel || S.sel.id !== d.id){ S.sel = { kind:"door", id:d.id }; ctx(); hint(); draw(); } return; }
  }
  if(hit && ((hit.kind === "fix" && S.tab === "plan") || hit.kind === "wi")){
    const o = hit.kind === "fix" ? proj.floor.fixtures.find(x => x.id === hit.id) : curWall().items.find(x => x.id === hit.id);
    if(o){
      g.mode = "drag"; g.obj = o; g.start = hit.kind === "fix" ? { x:o.x, y:o.y } : { x:o.x, h:o.h };
      if(!S.sel || S.sel.id !== o.id){ S.sel = { kind:hit.kind, id:o.id }; ctx(); hint(); draw(); }
    }
  }
}, { passive:false });
svg.addEventListener("pointermove", e => {
  if(!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if(!g) return;
  if(g.mode === "pinch" && ptrs.size >= 2){
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 }, r = svg.getBoundingClientRect();
    const k = Math.max(0.02, Math.min(3, g.v0.k * d / g.d0)), f = k / g.v0.k, px = g.m0.x - r.left, py = g.m0.y - r.top;
    setView({ k, tx:px - (px - g.v0.tx) * f + (m.x - g.m0.x), ty:py - (py - g.v0.ty) * f + (m.y - g.m0.y) });
    draw(); return;
  }
  const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
  if(!g.moved && Math.hypot(dx, dy) > 7) g.moved = true;
  if(g.mode === "pipe"){ if(S.draft){ S.draft.cursor = constrain(toWorld(e.clientX, e.clientY)); draw(); } return; }
  if(!g.moved || g.mode === "calib") return;
  if(g.mode === "door"){
    if(!g.committed){ commit(); g.committed = true; }
    const w = toWorld(e.clientX, e.clientY), en = nearestEdge(w), d = g.obj;
    if(en){ d.room = en.room; d.edge = en.edge; d.width = Math.min(d.width, Math.round(en.L)); d.off = Math.max(0, Math.min(Math.round(en.L - d.width), snap(en.t * en.L - d.width / 2))); toast(`Від кута ${d.off} мм`, 1200); }
    draw(); return;
  }
  if(g.mode === "seg" || g.mode === "wall"){
    const w = toWorld(e.clientX, e.clientY);
    let dist = snap((w.x - g.w0.x) * g.n.x + (w.y - g.w0.y) * g.n.y);
    if(g.mode === "seg"){
      /* вісь пари — точно по центру приладу, якщо поруч */
      const lead0 = JSON.parse(g.snap).find(x => x.id === g.pid), B0 = lead0 && pipeBase(lead0), A0 = B0 && B0[g.seg - 1];
      if(A0){ const raw = (w.x - g.w0.x) * g.n.x + (w.y - g.w0.y) * g.n.y, c0 = A0.x * g.n.x + A0.y * g.n.y, tol = 14 / getView().k;
        let bd = tol + 1; for(const fx of proj.floor.fixtures){ const c = fx.x * g.n.x + fx.y * g.n.y, d = Math.abs(c - (c0 + raw)); if(d < bd){ bd = d; dist = Math.round(c - c0); } } }
    }
    if(dist === g.last) return;
    if(!g.committed){ commit(); g.committed = true; }
    g.last = dist;
    if(g.mode === "seg"){
      proj.floor.pipes = JSON.parse(g.snap); shiftSeg(g.pid, g.seg, dist);
      const lead = proj.floor.pipes.find(x => x.id === g.pid);
      if(lead){ const B = pipeBase(lead), sg = nearestSeg(B, { x:g.w0.x + g.n.x * dist, y:g.w0.y + g.n.y * dist }), gap = wallGap(B[sg.i - 1], B[sg.i]); toast(`Зсув ${dist > 0 ? "+" : ""}${dist} мм${gap != null ? ` · до стіни ${gap} мм` : ""}`, 1500); }
    }else{
      const r = rooms().find(x => x.id === g.room);
      if(r){ r.points = JSON.parse(g.snapPts); shiftRoomWall(r, g.wi, dist); const p = r.points[g.wi], q = r.points[(g.wi + 1) % r.points.length]; toast(`Стіна ${dist > 0 ? "+" : ""}${dist} мм`, 1500); }
    }
    draw(); return;
  }
  if(g.mode === "drag"){
    if(!g.committed){ commit(); g.committed = true; }
    const w = toWorld(e.clientX, e.clientY), ddx = w.x - g.w0.x, ddy = w.y - g.w0.y;
    if(S.tab === "plan") smartPlace(g.obj, g.start.x + ddx, g.start.y + ddy);
    else{ const W = curWall(); g.obj.x = Math.max(0, Math.min(W.length, snap(g.start.x + ddx))); g.obj.h = Math.max(0, Math.min(W.height, snap(g.start.h - ddy))); }
    draw(); return;
  }
  if(S.tab === "wall" && (g.mode === "tap" || g.mode === "swipe") && (g.mode === "swipe" || Math.abs(dx) > Math.abs(dy) * 1.3)){ g.mode = "swipe"; svg.style.transform = `translateX(${dx * 0.35}px)`; return; }
  g.mode = "pan";
  setView({ k:g.v0.k, tx:g.v0.tx + dx, ty:g.v0.ty + dy }); draw();
}, { passive:false });
function endPtr(e){
  if(!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if(!g) return;
  if(g.mode === "pinch"){ if(!ptrs.size) g = null; return; }
  const gg = g; g = null;
  if(e.type === "pointercancel"){ if(S.draft) S.draft.cursor = null; draw(); return; }
  if(gg.mode === "swipe"){ svg.style.transform = ""; const dx = e.clientX - gg.x0; if(Math.abs(dx) > 50 && e.type !== "pointercancel") setWall(S.wall + (dx < 0 ? 1 : -1)); return; }
  if(gg.mode === "pipe"){ pipeTap(toWorld(e.clientX, e.clientY)); return; }
  if(gg.mode === "calib"){ if(!gg.moved) calibTap(toWorld(e.clientX, e.clientY)); return; }
  if(gg.mode === "drag" || gg.mode === "door"){ S.guides = []; if(gg.committed) save(); ui(); return; }
  if(gg.mode === "seg" || gg.mode === "wall"){
    if(gg.committed){ if(gg.mode === "wall"){ const r = rooms().find(x => x.id === gg.room); if(r) r.points = cleanPts(r.points).length >= 3 ? r.points : JSON.parse(gg.snapPts); } save(); ui(); return; }
    if(!gg.moved){ S.sel = gg.hit && gg.hit.kind ? { kind:gg.hit.kind, id:gg.hit.id } : null; ui(); }
    return;
  }
  if(gg.mode === "tap" && !gg.moved && S.tab !== "iso"){
    const h = gg.hit;
    if(h && h.dim && h.dim.startsWith("pg:")){
      const [, pid, i] = h.dim.split(":"), p = proj.floor.pipes.find(x => x.id === pid); if(!p) return;
      let best = null; for(const q of groupOf(p)){ const w = wallFoot(q.points[+i - 1], q.points[+i]); if(w && (!best || w.gap < best.gap)) best = w; }
      askNumber("Відстань від стіни до труби (до осі ближчої труби)", best ? best.gap : 0, v => setPipeGap(pid, +i, v));
      return;
    }
    if(h && h.dim && (h.dim.startsWith("fh:") || h.dim.startsWith("fx:"))){
      const [t, id, key] = h.dim.split(":"), f = proj.floor.fixtures.find(x => x.id === id); if(!f) return;
      S.sel = { kind:"fix", id }; ui();
      if(t === "fh") askNumber(key === "hW" ? "Висота виводу води (H) від чистої підлоги" : "Висота виводу каналізації (Hк)", f[key], v => setFixH(key, v));
      else { const W = curWall(), it = wallFixtures(W).find(q => q.f === f); askNumber("Від лівого кута стіни до осі приладу", it ? it.x : 0, v => setFixX(v)); }
      return;
    }
    if(h && (h.dim === "dw" || h.dim === "do")){
      const d = selObj(); if(!d || S.sel.kind !== "door") return;
      const G = doorGeo(d);
      if(h.dim === "dw") askNumber("Ширина проєму", Math.round(d.width), v => setDoor("width", v));
      else askNumber("Від кута до проєму", Math.round(G ? G.off : d.off), v => setDoor("off", v));
      return;
    }
    if(h && h.dim && h.dim.startsWith("rw")){
      const r = selObj(); if(!r || S.sel.kind !== "room") return;
      const i = +h.dim.slice(2), p = r.points[i], q = r.points[(i + 1) % r.points.length];
      askNumber("Довжина стіни", Math.round(Math.hypot(q.x - p.x, q.y - p.y)), v => setRoomWall(i, v));
      return;
    }
    if(h && h.dim){
      const it = selObj(); if(!it) return;
      askNumber(h.dim === "h" ? "Висота від чистової підлоги (H)" : "Відстань від лівого кута стіни (X)", Math.round(h.dim === "h" ? it.h : it.x), v => setXY(h.dim, v));
      return;
    }
    S.sel = h && h.kind ? { kind:h.kind, id:h.id } : null;
    ui();
  }
}
svg.addEventListener("pointerup", endPtr);
svg.addEventListener("pointercancel", endPtr);
svg.addEventListener("wheel", e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX, e.clientY); }, { passive:false });
["gesturestart", "gesturechange"].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive:false }));
document.addEventListener("touchmove", e => { if(!e.target.closest(".pal,.count,.ctx,.sheet")) e.preventDefault(); }, { passive:false });
window.addEventListener("resize", () => { S.view = {}; draw(); });
document.addEventListener("keydown", e => {
  if(e.target.tagName === "INPUT") return;
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z"){ e.preventDefault(); e.shiftKey ? redo() : undo(); ui(); }
  if(e.key === "Enter" && S.draft) finish();
  if(e.key === "Escape"){ S.draft = null; S.calib = null; S.sel = null; ui(); }
  if((e.key === "Delete" || e.key === "Backspace") && S.sel) del();
});

/* ---------- Аркуш креслення: план + 3D + легенда + специфікація + штамп ---------- */
function fitInto(b, bx, by, bw, bh){ const k = Math.min(bw / b.w, bh / b.h); return { k, tx:bx + (bw - b.w * k) / 2 - b.x * k, ty:by + (bh - b.h * k) / 2 - b.y * k }; }
function sheetSvg(){
  const W = 2970, H = 2100, M = 50, FONT = "Arial,Helvetica,sans-serif";
  const brand = proj.bom.brand, sys = libSystems();
  const { rows } = bomRows(brand);
  const title = S.host.title || proj.title || "Об'єкт";
  let o = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
    <rect width="${W}" height="${H}" fill="#fff"/>
    <rect x="${M}" y="${M}" width="${W - 2 * M}" height="${H - 2 * M}" fill="none" stroke="#1C1C1E" stroke-width="4"/>
    <text x="${M + 30}" y="${M + 62}" font-size="40" font-weight="700" fill="#1C1C1E">Схема водопостачання, каналізації та опалення</text>
    <text x="${M + 30}" y="${M + 104}" font-size="26" fill="#5A616B">${esc(title)}${S.host.address ? " · " + esc(S.host.address) : ""}</text>`;
  /* План */
  const top = M + 140, drawH = 1080;
  o += `<rect x="${M + 20}" y="${top}" width="1500" height="${drawH}" fill="none" stroke="#C9D1DB" stroke-width="2"/>
    <text x="${M + 40}" y="${top + 38}" font-size="26" font-weight="700" fill="#1C1C1E">План (вигляд зверху), мм</text>`;
  const pv = fitInto(planBounds(), M + 40, top + 60, 1460, drawH - 80);
  o += `<g transform="translate(${pv.tx} ${pv.ty}) scale(${pv.k})">${drawPlan(pv.k * 0.6, true)}</g>`;
  /* 3D */
  const ix = M + 1540, iw = W - M - 20 - ix;
  o += `<rect x="${ix}" y="${top}" width="${iw}" height="${drawH}" fill="none" stroke="#C9D1DB" stroke-width="2"/>
    <text x="${ix + 20}" y="${top + 38}" font-size="26" font-weight="700" fill="#1C1C1E">Аксонометрична схема (ізометрія)</text>`;
  const keepRoom = S.isoRoom; S.isoRoom = "";   /* на аркуші — усі кімнати */
  const iv = fitInto(isoBounds(), ix + 20, top + 60, iw - 40, drawH - 80);
  o += `<g transform="translate(${iv.tx} ${iv.ty}) scale(${iv.k})">${drawIso(iv.k * 0.6, true)}</g>`;
  S.isoRoom = keepRoom;
  /* Легенда */
  const ly = top + drawH + 30;
  o += `<text x="${M + 30}" y="${ly + 30}" font-size="26" font-weight="700" fill="#1C1C1E">Умовні позначення</text>`;
  const leg = [["cold", "Холодне водопостачання (ХВП)"], ["hot", "Гаряче водопостачання (ГВП)"], ["heat_s", "Опалення — подача"], ["heat_r", "Опалення — обратка"], ["sewer", "Каналізація Ø50 / Ø110"]];
  leg.forEach(([sy, t], i) => {
    const y = ly + 70 + i * 44;
    o += `<path d="M${M + 30} ${y}h70" stroke="${SYS[sy].color}" stroke-width="${sy === "sewer" ? 12 : 7}" stroke-linecap="round"/><text x="${M + 115}" y="${y + 9}" font-size="22" fill="#1C1C1E">${t}</text>`;
  });
  const y2 = ly + 70 + leg.length * 44;
  o += `<rect x="${M + 30}" y="${y2 - 12}" width="70" height="24" rx="12" fill="#1E6FE8" fill-opacity=".25" stroke="#1E6FE8" stroke-width="2"/><text x="${M + 115}" y="${y2 + 8}" font-size="22" fill="#1C1C1E">Теплоізоляція синя (ХВП)</text>`;
  o += `<rect x="${M + 30}" y="${y2 + 32}" width="70" height="24" rx="12" fill="#E5322D" fill-opacity=".25" stroke="#E5322D" stroke-width="2"/><text x="${M + 115}" y="${y2 + 52}" font-size="22" fill="#1C1C1E">Теплоізоляція червона (ГВП, опалення)</text>`;
  o += `<circle cx="${M + 65}" cy="${y2 + 90}" r="11" fill="#fff" stroke="#1C1C1E" stroke-width="3"/><text x="${M + 115}" y="${y2 + 98}" font-size="22" fill="#1C1C1E">Вивід приладу; H — висота від чистої підлоги, мм</text>`;
  o += `<rect x="${M + 35}" y="${y2 + 122}" width="60" height="26" rx="13" fill="none" stroke="#FF9500" stroke-width="4"/><text x="${M + 115}" y="${y2 + 142}" font-size="22" fill="#1C1C1E">Гільза — прохід труби крізь стіну</text>`;
  /* Специфікація (без цін) */
  const tx = M + 760, tw = 1450, rh = 31;
  o += `<text x="${tx}" y="${ly + 30}" font-size="26" font-weight="700" fill="#1C1C1E">Специфікація матеріалів${brand !== "universal" ? ` · ${esc((sys[brand] || {}).title || brand)}` : ""}</text>`;
  const maxRows = Math.floor((H - M - 30 - (ly + 50)) / rh) - 1;
  const cols = rows.length > maxRows ? 2 : 1, cw = cols === 2 ? (tw - 20) / 2 : tw, per = Math.ceil(rows.length / cols);
  for(let c = 0; c < cols; c++){
    const x0 = tx + c * (cw + 20), part = rows.slice(c * per, (c + 1) * per);
    let y = ly + 50;
    const art = cw > 1000;
    o += `<rect x="${x0}" y="${y}" width="${cw}" height="${rh}" fill="#F1F3F6" stroke="#9AA3AE"/>
      <text x="${x0 + 10}" y="${y + 22}" font-size="19" font-weight="700">№</text><text x="${x0 + 52}" y="${y + 22}" font-size="19" font-weight="700">Найменування</text>
      ${art ? `<text x="${x0 + cw - 330}" y="${y + 22}" font-size="19" font-weight="700">Артикул</text>` : ""}
      <text x="${x0 + cw - 150}" y="${y + 22}" font-size="19" font-weight="700">Од.</text><text x="${x0 + cw - 12}" y="${y + 22}" font-size="19" font-weight="700" text-anchor="end">К-сть</text>`;
    part.forEach((r, i) => {
      y += rh;
      const n = c * per + i + 1, maxCh = Math.floor((art ? cw - 400 : cw - 220) / 10.5);
      const nm = r.name.length > maxCh ? r.name.slice(0, maxCh - 1) + "…" : r.name;
      o += `<rect x="${x0}" y="${y}" width="${cw}" height="${rh}" fill="none" stroke="#C9D1DB"/>
        <text x="${x0 + 10}" y="${y + 22}" font-size="18">${n}</text><text x="${x0 + 52}" y="${y + 22}" font-size="18">${esc(nm)}</text>
        ${art ? `<text x="${x0 + cw - 330}" y="${y + 22}" font-size="18" fill="#5A616B">${esc(r.article)}</text>` : ""}
        <text x="${x0 + cw - 150}" y="${y + 22}" font-size="18">${esc(r.unit)}</text><text x="${x0 + cw - 12}" y="${y + 22}" font-size="18" font-weight="700" text-anchor="end">${r.qty}</text>`;
    });
  }
  if(!rows.length) o += `<text x="${tx}" y="${ly + 80}" font-size="22" fill="#5A616B">Ще немає трас — специфікація з'явиться автоматично.</text>`;
  /* Штамп */
  const sx = W - M - 620, sy0 = H - M - 280, m = S.host.master || {};
  const cell = (x, y, w, h, t, v, big) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#1C1C1E" stroke-width="2"/><text x="${x + 10}" y="${y + 20}" font-size="15" fill="#5A616B">${t}</text><text x="${x + 10}" y="${y + h - 14}" font-size="${big ? 30 : 21}" font-weight="700" fill="#1C1C1E">${esc(v)}</text>`;
  o += `<rect x="${sx}" y="${sy0}" width="620" height="280" fill="#fff" stroke="#1C1C1E" stroke-width="4"/>`;
  o += cell(sx, sy0, 620, 90, "Розробник", "SA-MASTER.PRO", true);
  o += cell(sx, sy0 + 90, 620, 70, "Об'єкт", title.slice(0, 44));
  o += cell(sx, sy0 + 160, 380, 60, "Виконав", (m.name || m.company || "—").slice(0, 28));
  o += cell(sx + 380, sy0 + 160, 240, 60, "Дата", new Date().toLocaleDateString("uk-UA"));
  o += cell(sx, sy0 + 220, 380, 60, "Стадія / аркуш", "Робоча схема · 1");
  o += cell(sx + 380, sy0 + 220, 240, 60, "Масштаб", "б/м · мм");
  return { xml:o + "</svg>", W, H };
}
function wallSheetSvg(wall){
  const W = 1800, Hh = 1300, b = { x:-250, y:-wall.height - 250, w:wall.length + 600, h:wall.height + 550 };
  const v = fitInto(b, 40, 110, W - 80, Hh - 150);
  return { W, H:Hh, xml:`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" font-family="Arial,Helvetica,sans-serif">
    <rect width="${W}" height="${Hh}" fill="#fff"/><rect x="20" y="20" width="${W - 40}" height="${Hh - 40}" fill="none" stroke="#1C1C1E" stroke-width="3"/>
    <text x="50" y="72" font-size="34" font-weight="700" fill="#1C1C1E">Розгортка: ${esc(wall.name)} · ${wall.length} × ${wall.height} мм</text>
    <text x="${W - 50}" y="72" font-size="22" fill="#5A616B" text-anchor="end">SA-MASTER.PRO · ${esc(S.host.title || proj.title || "")}</text>
    <g transform="translate(${v.tx} ${v.ty}) scale(${v.k})">${drawWall(v.k * 0.75, true, wall)}</g></svg>` };
}
async function svgToPng({ xml, W, H }, scale = 1){
  const img = new Image(), url = URL.createObjectURL(new Blob([xml], { type:"image/svg+xml;charset=utf-8" }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const c = document.createElement("canvas"); c.width = W * scale; c.height = H * scale;
  const cx = c.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return new Promise(r => c.toBlob(r, "image/png"));
}
async function sheets(){
  const out = [{ name:"skhema-arkush.png", title:"Схема (аркуш)", blob:await svgToPng(sheetSvg()) }];
  for(const [i, w] of wallList().entries()) if(w.items.length || wallFixtures(w).length) out.push({ name:`rozgortka-${i + 1}.png`, title:`Розгортка: ${w.name}`, blob:await svgToPng(wallSheetSvg(w)) });
  return out;
}
async function shareFiles(list){
  const files = list.map(x => new File([x.blob], x.name, { type:"image/png" }));
  if(navigator.canShare && navigator.canShare({ files })){
    try{ await navigator.share({ files, title:"Схема" }); return; }catch(e){ if(e && e.name === "AbortError") return; }
  }
  list.forEach((x, i) => setTimeout(() => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(x.blob); a.download = x.name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }, i * 400));
  toast(list.length > 1 ? `Збережено аркушів: ${list.length}` : "Аркуш збережено");
}
const blobToDataUrl = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });

/* ---------- Вікно «Специфікація / Експорт» ---------- */
function openSpec(){
  const brand = proj.bom.brand, sys = libSystems();
  const { rows, notes } = bomRows(brand);
  const cur = (sys[brand] || {}).currency || "UAH";
  const priced = rows.filter(r => r.price > 0).length;
  let lastCat = "";
  const list = rows.map(r => {
    const head = r.cat !== lastCat ? `<div class="bcat">${esc(r.cat)}</div>` : ""; lastCat = r.cat;
    return `${head}<div class="brow"><span>${esc(r.name)}${r.article ? `<small>${esc(r.article)}</small>` : ""}</span><b>${r.qty} ${esc(r.unit)}</b></div>`;
  }).join("");
  $("sheet").innerHTML = `<h3>Специфікація та експорт</h3>
    <div class="brands">${Object.entries(sys).map(([k, v]) => `<button type="button" class="chip ${k === brand ? "on" : ""}" onclick="P.setBrand('${k}')">${esc(v.title || k)}</button>`).join("")}</div>
    <div class="blist">${list || `<div class="sub" style="font-weight:500">Намалюйте траси — тут з'являться труби, ізоляція, кутники, трійники й водорозетки.</div>`}</div>
    ${notes.map(n => `<div class="sub warn">${esc(n)}</div>`).join("")}
    <div class="sub" style="font-weight:500">Запас на трубу та ізоляцію +${Math.round((proj.bom.reserve || 0) * 100)}%. Підйом із підлоги до виводу рахується за висотою H, з кутником 90°.${rows.length ? ` Цін у прайсі: ${priced} з ${rows.length}${cur !== "UAH" ? ` (${cur})` : ""}.` : ""}</div>
    <div class="acts col">
      <button type="button" class="p" onclick="P.exportSheet()">Аркуш креслення (PNG)</button>
      ${EMBED ? `<button type="button" class="p" onclick="P.toEstimate()" ${rows.length ? "" : "disabled"}>Перенести в кошторис об'єкта</button>
      <button type="button" class="p" onclick="P.toPassport()">В Паспорт об'єкта (без цін)</button>` : ""}
      <button type="button" onclick="P.pickLib()">Завантажити свій прайс (JSON)</button>
      <button type="button" onclick="P.closeModal()">Закрити</button>
    </div>`;
  $("modal").classList.add("open");
}
function setBrand(b){ proj.bom.brand = b; save(); openSpec(); }
async function exportSheet(){ toast("Готую аркуш…"); try{ await shareFiles(await sheets()); }catch(e){ toast("Не вдалося зберегти аркуш"); } }
function pickLib(){
  const i = document.createElement("input"); i.type = "file"; i.accept = ".json,application/json";
  i.onchange = async () => {
    try{
      const j = JSON.parse(await i.files[0].text());
      if(!j || typeof j.systems !== "object") throw new Error("format");
      const mine = (() => { try{ return JSON.parse(localStorage.getItem(LIB_KEY) || "null"); }catch(e){ return null; } })() || { systems:{} };
      for(const [k, v] of Object.entries(j.systems)) mine.systems[k] = { ...(mine.systems[k] || {}), ...v, items:{ ...((mine.systems[k] || {}).items || {}), ...(v.items || {}) } };
      localStorage.setItem(LIB_KEY, JSON.stringify(mine));
      mergeLib(mine);
      toast("Прайс підвантажено ✓"); openSpec();
    }catch(e){ toast("Файл не підійшов — потрібен JSON у форматі planner-lib.json", 3500); }
  };
  i.click();
}
function mergeLib(extra){
  if(!extra || !extra.systems) return;
  const base = S.lib || { systems:{} };
  for(const [k, v] of Object.entries(extra.systems)) base.systems[k] = { ...(base.systems[k] || {}), ...v, items:{ ...((base.systems[k] || {}).items || {}), ...(v.items || {}) } };
  S.lib = base;
}

/* ---------- Зв'язок з et.app ---------- */
function post(m){ try{ window.parent.postMessage(m, location.origin); }catch(e){} }
let pending = null;
function toEstimate(){
  const brand = proj.bom.brand, sys = libSystems();
  const { rows } = bomRows(brand);
  if(!rows.length) return;
  post({ type:"planner:bom", brand, brandTitle:(sys[brand] || {}).title || brand, items:rows.map(r => ({ key:r.key, name:r.name, article:r.article, unit:r.unit, qty:r.qty, price:r.price, currency:r.currency })) });
  pending = "bom"; toast("Переношу в кошторис…");
}
async function toPassport(){
  if(!S.host.cloud){ toast("Увійдіть в акаунт et.app — Паспорт зберігається в хмарі", 3200); return; }
  toast("Готую креслення для Паспорта…");
  try{
    const list = await sheets();
    const images = [];
    for(const x of list) images.push({ title:x.title, dataUrl:await blobToDataUrl(x.blob) });
    post({ type:"planner:passport", images });
    pending = "passport";
  }catch(e){ toast("Не вдалося підготувати креслення"); }
}
window.addEventListener("message", e => {
  if(e.origin !== location.origin || !e.data || typeof e.data !== "object") return;
  const m = e.data;
  if(m.type === "planner:init"){
    S.host = { projectId:String(m.projectId || ""), title:String(m.title || ""), address:String(m.address || ""), master:m.master || {}, cloud:Boolean(m.cloud) };
    proj = normalize(m.plan ? clone(m.plan) : null);
    if(!proj.title) proj.title = S.host.title;
    trimEndJogs();
    loadBg(); S.ready = true; S.undo = []; S.redo = []; S.view = {}; ui();
  }
  if(m.type === "planner:result"){ pending = null; toast(m.text || (m.ok ? "Готово ✓" : "Не вдалося"), 3600); if(m.ok) closeModal(); }
});
function close(){ clearTimeout(saveT); computeAll(); post({ type:"planner:save", plan:clone(proj) }); post({ type:"planner:close" }); }

/* ---------- Старт ---------- */
window.P = { setTab, setTool, setMode, setDiam, toggle45, isoRotate, addFix, rotate, setFixH, del, pipeDiam, setWall, addWall, addWi, setXY,
  openSize, applySize, pickBg, calibStart, calibCancel, bgOpacity, bgRemove, delWall, clearTab, closeModal, finish, cancelDraft,
  openSpec, setBrand, renameRoom:() => renameRoom(false), selRoom, addDoor, setDoor, addWindow:() => addDoor("window"), setFixSize, setRad, setBoil, setFixX, setUfh, isoRoom:isoRoomSet, exportSheet, pickLib, toEstimate, toPassport, close,
  undo:() => { undo(); ui(); }, redo:() => { redo(); ui(); },
  zoomBy:f => { const r = svg.getBoundingClientRect(); zoomAt(f, r.left + r.width / 2, r.top + r.height / 2); },
  fit:() => { fitView(); draw(); },
  get project(){ computeAll(); return clone(proj); }, bom:() => bomRows(proj.bom.brand), sheetSvg, totals };

fetch("planner-lib.json?v=1", { cache:"no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
  S.lib = j && j.systems ? j : null;
  try{ mergeLib(JSON.parse(localStorage.getItem(LIB_KEY) || "null")); }catch(e){}
});
if(!EMBED){ trimEndJogs(); loadBg(); }
computeAll(); ui();
if(EMBED) post({ type:"planner:ready" });
})();
