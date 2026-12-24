/* «Надиктувати» в каталозі: диктування мікрофоном клавіатури → ШІ ділить текст на рядки (sa-master-api /dictate) →
   тут, звичайними правилами: перевірка розмірів і пошук у каталозі майстра. Що неясно — перепитуємо, не вгадуємо.
   Файл підвантажується з index.html лише після натискання мікрофона; користується його глобальними функціями. */
"use strict";
(function(root){

/* ---------- Розбір назв і розмірів ---------- */
const DIAMS = [14, 16, 18, 20, 25, 26, 32, 40, 50, 63, 75, 90, 110];
const KINDS = [
  ["wall", /водорозет|(?:колін|колен|кутник|угольн|угол)\S*\s+(?:\S+\s+)?(?:монтаж|настін|настен)|(?:монтаж|настін|настен)\S*\s+(?:колін|колен|кутник|угольн|угол)/],
  ["elbow", /колін|колен|кутник|угольн|відвід|отвод/],
  ["tee", /трійник|тройник|тройнік/],
  ["reducer", /перех|редукц/],
  ["coupling", /муфт/],
  ["insul", /ізоляц|изоляц|утепл|мерил/],
  ["sleeve", /гільз|гильз/],
  ["pipe", /труб/],
  ["valve", /кран|вентил/],
  ["collector", /колектор|коллектор/],
  ["plug", /заглуш|зглуш/],
  ["clip", /хомут|кліпс|клипс/],
  ["nipple", /ніпел|нипел/]
];
const norm = v => String(v || "").toLowerCase().replace(/[’`ʼ]/g, "'").replace(/½/g, " 1/2").replace(/¾/g, " 3/4").replace(/(\d),(\d)/g, "$1.$2").replace(/[-–—]/g, "-").replace(/\s+/g, " ").trim();
/* Вид виробу — за тим словом, що стоїть у назві раніше: «гільза для труби» — гільза. «Муфта перехідна» — це перехід */
function kindOf(name){
  const s = norm(name).replace(/-/g, " ").split(/ (?:для|під|под) /)[0];
  let best = null, at = 1e9;
  KINDS.forEach(([k, re]) => { const m = s.match(re); if(m && m.index < at){ best = k; at = m.index; } });
  return best === "coupling" && /перех|редукц/.test(s) ? "reducer" : best;
}
/* Де розмір — діаметр труби. Для решти (бойлер 80, колектор на 8) шукаємо просто таке число в назві */
const PIPED = ["wall", "elbow", "tee", "reducer", "coupling", "insul", "sleeve", "pipe", "clip"];
const oddSize = (name, size) => PIPED.includes(kindOf(name)) && parseSize(size).d.some(d => !DIAMS.includes(d));
/* Стінка (2,8), кут (90°), тиск (PN16), довжина бухти (100 м) та артикули — не діаметри */
function sizesOf(name){
  let s = norm(name).replace(/pn\s*\d+/g, " ").replace(/\d+(?:\.\d+)?\s*(?:°|град|бар|м(?![а-яіїєґ])|л(?![а-яіїєґ]))/g, " ");
  const threads = [];
  s = s.replace(/(^|[^\d./])(?:(1)\s+)?(1\/2|3\/4|1\/4|3\/8)(?![\d/])/g, (m, a, one, t) => { threads.push(one ? "1 " + t : t); return a + " "; });
  s = s.replace(/(^|[^\d./])([12])\s*(?:"|″|''|дюйм)/g, (m, a, t) => { threads.push(t); return a + " "; });
  const d = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => n >= 14 && n <= 160).map(Math.floor);
  return { d, t: threads };
}
function parseSize(size){
  const d = [], t = [];
  norm(size).replace(/["″]/g, "").split(/[-xх×*\s]+/).filter(Boolean).forEach(p => {
    if(/^\d\/\d$/.test(p)){ if(t.length && t[t.length - 1] === "1") t[t.length - 1] = "1 " + p; else t.push(p); }
    else if(/\//.test(p)) p.split("/").forEach(x => { if(Number(x)) d.push(Number(x)); });
    else if(p === "1" || p === "2") t.push(p);
    else if(Number(p)) d.push(Math.floor(Number(p)));
  });
  return { d, t };
}
/* Телефон склеює кількість із розміром: «20, 2» → «22», «16, 3» → «163» */
function unglue(size){
  const p = String(size || "").split("-"), last = p[p.length - 1];
  if(!/^\d{2,4}$/.test(last)) return [];
  const out = [], head = p.slice(0, -1);
  DIAMS.forEach(d => {
    const s = String(d);
    if(last.length === 2 && s[1] === "0" && last[0] === s[0] && last !== s && s.length === 2) out.push({ size: head.concat(s).join("-"), qty: Number(last[1]) });
    if(last.length > s.length && last.startsWith(s) && last[s.length] !== "0" && !DIAMS.includes(Number(last))) out.push({ size: head.concat(s).join("-"), qty: Number(last.slice(s.length)) });
  });
  return out;
}
const stems = s => norm(s).replace(/-/g, " ").split(" ").filter(w => w.length > 2 && !/\d/.test(w)).map(w => w.slice(0, 5));

function scoreName(name, req){
  const hay = norm(name), sz = sizesOf(name);
  let score = 100;
  if(req.kind){ if(kindOf(name) !== req.kind) return 0; }
  const words = hay.split(/[^а-яіїєґa-z']+/);
  const extra = req.stems.filter(st => !(req.kind && KINDS.some(([k, re]) => re.test(st) && (k === req.kind || (req.kind === "wall" && k === "elbow") || (req.kind === "reducer" && k === "coupling")))));
  const missing = extra.filter(st => !words.some(w => w.startsWith(st)));
  if(!req.kind && missing.length) return 0;
  if(req.kind !== "wall") score -= missing.length * 20;
  const { d, t } = req.size;
  if(!PIPED.includes(req.kind)) sz.d = (norm(name).replace(/\d\/\d/g, " ").match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if(t.some(x => !sz.t.includes(x))) return 0;
  if(d.length > 1){
    const has = sz.d.some((_, i) => d.every((v, k) => sz.d[i + k] === v));
    const back = sz.d.some((_, i) => d.every((v, k) => sz.d[i + d.length - 1 - k] === v));
    /* рівний трійник у прайсах часто з одним діаметром: «Трійник 20» = 20-20-20 */
    const equal = d.every(v => v === d[0]) && sz.d.length > 0 && sz.d.every(v => v === d[0]);
    if(!has && !back && !equal) return 0;
    if(!has && !equal && req.kind === "tee") return 0;
    if(!has && !equal) score -= 5;
  }else if(d.length === 1){
    if(!sz.d.includes(d[0])) return 0;
    if(PIPED.includes(req.kind) && sz.d.some(v => v !== d[0])) score -= 15;
  }
  if(!t.length && sz.t.length) score -= 15;
  if(!d.length && !t.length && (sz.d.length || sz.t.length)) score -= 5;
  if(req.kind !== "reducer" && /перех|редукц/.test(hay) && d.length < 2) score -= 15;
  if(/45\s*(?:°|град)/.test(hay)) score -= 10;
  if(/каналіз|канализ|sewer/.test(hay) && !req.stems.includes("канал")) score -= 10;
  return score;
}
function findInCatalog(list, name, size){
  const req = { kind: kindOf(name), stems: stems(name), size: parseSize(size) };
  if(!req.kind && !req.stems.length) return [];
  return list.map(item => ({ item, score: Math.max(scoreName(item.name, req), item.nameMaster ? scoreName(item.nameMaster, req) : 0) }))
    .filter(x => x.score >= 60).sort((a, b) => b.score - a.score);
}

const core = { kindOf, sizesOf, parseSize, unglue, findInCatalog };
if(typeof module !== "undefined" && module.exports){ module.exports = core; return; }

/* ---------- Екран ---------- */
const MEM_KEY = "sa_dictate_picks";   /* що майстер обрав для «труба 20» минулого разу */
const MAX_TEXT = 1500;
let type = "material", dest = "", projectId = "", rows = [], text = "", busy = false, step = "text", brands = new Set(), searching = null;
const E = v => escapeHtml(String(v == null ? "" : v));
const mem = () => { try{ return JSON.parse(localStorage.getItem(MEM_KEY) || "{}") || {}; }catch(e){ return {}; } };
function remember(row){
  if(!row.pick) return;
  const m = mem(); m[keyOf(row)] = row.pick;
  const keys = Object.keys(m); if(keys.length > 400) delete m[keys[0]];
  try{ localStorage.setItem(MEM_KEY, JSON.stringify(m)); }catch(e){}
}
const keyOf = r => type + "|" + norm(r.name) + "|" + norm(r.size || "");
const itemOf = id => catalog.find(c => c.id === id);
const listOf = () => catalog.filter(c => c.type === type);
const title = r => (r.name.charAt(0).toUpperCase() + r.name.slice(1) + " " + (r.size || "").replace(/-(\d\/\d)$/, "×$1″")).trim();
const pcs = (q, u) => `${formatQty(q)} ${u}`;

const CSS = `.dkHint{font-size:.8125rem;color:var(--tm);line-height:1.4;margin:0 0 .7rem}
.dkText{width:100%;box-sizing:border-box;min-height:15rem;border:1.5px solid var(--p);border-radius:.9rem;padding:.8rem;font:inherit;font-size:1rem;line-height:1.45;background:var(--gb);color:var(--t);resize:none;outline:0}
.dkHead{font-size:.8125rem;font-weight:700;color:var(--tm);margin:.9rem 0 .45rem}.dkHead:first-child{margin-top:0}
.dkAsk{background:rgba(255,184,0,.14);border-radius:.9rem;padding:.65rem .75rem;margin-bottom:.5rem}
.dkAsk b{font-size:.9375rem}.dkAsk small{display:block;font-size:.8125rem;margin-top:.1rem;color:var(--tm)}
.dkBtns{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.5rem}
.dkBtns button{border:0;border-radius:.65rem;min-height:2.5rem;padding:.4rem .8rem;font:inherit;font-size:.875rem;font-weight:700;background:var(--gb);color:var(--t);text-align:left}
.dkBtns button.main{background:var(--p);color:#fff;flex:1;text-align:center}.dkBtns button.wide{flex:1 1 100%}
.dkFix{display:flex;gap:.4rem;margin-top:.5rem}.dkFix input{min-width:0;flex:1;height:2.5rem;margin:0}
.dkFix button{border:0;border-radius:.65rem;padding:0 .9rem;font:inherit;font-weight:700;background:var(--p);color:#fff}
.dkRow{display:flex;align-items:center;gap:.5rem;padding:.55rem 0;border-bottom:1px solid var(--line2)}
.dkRow>button.nm{flex:1;min-width:0;border:0;background:none;padding:0;font:inherit;font-size:.9375rem;text-align:left;color:var(--t)}
.dkRow small{display:block;font-size:.75rem;color:var(--tm);margin-top:.1rem}.dkRow small.warn{color:var(--red);font-weight:600}
.dkRow input{width:4rem;height:2.25rem;text-align:center;margin:0;padding:0 .3rem;flex:0 0 auto}.dkRow i{font-style:normal;font-size:.8125rem;color:var(--tm);width:2.6rem;flex:0 0 auto}
.dkRow .rm{border:0;background:none;color:var(--tm);font-size:1.2rem;width:2rem;height:2.25rem;padding:0;flex:0 0 auto}`;

function sheet(){
  let el = document.getElementById("dictateSheet");
  if(el) return el;
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  el = document.createElement("div"); el.className = "sheet"; el.id = "dictateSheet";
  document.getElementById("catalogSheet").after(el);
  return el;
}
function shell(head, body, foot){
  const el = sheet(), old = el.querySelector(".panelBody"), top = old ? old.scrollTop : 0, same = el.dataset.step === step;
  el.innerHTML = `<div class="panel tall"><div class="panelHead"><strong>${head}</strong><div class="panelHeadActions"><button class="close" onclick="Dictate.close()" aria-label="Закрити">×</button></div></div><div class="panelBody">${body}</div><div class="panelFooter">${foot}</div></div>`;
  el.dataset.step = step;
  if(same) el.querySelector(".panelBody").scrollTop = top;
}
function open(kind){
  if(type !== kind || projectId !== currentProjectId || dest !== catalogDest){ rows = []; text = ""; step = "text"; }
  type = kind; dest = catalogDest; projectId = currentProjectId; busy = false; searching = null;
  render(); sheet().classList.add("open");
  if(step === "text") setTimeout(() => document.getElementById("dkText")?.focus(), 200);
}
function close(){ keepText(); sheet().classList.remove("open"); }
function keepText(){ const t = document.getElementById("dkText"); if(t) text = t.value; }

function render(){ step === "text" ? renderText() : renderRows(); }
function renderText(){
  const example = type === "work" ? "Натисніть мікрофон на клавіатурі й перелічуйте роботи. Наприклад: «інсталяція дві штуки, ванна, розводка води»." : "Натисніть мікрофон на клавіатурі й перелічуйте. Кажіть «дві штуки», «десять метрів», тоді розмір і кількість не злипнуться.";
  shell(type === "work" ? "Надиктувати роботи" : "Надиктувати матеріали",
    `<div class="dkHint">${example}</div><textarea class="dkText" id="dkText" maxlength="${MAX_TEXT}" ${busy ? "disabled" : ""}>${E(text)}</textarea>`,
    `<button class="btnPrimary" style="flex:1" onclick="Dictate.send()" ${busy ? "disabled" : ""}>${busy ? "Розбираю список…" : "Розкласти по позиціях"}</button>`);
}

async function send(){
  if(busy) return;
  keepText(); text = text.trim();
  if(!text){ toast("Спершу надиктуйте список"); return; }
  const works = type === "work" ? listOf().slice(0, 250) : [];
  if(!listOf().length){ toast("Каталог порожній: спершу додайте позиції"); return; }
  busy = true; render();
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
  let answer = null;
  try{
    answer = await cloudFetch("/dictate", { method: "POST", signal: ctl.signal, body: JSON.stringify({ type, text, works: works.length ? works.map(w => catalogDisplayName(w)) : undefined }) });
  }catch(e){}
  clearTimeout(timer); busy = false;
  if(!answer || answer.status !== 200 || !answer.body || !Array.isArray(answer.body.items)){
    render(); toast((answer && answer.body && answer.body.error) || "Немає відповіді. Текст збережено, спробуйте ще раз", 3500); return;
  }
  if(!answer.body.items.length){ render(); toast("Не знайшов жодної позиції в тексті", 3000); return; }
  build(answer.body.items, works); step = "rows"; render();
}

function build(items, works){
  rows = []; brands = new Set(); searching = null;
  items.forEach(x => {
    const r = type === "work"
      ? { name: x.said || catalogDisplayName(works[x.i]), size: "", unit: "", qty: x.qty || 1, parts: [x.qty || 1], pick: x.i !== null && works[x.i] ? works[x.i].id : "" }
      : { name: x.name, size: x.size || "", unit: x.unit, qty: x.qty, parts: [x.qty], pick: "" };
    if(type === "work" && !r.pick){ const m = mem()[keyOf(r)]; if(m && itemOf(m)) r.pick = m; }
    add(r);
  });
  rows.forEach(r => { r.auto = Boolean(r.pick); });
  resolve();
}
/* «20 — десять, 20 — ще три»: однакові рядки складаємо, коли кількість відома */
function add(r){
  const same = r.qty && rows.find(o => o !== r && o.qty && o.unit === r.unit && (r.pick ? o.pick === r.pick : !o.pick && norm(o.name) === norm(r.name) && norm(o.size) === norm(r.size)));
  if(same){ same.qty = roundQty(same.qty + r.qty); same.parts = same.parts.concat(r.parts); rows = rows.filter(o => o !== r); return same; }
  if(!rows.includes(r)) rows.push(r);
  return r;
}
/* Підібрати позиції каталогу всім, у кого розмір і кількість уже ясні */
function resolve(){
  if(type === "work") return;
  const list = listOf(), m = mem(), usage = catalogUsageCounts("");
  rows.forEach(r => {
    if(r.pick || r.skip || !r.qty) return;
    const found = findInCatalog(list, r.name, r.size);
    const best = found.filter(x => x.score === (found[0] && found[0].score));
    r.cands = found.map(x => x.item).sort((a, b) => (best.some(x => x.item === b) - best.some(x => x.item === a)) || (usage.get(b.id) || 0) - (usage.get(a.id) || 0));
    r.unknownSize = !found.length && oddSize(r.name, r.size);
    const saved = m[keyOf(r)];
    if(saved && itemOf(saved)){ r.pick = saved; r.auto = true; return; }
    if(best.length === 1 && best[0].score >= 90){ r.pick = best[0].item.id; r.auto = true; return; }
    const same = best.filter(x => brands.has(normalizeText(x.item.manufacturer)));
    if(same.length === 1 && same[0].score >= 90){ r.pick = same[0].item.id; r.auto = true; }
  });
}
const needs = r => !r.pick && !r.skip;

function askHtml(r){
  const i = rows.indexOf(r), v = type === "work" || r.qty && !oddSize(r.name, r.size) ? [] : unglue(r.size).slice(0, 2);
  const skip = `<button onclick="Dictate.skip(${i})">Пропустити</button>`;
  if(r.fix) return `<div class="dkAsk"><b>${E(title(r))}</b><small>Впишіть розмір і кількість</small><div class="dkFix"><input class="formInput" id="dkSize" value="${E(r.size)}" aria-label="Розмір" placeholder="Розмір"><input class="formInput" id="dkQty" inputmode="decimal" value="${r.qty ? E(formatQty(r.qty)) : ""}" aria-label="Кількість" placeholder="Скільки"><button onclick="Dictate.fixed(${i})">OK</button></div></div>`;
  if(type === "material" && (!r.qty || r.unknownSize)){
    const last = r.size.split("-").pop(), odd = oddSize(r.name, r.size);
    const why = (odd ? `Розміру ${E(last)} я не знаю.` : r.qty ? "" : "Не почув кількість.") + (v.length ? ` Може, це ${E(v[0].size.split("-").pop())} і ${E(pcs(v[0].qty, r.unit))}?` : r.qty ? "" : " Скільки?");
    return `<div class="dkAsk"><b>${E(title(r))}</b><small>${why}</small><div class="dkBtns">${v.map((x, k) => `<button class="main" onclick="Dictate.unglued(${i},${k})">${E(x.size)}, ${E(pcs(x.qty, r.unit))}</button>`).join("")}<button onclick="Dictate.fix(${i})">${v.length ? "Інше" : "Вписати"}</button>${skip}</div></div>`;
  }
  const found = (r.cands || []).slice(0, 5);
  const search = searching === r ? `<input class="formInput" id="dkSearch" style="margin:.5rem 0 0" placeholder="Пошук у каталозі" autocomplete="off" oninput="Dictate.search(${i},this.value)"><div class="dkBtns" id="dkFound"></div>` : "";
  return `<div class="dkAsk"><b>${E(title(r))}, ${E(pcs(r.qty, r.unit || ""))}</b><small>${found.length > 1 ? "У каталозі кілька схожих. Яка саме?" : found.length ? "Це та позиція?" : "Не знайшов у вашому каталозі"}</small>
    ${searching === r ? search : `<div class="dkBtns">${found.map(c => `<button class="wide" onclick="Dictate.pick(${i},'${E(c.id)}')">${E(catalogDisplayName(c))}</button>`).join("")}<button onclick="Dictate.find(${i})">Знайти в каталозі</button>${skip}</div>`}</div>`;
}
function rowHtml(r){
  const i = rows.indexOf(r), item = itemOf(r.pick);
  if(!item) return "";
  const said = r.parts.length > 1 ? r.parts.map(q => formatQty(q)).join(" + ") : "", unit = item.unit || r.unit || "шт";
  const warn = r.unit === "м" && !/^м/i.test(unit.trim()) ? `ви сказали метри, а в каталозі «${unit}»` : "";
  return `<div class="dkRow"><button class="nm" onclick="Dictate.change(${i})">${E(catalogDisplayName(item))}<small>почув: ${E(title(r))}${said ? " · " + E(said) : ""}</small>${warn ? `<small class="warn">${E(warn)}</small>` : ""}</button><input class="formInput" inputmode="decimal" value="${E(formatQty(r.qty))}" aria-label="Кількість" onfocus="this.select()" onchange="Dictate.qty(${i},this.value)"><i>${E(unit)}</i><button class="rm" onclick="Dictate.skip(${i})" aria-label="Прибрати">×</button></div>`;
}
function renderRows(){
  const ask = rows.filter(needs), ok = rows.filter(r => r.pick && !r.skip);
  shell("Перевірте список",
    (ask.length ? `<div class="dkHead">Уточніть: ${ask.length}</div>` + ask.map(askHtml).join("") : "") +
    (ok.length ? `<div class="dkHead">Готово: ${ok.length}</div>` + ok.map(rowHtml).join("") : "") +
    (!ask.length && !ok.length ? `<div class="dkHint">Список порожній.</div>` : ""),
    `<button class="btnGhost" onclick="Dictate.back()">Назад</button><button class="btnPrimary" onclick="Dictate.apply()" ${ask.length || !ok.length ? "disabled" : ""}>${ask.length ? `Уточніть ще ${ask.length}` : `Додати ${ok.length}`}</button>`);
}

function pick(i, id){
  const r = rows[i], item = itemOf(id); if(!r || !item) return;
  r.pick = id; r.auto = false; searching = null;
  if(cleanText(item.manufacturer)) brands.add(normalizeText(item.manufacturer));
  remember(r); resolve(); render();
}
function unglued(i, k){ const r = rows[i], v = r && unglue(r.size)[k]; if(!v) return; r.size = v.size; r.qty = v.qty; r.parts = [v.qty]; add(r); resolve(); render(); }
function fix(i){ rows.forEach((r, k) => { r.fix = k === i; }); render(); setTimeout(() => document.getElementById("dkSize")?.focus(), 50); }
function fixed(i){
  const r = rows[i], q = Number(document.getElementById("dkQty").value.replace(",", ".")), s = document.getElementById("dkSize").value.trim();
  if(!(q > 0)){ toast("Впишіть кількість"); return; }
  r.size = s.replace(/[\s/xх×]+(?=\d{2})/g, "-"); r.qty = roundQty(q); r.parts = [r.qty]; r.fix = false; add(r); resolve(); r.unknownSize = false; render();
}
function change(i){ const r = rows[i]; if(!r) return; if(type === "material" && !r.cands) r.cands = findInCatalog(listOf(), r.name, r.size).map(x => x.item); r.pick = ""; r.unknownSize = false; if(!(r.cands || []).length) return find(i); render(); }
function find(i){ searching = rows[i]; render(); setTimeout(() => document.getElementById("dkSearch")?.focus(), 50); search(i, ""); }
function search(i, q){
  const words = normalizeText(q).split(" ").filter(Boolean), box = document.getElementById("dkFound"); if(!box) return;
  const hits = words.length ? listOf().filter(c => { const h = normalizeText([c.nameMaster, c.name, c.article, c.manufacturer].join(" ")); return words.every(w => h.includes(w)); }).slice(0, 8) : [];
  box.innerHTML = hits.map(c => `<button class="wide" onclick="Dictate.pick(${i},'${E(c.id)}')">${E(catalogDisplayName(c))}</button>`).join("") + (words.length && !hits.length ? `<small>Нічого не знайдено</small>` : "") + `<button onclick="Dictate.skip(${i})">Пропустити</button>`;
}
function skip(i){ const r = rows[i]; if(!r) return; if(searching === r) searching = null; r.skip = true; r.pick = ""; render(); }
function qty(i, v){ const q = Number(String(v).replace(",", ".")); if(rows[i] && q > 0){ rows[i].qty = roundQty(q); rows[i].parts = [rows[i].qty]; } render(); }
function back(){ step = "text"; render(); }

function apply(){
  const ok = rows.filter(r => r.pick && !r.skip && itemOf(r.pick));
  if(!ok.length || rows.some(needs)) return;
  if(dest !== "stock" && !projects.some(p => p.id === projectId)) return;
  if(dest !== "stock") undoArm(`Додано позицій: ${ok.length}`);
  ok.forEach(r => { remember(r); catalogAddQty(r.pick, r.qty, projectId); });
  if(dest === "stock") toast(`Додано на склад: ${ok.length}`);
  rows = []; text = ""; step = "text"; sheet().classList.remove("open");
}

root.Dictate = { open, close, send, back, pick, unglued, fix, fixed, change, find, search, skip, qty, apply, core };
})(typeof window !== "undefined" ? window : globalThis);
