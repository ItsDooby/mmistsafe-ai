// MistSafe AI — automatic bilingual PDF reports (EN + AR)
import { toCanvas, getFontEmbedCSS } from 'html-to-image';

export const KINDS = {
  incident: { en: 'Incident report', ar: 'تقرير حادثة', col: '#c4382b' },
  warning: { en: 'Warning report', ar: 'تقرير تحذير', col: '#b7791f' },
  recovery: { en: 'Recovery report', ar: 'تقرير استعادة التشغيل', col: '#1a9a5f' },
  normal: { en: 'Readings back to normal', ar: 'تقرير عودة القراءات', col: '#1a9a5f' },
  sample: { en: 'Sample analysis report', ar: 'تقرير تحليل عينة', col: '#2464ef' },
  lab: { en: 'Laboratory update', ar: 'تحديث مخبري', col: '#2464ef' },
  manual: { en: 'Status report', ar: 'تقرير حالة', col: '#101e3b' },
};
export const KIND_ORDER = ['incident', 'warning', 'recovery', 'normal', 'sample', 'lab', 'manual'];

const E = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');
export const stamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

const LOGO = `<svg viewBox="0 0 252 64" width="176" height="45" style="direction:ltr"><defs><linearGradient id="rmf"><stop offset="0" stop-color="#2785ff"/><stop offset=".65" stop-color="#32b9ff" stop-opacity=".8"/><stop offset="1" stop-color="#32b9ff" stop-opacity="0"/></linearGradient></defs><g><circle cx="3" cy="24" r="2" fill="#607e31"/><circle cx="10" cy="17" r="2.4" fill="#8b9437"/><circle cx="7" cy="36" r="3" fill="#607e31"/><circle cx="18" cy="28" r="3.5" fill="#8b9437"/><circle cx="12" cy="47" r="2" fill="#607e31"/><circle cx="23" cy="14" r="1.8" fill="#8b9437"/><circle cx="23" cy="42" r="2.5" fill="#607e31"/></g><text direction="ltr" x="31" y="39" font-family="Manrope,sans-serif" font-weight="800" font-size="28" letter-spacing="-1.3" fill="#102653">mist<tspan fill="#2563ff">safe</tspan></text><rect x="157" y="20" width="30" height="22" rx="11" fill="#2563ff"/><text direction="ltr" x="163" y="35" font-family="Manrope,sans-serif" font-weight="700" font-size="12" fill="#fff">AI</text><g fill="none" stroke="url(#rmf)" stroke-width="1.8"><path d="M194 27 Q211 21 226 23 T252 18.5"/><path d="M194 30.4 Q211 27 226 29 T252 27.5"/><path d="M194 33.7 Q211 33 226 35 T252 36.5"/><path d="M194 37 Q211 39 226 41 T252 45.5"/></g></svg>`;

const CSS = `
.rp{width:794px;height:1123px;background:#fff;color:#142749;font-family:Manrope,'IBM Plex Sans Arabic',sans-serif;padding:34px 40px 30px;box-sizing:border-box;position:relative;overflow:hidden;font-size:11px;line-height:1.45;direction:ltr}
.rp *{box-sizing:border-box}
.rp .ar{font-family:'IBM Plex Sans Arabic',Manrope,sans-serif;direction:rtl;text-align:right}
.rp .hd{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #101e3b;padding-bottom:12px}
.rp .hd .r{text-align:right}
.rp .kind{display:inline-block;color:#fff;border-radius:6px;padding:5px 11px;font-weight:800;font-size:13px}
.rp .kind .ar{display:inline;margin-left:8px}
.rp .meta{margin-top:6px;color:#53647e;font-size:10.5px}
.rp .meta b{color:#142749;font-weight:800}
.rp h3{display:flex;justify-content:space-between;align-items:baseline;font-size:12.5px;margin:16px 0 7px;color:#101e3b;border-bottom:1px solid #dde4ef;padding-bottom:4px}
.rp h3 .ar{font-size:12.5px}
.rp .trig{border:1px solid #dde4ef;border-radius:8px;overflow:hidden}
.rp .row{display:grid;grid-template-columns:62px 1fr 1fr;gap:10px;padding:6px 10px;border-bottom:1px solid #eef1f6;align-items:center}
.rp .row:last-child{border:0}
.rp .row .t{font-weight:800;color:#53647e;font-variant-numeric:tabular-nums}
.rp .dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle}
.rp .tiles{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.rp .tile{border:1px solid #dde4ef;border-radius:8px;padding:8px 9px}
.rp .tile .l{display:flex;justify-content:space-between;color:#53647e;font-size:9.5px}
.rp .tile .v{font-size:15px;font-weight:800;margin-top:4px}
.rp .tile .v .ar{font-size:11px;font-weight:600;display:block;margin-top:1px}
.rp .ok{color:#1a9a5f}.rp .bad{color:#c4382b}.rp .warn{color:#b7791f}.rp .mut{color:#53647e}
.rp .snap{width:100%;height:268px;object-fit:cover;border-radius:8px;border:1px solid #dde4ef;display:block}
.rp table{width:100%;border-collapse:collapse}
.rp td,.rp th{padding:5px 8px;border-bottom:1px solid #eef1f6;text-align:left;vertical-align:top}
.rp th{background:#101e3b;color:#fff;font-weight:700;font-size:10px}
.rp th.ar,.rp td.ar{text-align:right}
.rp td.v{font-weight:800;text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums}
.rp .two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.rp .tr{border:1px solid #dde4ef;border-radius:8px;padding:7px 9px}
.rp .tr img{width:100%;height:46px;display:block}
.rp .tr .l{display:flex;justify-content:space-between;font-size:9.5px;color:#53647e}
.rp .act{border:1px solid #dde4ef;border-radius:8px;overflow:hidden}
.rp .act .row{grid-template-columns:1fr 1fr}
.rp .probs .p{display:grid;grid-template-columns:1fr 140px 38px 1fr;gap:8px;align-items:center;padding:3px 0}
.rp .bar{height:7px;background:#edf1f7;border-radius:4px;overflow:hidden}.rp .bar i{display:block;height:100%;background:#2464ef}
.rp .micro{width:100%;border-radius:8px;border:1px solid #dde4ef;display:block}
.rp .kp{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px}
.rp .kp div{border:1px solid #dde4ef;border-radius:8px;padding:6px 8px}
.rp .kp b{font-size:15px;display:block}
.rp .ft{position:absolute;left:40px;right:40px;bottom:22px;border-top:1px solid #dde4ef;padding-top:7px;display:flex;justify-content:space-between;gap:12px;color:#7686a0;font-size:9px}
.rp .empty{color:#7686a0;padding:8px 10px}
`;
let cssInjected = false, fontCSS = null;

function h3(en, ar) { return `<h3><span>${E(en)}</span><span class="ar">${E(ar)}</span></h3>`; }
function header(s, page, pages) {
  const k = KINDS[s.kind];
  return `<div class="hd"><div>${LOGO}<div class="meta">Digital Twin · MIST-001 &nbsp;·&nbsp; <b>${E(s.id)}</b></div></div>
  <div class="r"><span class="kind" style="background:${k.col}">${E(k.en)}<span class="ar">${E(k.ar)}</span></span>
  <div class="meta"><b>${E(stamp(s.time))}</b> &nbsp;·&nbsp; Page ${page}/${pages} &nbsp;·&nbsp; <span class="ar" style="display:inline">صفحة ${page}/${pages}</span></div></div></div>`;
}
function footer() {
  return `<div class="ft"><span>Generated automatically by the MistSafe AI Digital Twin. Simulated demonstration data — AI scores are screening probabilities, not laboratory confirmation.</span><span class="ar">أُنشئ تلقائيًا بواسطة التوأم الرقمي لـ MistSafe AI · بيانات محاكاة للعرض · نتائج الذكاء الاصطناعي احتمالات وليست تأكيدًا مخبريًا.</span></div>`;
}
const COL = { fault: '#c4382b', clear: '#1a9a5f', warn: '#b7791f', ok: '#1a9a5f', sample: '#2464ef', lab: '#2464ef', manual: '#101e3b' };
function evRows(list) {
  if (!list.length) return `<div class="empty">—</div>`;
  return list.map(e => `<div class="row"><span class="t">${hm(e.time)}</span><span><i class="dot" style="background:${COL[e.type] || '#53647e'}"></i>${E(e.en)}</span><span class="ar">${E(e.ar)}</span></div>`).join('');
}

function page1(s) {
  const st = { critical: ['CRITICAL', 'حرج', 'bad'], warning: ['WARNING', 'تحذير', 'warn'], normal: ['NORMAL', 'طبيعي', 'ok'], standby: ['STANDBY', 'استعداد', 'mut'] }[s.state];
  const tile = (en, ar, v, va, cls) => `<div class="tile"><div class="l"><span>${en}</span><span class="ar">${ar}</span></div><div class="v ${cls}">${v}<span class="ar">${va}</span></div></div>`;
  return `<div class="rp">${header(s, 1, 2)}
  ${h3('What triggered this report', 'سبب إنشاء التقرير')}
  <div class="trig">${evRows(s.triggers)}</div>
  ${h3('System status', 'حالة النظام')}
  <div class="tiles">
    ${tile('System', 'النظام', st[0], st[1], st[2])}
    ${tile('P1 pump', 'المضخة', s.pump ? 'ON' : 'OFF', s.pump ? 'تعمل' : 'متوقفة', s.pump ? 'ok' : 'bad')}
    ${tile('UV-C', 'المفاعل', s.uv === 'fault' ? 'FAULT' : s.uv === 'ready' ? 'READY' : 'OFF', s.uv === 'fault' ? 'عطل' : s.uv === 'ready' ? 'جاهز' : 'متوقف', s.uv === 'ready' ? 'ok' : 'bad')}
    ${tile('SV1 valve', 'الصمام', s.valve ? 'OPEN' : 'CLOSED', s.valve ? 'مفتوح' : 'مغلق', s.valve ? 'ok' : 'bad')}
    ${tile('Closure time', 'زمن الإغلاق', s.closure != null ? s.closure.toFixed(2) + ' s' : '—', s.closure != null ? 'محاكاة' : '', 'mut')}
  </div>
  ${h3('Twin snapshot', 'لقطة من التوأم الرقمي')}
  <img class="snap" src="${s.img3d}">
  ${h3('Live readings', 'القراءات')}
  <table><tr><th>Parameter</th><th style="text-align:center">Value</th><th style="text-align:center">Status</th><th class="ar">المعامل</th></tr>
  ${s.readings.map(r => `<tr><td>${E(r.en)}</td><td class="v">${E(r.val)}</td><td class="v ${r.st === 'ok' ? 'ok' : r.st === 'warn' ? 'warn' : 'bad'}">${{ ok: 'OK · سليم', warn: 'WARN · تحذير', err: 'ERR · خطأ', stale: 'STALE · قديمة' }[r.st]}</td><td class="ar">${E(r.ar)}</td></tr>`).join('')}
  </table>
  <div class="two" style="margin-top:10px">
    <div class="tr"><div class="l"><span>Water temperature trend (°C)</span><span class="ar">اتجاه الحرارة</span></div><img src="${s.trendT}"></div>
    <div class="tr"><div class="l"><span>Conductivity trend (µS/cm)</span><span class="ar">اتجاه التوصيلية</span></div><img src="${s.trendEC}"></div>
  </div>
  ${footer()}</div>`;
}

function page2(s) {
  const issues = [...s.faults.map(f => ({ ...f, lvl: 'bad' })), ...s.warns.map(w => ({ ...w, lvl: 'warn' }))];
  const sm = s.sample;
  return `<div class="rp">${header(s, 2, 2)}
  ${h3('Active faults & warnings', 'الأعطال والتحذيرات النشطة')}
  ${issues.length ? `<table><tr><th>Issue</th><th style="text-align:center">Sensor</th><th>ESP32 response</th><th class="ar">الاستجابة</th><th class="ar">المشكلة</th></tr>
  ${issues.map(i => `<tr><td class="${i.lvl}"><b>${E(i.en)}</b></td><td class="v">${E(i.code)}</td><td>${i.lvl === 'bad' ? 'Pump OFF · SV1 CLOSED · alarm CRITICAL' : 'Mist continues · risk raised · sample advised'}</td><td class="ar">${i.lvl === 'bad' ? 'إيقاف المضخة · إغلاق SV1 · إنذار حرج' : 'يستمر الرذاذ · ارتفاع الخطر · يوصى بعينة'}</td><td class="ar ${i.lvl}"><b>${E(i.ar)}</b></td></tr>`).join('')}</table>`
    : `<div class="trig"><div class="row" style="grid-template-columns:1fr 1fr"><span class="ok"><b>No active faults or warnings.</b></span><span class="ar ok"><b>لا توجد أعطال أو تحذيرات نشطة.</b></span></div></div>`}
  ${h3('Recommended actions', 'الإجراءات الموصى بها')}
  <div class="act">${s.actions.map(a => `<div class="row"><span>• ${E(a.en)}</span><span class="ar">${E(a.ar)} •</span></div>`).join('')}</div>
  ${h3('Latest sample analysis', 'آخر تحليل للعينات')}
  ${sm ? `<div class="two"><div>
      <div class="meta" style="margin:0 0 6px"><b>${E(sm.id)}</b> · ${E(sm.typeEn)} · <span class="ar" style="display:inline">${E(sm.typeAr)}</span></div>
      <div class="probs">${sm.probs.map(p => `<div class="p"><span>${E(p.en)}</span><div class="bar"><i style="width:${(p.v * 100).toFixed(0)}%;${p.top ? '' : 'background:#8aa3c9'}"></i></div><b>${Math.round(p.v * 100)}%</b><span class="ar">${E(p.ar)}</span></div>`).join('')}</div>
      <div class="kp"><div><span class="mut">Objects · أجسام</span><b>${sm.count}</b></div><div><span class="mut">Suspected /L · مشتبه بها</span><b>${sm.conc.toLocaleString('en-US')}</b></div><div><span class="mut">Mean size · المتوسط</span><b>${sm.mean}</b></div></div>
      <div class="meta">Lab status · الحالة المخبرية: <b class="${sm.lab === 'verified' ? 'ok' : 'warn'}">${sm.lab === 'verified' ? 'Verified · مؤكدة' : 'Pending · قيد الانتظار'}</b> &nbsp;·&nbsp; Reference · المرجع: <b>${E(sm.ref)}</b></div>
    </div><img class="micro" src="${sm.img}"></div>`
    : `<div class="trig"><div class="row" style="grid-template-columns:1fr 1fr"><span class="mut">No sample analysed yet in this session.</span><span class="ar mut">لم تُحلَّل أي عينة بعد في هذه الجلسة.</span></div></div>`}
  ${h3('Event log (latest)', 'سجل الأحداث (الأحدث)')}
  <div class="trig">${evRows(s.events)}</div>
  ${footer()}</div>`;
}

function injectCSS() {
  if (cssInjected) return;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
  cssInjected = true;
}

function bytesFromDataURL(u) {
  const b = atob(u.split(',')[1]);
  const a = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return a;
}
// Minimal PDF writer: one full-page JPEG per A4 page.
function makePdf(pages, title) {
  const W = 595.28, H = 841.89, enc = new TextEncoder();
  const parts = [], offs = [];
  let len = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (id, body, stream) => {
    offs[id] = len;
    push(`${id} 0 obj\n${body}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));
  const n = pages.length, kids = pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${kids}] >>`);
  obj(3, `<< /Title (${title.replace(/[()\\]/g, '')}) /Producer (MistSafe AI Digital Twin) /Creator (MistSafe AI) >>`);
  pages.forEach((p, i) => {
    const pid = 4 + i * 3, cid = pid + 1, iid = pid + 2;
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(pid, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${iid} 0 R >> >> /Contents ${cid} 0 R >>`);
    obj(cid, `<< /Length ${content.length} >>`, enc.encode(content));
    obj(iid, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>`, p.bytes);
  });
  const xref = len, count = 4 + n * 3;
  let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i++) x += `${String(offs[i]).padStart(10, '0')} 00000 n \n`;
  push(x + `trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

export async function renderPdf(snap) {
  injectCSS();
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-12000px;top:0;width:794px;pointer-events:none';
  host.innerHTML = page1(snap) + page2(snap);
  document.body.appendChild(host);
  try {
    await Promise.all([...host.querySelectorAll('img')].map(im => (im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; }))));
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    if (fontCSS == null) { try { fontCSS = await getFontEmbedCSS(host); } catch { fontCSS = ''; } }
    const pages = [];
    for (const el of host.children) {
      const cv = await toCanvas(el, { pixelRatio: 2, width: 794, height: 1123, backgroundColor: '#ffffff', fontEmbedCSS: fontCSS || undefined, cacheBust: false });
      pages.push({ bytes: bytesFromDataURL(cv.toDataURL('image/jpeg', 0.9)), w: cv.width, h: cv.height });
    }
    return makePdf(pages, `MistSafe AI ${snap.id}`);
  } finally {
    host.remove();
  }
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
