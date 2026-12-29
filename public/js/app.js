/* Bộ định tuyến và các trang */
const app = $('#app');
/* điều hướng bằng hash phẳng, ví dụ #lesson-1_1 (chạy được cả khi nhúng trong khung bảo vệ) */
const go = path => { const h = path.replace(/^\//, '').replace(/\//g, '-').replace(/\./g, '_') || 'home'; if (location.hash === '#' + h) route(); else location.hash = h; };
document.addEventListener('click', e => { const a = e.target.closest('a[href^="#/"]'); if (a) { e.preventDefault(); go(a.getAttribute('href').slice(1)); } });
function askYN(msg, yes) {
  const o = document.createElement('div'); o.className = 'modal'; o.innerHTML = `<div class="modal-box"><p>${msg}</p><div class="modal-btns"><button class="btn ghost" data-n>Không</button><button class="btn" data-y>Đồng ý</button></div></div>`;
  document.body.appendChild(o); o.onclick = e => { if (e.target.dataset.y !== undefined) { o.remove(); yes(); } else if (e.target.dataset.n !== undefined || e.target === o) o.remove(); };
}
const CAN_EMBED = location.protocol === 'file:' || location.protocol === 'http:' || /^https:\/\/(?!.*claude)/.test(location.href) && false;

const allLessons = () => CH.flatMap(c => c.lessons.map(l => ({ ...l, ch: c })));
const findLesson = id => allLessons().find(l => l.id === id);
const chProg = c => { const n = c.lessons.filter(l => Store.d.done[l.id]).length; return [n, c.lessons.length]; };
const bi = () => document.body.classList.contains('bi');
const cname = c => c.kind === 'cd' ? 'Chuyên đề ' + c.rn : 'Chương ' + c.id;
const lno = l => l.ch.kind === 'cd' ? l.no : l.id;
const cshort = id => { if (typeof id === 'string' && id.startsWith('ex:')) return exName(id); if (typeof id === 'string' && id.startsWith('pisa:')) return pisaName(id); const c = CH.find(x => x.id === id); return c && c.kind === 'cd' ? 'CĐ ' + c.rn : String(id); };
const chCard = c => {
  const [n, m] = chProg(c);
  const st = typeof getChapterUnlock === 'function' ? getChapterUnlock(c.code) : null;
  const isLocked = Boolean(st && !st.unlocked);
  let statusHtml = '';
  if (isLocked) {
    const firstMissing = st.blockingMissingTests && st.blockingMissingTests[0];
    const extraCount = st.blockingMissingTests && st.blockingMissingTests.length > 1
      ? ` (+${st.blockingMissingTests.length - 1} bài khác)`
      : '';
    const reasonText = firstMissing
      ? `Còn thiếu: ${formatMissingLine(firstMissing)}${extraCount}`
      : `Cần hoàn thành ${st.blockingChapterTitle || 'chương trước'}`;
    statusHtml = `<div class="ch-status-row"><span class="ch-lock-badge">🔒 Chưa mở khóa</span></div><p class="ch-lock-reason">${escH(reasonText)}</p>`;
  } else if (st && st.completed && st.requiredCount > 0) {
    statusHtml = `<div class="ch-status-row"><span class="ch-done-badge">✅ Đã đạt chương</span></div>`;
  } else if (st && st.overrideReason) {
    statusHtml = `<div class="ch-status-row"><span class="ch-override-badge">${st.overrideReason === 'grandfathered' ? '🔓 Giữ mở cũ' : '🔓 GV đã mở khóa'}</span></div>`;
  }
  return `<a class="card ch-card${isLocked ? ' locked' : ''}" style="--cc:${c.color};color:var(--ink)" href="#/ch/${c.id}"><span class="num">${cname(c).toUpperCase()}</span><h3>${isLocked ? '🔒 ' : ''}${c.icon} ${c.title}</h3>${en(c.en)}${statusHtml}<p style="margin:0;color:var(--mute);font-size:14px">${c.desc}</p><div class="bar"><i style="width:${n / m * 100}%"></i></div><small>${n}/${m} bài · 1 bài kiểm tra ${c.kind === 'cd' ? 'chuyên đề' : 'chương'}</small></a>`;
};
const en = (t) => `<div class="en">${t}</div>`;
let timerHandle = null;
let activeTestCleanup = null;

function cleanupActiveTest() {
  clearInterval(timerHandle);
  timerHandle = null;
  if (typeof activeTestCleanup === 'function') {
    const fn = activeTestCleanup;
    activeTestCleanup = null;
    fn();
  }
}

function render(html) { app.innerHTML = html; window.scrollTo(0, 0); }
function route() {
  cleanupActiveTest();
  const raw = location.hash.replace(/^#/, ''); let h = raw.startsWith('/') ? raw.slice(1) : raw.replace(/-/g, '/').replace(/_/g, '.'); if (h === 'home') h = ''; const [p, a] = h.split('/');
  $$('#nav a').forEach(x => x.classList.toggle('on', x.dataset.r === (p || 'home') || (p === 'lesson' && x.dataset.r === 'home') || (p === 'ch' && x.dataset.r === 'home') || (p === 'test' && x.dataset.r === 'home') || (p === 'exam' && x.dataset.r === 'exams') || (p === 'thi' && x.dataset.r === 'games') || ((p === 'pisacd' || p === 'pisat' || p === 'pisahs') && x.dataset.r === 'pisa')));
  try {
    if (!p) pageHome(); else if (p === 'tasks') pageTasks(); else if (p === 'ch') pageChapter(+a); else if (p === 'lesson') pageLesson(a); else if (p === 'test') pageTest(+a); else if (p === 'exams') pageExams(); else if (p === 'exam') pageExam(a);
    else if (p === 'pisa') pagePisa(); else if (p === 'pisacd') pagePisaCd(); else if (p === 'pisat') pagePisaTest(a); else if (p === 'pisahs') pagePisaHs();
    else if (p === 'lab') pageLab(a); else if (p === 'games') pageGames(a); else if (p === 'thi') pageThi(); else if (p === 'progress') pageProgress(); else if (p === 'teacher') pageTeacher(); else pageHome();
  } catch (e) { console.error(e); render(`<div class="card"><h2>Có lỗi xảy ra</h2><pre>${e.message}</pre><a class="btn" href="#/">Về trang chủ</a></div>`); window.__err = e.message; }
}

/* ---------- Mô phỏng PhET (nhúng trực tiếp) ---------- */
const PHET = { 'masses-and-springs': 'Khối lượng và lò xo', 'pendulum-lab': 'Con lắc', 'wave-on-a-string': 'Sóng trên dây', 'wave-interference': 'Giao thoa sóng', 'waves-intro': 'Sóng – giới thiệu', 'coulombs-law': 'Định luật Coulomb', 'charges-and-fields': 'Điện tích và điện trường', 'capacitor-lab-basics': 'Tụ điện (cơ bản)', 'ohms-law': 'Định luật Ohm', 'circuit-construction-kit-dc': 'Lắp mạch điện một chiều' };
const SIM_PHET = { circle: 'masses-and-springs', spring: 'masses-and-springs', pend: 'pendulum-lab', energy: 'masses-and-springs', reso: 'masses-and-springs', wave: 'wave-on-a-string', em: 'waves-intro', interf: 'wave-interference', standing: 'wave-on-a-string', coulomb: 'coulombs-law', efield: 'charges-and-fields', plates: 'charges-and-fields', cap: 'capacitor-lab-basics', current: 'circuit-construction-kit-dc', ohm: 'ohms-law', source: 'circuit-construction-kit-dc', power: 'circuit-construction-kit-dc' };
const phetBtns = s => `<div class="phet-btns">${CAN_EMBED ? `<button class="btn sm" data-phet="${s}">▶ Mở ngay trong trang</button> ` : ''}<a class="btn sm ${CAN_EMBED ? 'ghost' : ''}" target="_blank" rel="noopener" href="${phetUrl(s)}">${CAN_EMBED ? 'Mở ở tab mới ↗' : '▶ Mở mô phỏng PhET ↗'}</a></div>`;
const phetUrl = s => `https://phet.colorado.edu/sims/html/${s}/latest/${s}_vi.html`;
function phetBlock(simKey) {
  const s = SIM_PHET[simKey]; if (!s) return '';
  return `<div class="card phet-box" style="margin-top:14px"><b>🌐 Thử thêm với mô phỏng PhET (Đại học Colorado): ${PHET[s]}</b>${phetBtns(s)}<div class="phet-frame"></div><small style="color:var(--mute)">Cần kết nối Internet. Giao diện tiếng Việt do PhET cung cấp.</small></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-phet]'); if (!b) return; const box = b.closest('.phet-box'), fr = $('.phet-frame', box);
  if (fr.firstChild) { fr.innerHTML = ''; b.textContent = '▶ Mở ngay trong trang'; return; }
  fr.innerHTML = `<iframe src="${phetUrl(b.dataset.phet)}" allowfullscreen loading="lazy" style="width:100%;height:560px;border:0;border-radius:12px;margin-top:10px;background:#000" title="PhET"></iframe>`; b.textContent = '✕ Đóng mô phỏng';
});

/* ---------- Mã kết quả (học sinh gửi cho thầy) và trang giáo viên ---------- */
const hash8 = s => { let h = 2166136261; const t = s + 'vl11-nhatanh'; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); };
const b64 = s => btoa(unescape(encodeURIComponent(s))), unb64 = s => decodeURIComponent(escape(atob(s)));
/* ---------- Thông tin học sinh (điền trước khi làm bài kiểm tra) ---------- */
const escH = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PF = ['tp', 'tr', 'nh', 'lop', 'ten', 'ns', 'stt'];
const schoolYears = () => { const t = new Date(), y = t.getMonth() >= 7 ? t.getFullYear() : t.getFullYear() - 1; return [y - 1, y, y + 1].map(a => a + '-' + (a + 1)); };
const prof = () => { const p = Store.d.prof || {}; return { tp: p.tp || '', tr: p.tr || '', nh: p.nh || '', lop: p.lop || Store.d.cls || '', ten: p.ten || Store.d.name || '', ns: p.ns || '', stt: p.stt || '' }; };
const inApp = () => !!window.APP;
const profMissing = () => { const p = prof(); return PF.filter(k => (k !== 'ns' || !inApp()) && !String(p[k]).trim()); };
const profDone = () => profMissing().length === 0;
const fmtDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : (s || ''); };
const TRUONG_CUM = [['Cụm 10', ['THPT chuyên Trần Đại Nghĩa', 'THPT Giồng Ông Tố', 'THPT Thủ Thiêm', 'THPT Nguyễn Huệ', 'THPT Nguyễn Văn Tăng', 'THPT Long Trường', 'THPT Phước Long', 'Tiểu học, THCS và THPT Ngô Thời Nhiệm', 'THCS và THPT Hoa Sen', 'THPT Dương Văn Thì', 'THPT An Dương Vương', 'THPT Nguyễn Hữu Huân', 'THPT Thủ Đức']], ['Cụm 9', ['Tiểu học, THCS và THPT Việt Anh 2', 'Tiểu học, THCS-THPT Phan Chu Trinh', 'THPT Dĩ An', 'THPT Nguyễn An Ninh- Bình Dương', 'THPT Bình An', 'Tiểu học, THCS và THPT B.School', 'Tiểu học, THCS và THPT Emasi Vạn Phúc', 'THCS và THPT Nguyễn Khuyến', 'THPT Bách Việt', 'THPT Hiệp Bình', 'PT năng khiếu thể thao Olympic', 'THPT Đào Sơn Tây', 'THPT Linh Trung', 'THPT Bình Chiểu', 'THPT Tam Phú', 'Tiểu học, THCS và THPT Hoa Sen', 'THPT Nguyễn Thị Minh Khai- Bình Dương']]];
function trField(cur) {
  const all = TRUONG_CUM.flatMap(g => g[1]), other = !!cur && !all.includes(cur);
  return `<select class="fld" name="trsel"><option value="">— Chọn trường —</option>${TRUONG_CUM.map(g => `<optgroup label="${g[0]}">${g[1].map(n => `<option ${n === cur ? 'selected' : ''}>${escH(n)}</option>`).join('')}</optgroup>`).join('')}<option value="__other" ${other ? 'selected' : ''}>Trường khác (tự nhập)</option></select><input class="fld" name="tr" maxlength="80" placeholder="Nhập tên trường" style="margin-top:6px" value="${escH(other ? cur : '')}">`;
}
function profForm(onSave) {
  const p = prof(), yrs = schoolYears(), nh = p.nh || yrs[1];
  const row = (k, vi, enl, input) => `<label class="pf"><span>${vi}<span class="en2">${enl}</span></span>${input}</label>`;
  const o = document.createElement('div'); o.className = 'modal';
  o.innerHTML = `<form class="modal-box wide" autocomplete="off"><h3 style="margin-top:0">📝 Thông tin học sinh</h3><p style="margin:0 0 10px;color:var(--mute);font-size:14px">Em điền đầy đủ và chính xác để thầy ghi nhận điểm. Thông tin chỉ lưu trên thiết bị này và trong mã kết quả em gửi cho thầy.</p>
  ${row('tp', 'Tỉnh/Thành phố', 'Province / City', `<input class="fld" name="tp" required maxlength="60" placeholder="Ví dụ: TP. Hồ Chí Minh" value="${escH(p.tp || 'TP. Hồ Chí Minh')}">`)}
  ${row('tr', 'Trường THPT', 'High school', trField(p.tr))}
  ${row('nh', 'Năm học', 'School year', `<select class="fld" name="nh">${yrs.map(y => `<option ${y === nh ? 'selected' : ''}>${y}</option>`).join('')}</select>`)}
  ${row('lop', 'Lớp', 'Class', `<input class="fld" name="lop" required maxlength="15" placeholder="Ví dụ: 11A3" value="${escH(p.lop)}">`)}
  ${row('ten', 'Họ và tên', 'Full name', `<input class="fld" name="ten" required maxlength="60" placeholder="Ví dụ: Nguyễn Văn An" value="${escH(p.ten)}">`)}
  ${row('ns', 'Ngày tháng năm sinh', 'Date of birth', `<input class="fld" type="date" name="ns" required min="1990-01-01" max="${new Date().getFullYear() - 10}-12-31" value="${escH(p.ns)}">`)}
  ${row('stt', 'Số thứ tự trong danh sách lớp', 'Roll number', `<input class="fld" type="number" name="stt" required min="1" max="99" step="1" inputmode="numeric" placeholder="Ví dụ: 12" value="${escH(p.stt)}">`)}
  <p id="pferr" style="color:var(--bad);margin:8px 0 0;min-height:1.2em"></p>
  <div class="modal-btns"><button type="button" class="btn ghost" data-n>Để sau</button><button class="btn" type="submit">Lưu thông tin</button></div></form>`;
  document.body.appendChild(o);
  const f = $('form', o); { const sl = f.elements.trsel, ti = f.elements.tr; const sync = () => { ti.style.display = sl.value === '__other' ? '' : 'none'; }; sl.onchange = sync; sync(); }
  o.onclick = e => { if (e.target === o || e.target.dataset.n !== undefined) o.remove(); };
  f.onsubmit = e => {
    e.preventDefault(); { const sl = f.elements.trsel; if (sl && sl.value !== '__other') f.elements.tr.value = sl.value; } const v = {}; PF.forEach(k => v[k] = f.elements[k].value.trim().replace(/\s+/g, ' '));
    const bad = PF.filter(k => !v[k]); if (bad.length) { $('#pferr', o).textContent = 'Em cần điền đầy đủ tất cả các mục.'; f.elements[bad[0]].focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.ns) || new Date(v.ns) > new Date()) { $('#pferr', o).textContent = 'Ngày sinh chưa hợp lệ.'; return; }
    const s = +v.stt; if (!(s >= 1 && s <= 99) || s !== Math.floor(s)) { $('#pferr', o).textContent = 'Số thứ tự phải là số nguyên từ 1 đến 99.'; return; }
    v.lop = v.lop.toUpperCase(); Store.d.prof = v; Store.d.name = v.ten; Store.d.cls = v.lop; Store.save(); o.remove(); if (onSave) onSave(); };
  setTimeout(() => { const first = PF.map(k => f.elements[k]).find(x => !x.value) || f.elements.tp; first.focus(); }, 30);
}
function profCard() {
  const p = prof();
  if (!profDone()) return `<p style="color:#b45309;margin:6px 0">⚠ Em chưa điền <b>thông tin học sinh</b>. Cần điền trước khi làm bài kiểm tra.</p><button class="btn sm" id="pfbtn">📝 Điền thông tin</button> `;
  return `<table class="hist pfs"><tr><td>Họ và tên</td><td><b>${escH(p.ten)}</b></td></tr><tr><td>Lớp · STT</td><td>${escH(p.lop)} · số ${escH(p.stt)}</td></tr><tr><td>Ngày sinh</td><td>${fmtDate(p.ns)}</td></tr><tr><td>Trường</td><td>${escH(p.tr)}, ${escH(p.tp)}</td></tr><tr><td>Năm học</td><td>${escH(p.nh)}</td></tr></table><button class="btn ghost sm" id="pfbtn" style="margin-top:8px">✏ Sửa thông tin</button> `;
}
/* ---------- Trong app: kết quả tự lưu vào tài khoản (js/auth.js cung cấp window.APP) ---------- */
const sendStatus = () => window.APP ? APP.status() : '';
document.addEventListener('click', e => { if (e.target.id === 'resend' && window.APP) APP.sync(); });
function makeCode(tl) {
  const d = Store.d, p = prof(), body = JSON.stringify({ n: p.ten, c: p.lop, p: PF.map(k => p[k]), t: (tl || d.tests).map(t => t.ip ? [t.ch, t.score, t.right, t.n, t.used || 0, t.at, t.ip, t.ans || []] : [t.ch, t.score, t.right, t.n, t.used || 0, t.at]), l: Object.keys(d.done).length });
  return b64(body) + '.' + hash8(body);
}
function readCode(code) {
  try { const [a, h] = code.trim().split('.'); const body = unb64(a), o = JSON.parse(body); o.ok = hash8(body) === h; return o; } catch (e) { return null; }
}
const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSfdotTXQrXgz9aZS_uipB78kep3RcmbibIPTVt4hMYVYd8OLA/viewform?usp=pp_url&entry.730519287=';
/* Google Forms báo "Bad Request – Error 400" khi đường liên kết quá dài (đo được: ~8 000 kí tự là lỗi;
   trình duyệt đã đăng nhập Google còn gửi kèm cookie nên ngưỡng thực tế thấp hơn). Vì vậy:
   mã ngắn (≤ FORM_LIM) → điền sẵn vào biểu mẫu; mã dài → tự sao chép mã, mở biểu mẫu trống, học sinh dán rồi bấm Gửi. */
const FORM_LIM = 1800;
function copyNow(txt) {
  let ok = false;
  try { const ta = document.createElement('textarea'); ta.value = txt; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e) { }
  try { navigator.clipboard.writeText(txt).catch(() => { }); } catch (e) { }
  return ok;
}
function formBtns() {
  const n = Store.d.tests.length, todo = Store.d.tests.filter(t => !t.sub), done = n - todo.length;
  if (!n) return '';
  const resub = done ? '<button class="btn ghost sm" id="resub">Nộp lại tất cả các bài</button>' : '';
  if (!todo.length) return `<div id="formbtns"><p>✅ Em đã mở biểu mẫu nộp cho tất cả ${n} bài. Nếu chưa bấm <b>Gửi</b> ở biểu mẫu, em bấm nút dưới để nộp lại.</p><p>${resub}</p></div>`;
  const enc = encodeURIComponent(makeCode(todo)), ats = todo.map(t => t.at).join(',');
  if (enc.length <= FORM_LIM) return `<div id="formbtns"><p>Còn <b>${todo.length}</b> bài chưa nộp.</p><p><a class="btn" target="_blank" rel="noopener" data-ats="${ats}" style="margin:0 6px 6px 0" href="${FORM_URL}${enc}">📤 Nộp kết quả (${todo.length} bài)</a>${resub}</p></div>`;
  return `<div id="formbtns"><p>Còn <b>${todo.length}</b> bài chưa nộp. Mã kết quả của em dài (có bài làm câu mở) nên không điền sẵn vào biểu mẫu được. Em làm 3 bước:</p><ol><li>Bấm nút <b>“Sao chép mã và mở biểu mẫu”</b>: mã được sao chép tự động, biểu mẫu mở ra.</li><li>Ở biểu mẫu, bấm vào ô <b>Mã kết quả</b> rồi <b>Dán</b> (điện thoại: giữ ngón tay trên ô → Dán; máy tính: Ctrl+V).</li><li>Bấm <b>Gửi</b> ở cuối biểu mẫu.</li></ol><p><a class="btn" target="_blank" rel="noopener" data-ats="${ats}" data-copy="1" style="margin:0 6px 6px 0" href="${FORM_URL}">📋 Sao chép mã và mở biểu mẫu (${todo.length} bài)</a>${resub}</p><p id="fcmsg" style="color:var(--ok)"></p></div>`;
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-ats]');
  if (a) {
    const ats = a.dataset.ats.split(',');
    if (a.dataset.copy) { const code = makeCode(Store.d.tests.filter(t => ats.includes(String(t.at)))); copyNow(code); }
    Store.d.tests.forEach(t => { if (ats.includes(String(t.at))) t.sub = 1; }); Store.save();
    setTimeout(() => { const b = $('#formbtns'); if (b) b.outerHTML = formBtns(); const m = $('#fcmsg') || $('#formbtns p'); if (a.dataset.copy && m) m.insertAdjacentHTML('afterend', '<p style="color:var(--ok)">📋 Đã sao chép mã. Nếu biểu mẫu không dán được, em bấm “Sao chép mã” ở ô bên dưới rồi dán lại.</p>'); }, 400);
    return;
  }
  if (e.target.id === 'resub') { Store.d.tests.forEach(t => { delete t.sub; }); Store.save(); const b = $('#formbtns'); if (b) b.outerHTML = formBtns(); }
});
function codeBox() {
  if (!Store.d.tests.length) return '<p style="color:var(--mute)">Làm ít nhất một bài kiểm tra chương để tạo mã kết quả.</p>';
  const miss = !profDone() ? '<p style="color:#b45309">⚠ Em chưa điền đủ <b>thông tin học sinh</b>. <button class="btn sm" id="pfbtn2">📝 Điền thông tin</button> rồi quay lại lấy mã.</p>' : '';
  if (inApp()) return `${miss}<p id="sendst" style="font-weight:600">${sendStatus()}</p><p>Dự phòng: nếu thầy báo chưa nhận được kết quả, em sao chép mã dưới đây và gửi cho thầy (Zalo, email, …).</p><textarea class="code" readonly rows="3" id="mycode">${makeCode()}</textarea><p><button class="btn sm" id="cpy">📋 Sao chép mã</button> <span id="cpmsg" style="color:var(--ok)"></span></p>`;
  return `${miss}<p><b>Cách nộp kết quả cho thầy:</b> bấm nút bên dưới, biểu mẫu sẽ mở ra với mã của em đã điền sẵn, em chỉ cần bấm <b>Gửi</b> ở cuối biểu mẫu.</p>${formBtns()}<p>Nếu biểu mẫu không tự điền mã, em sao chép mã dưới đây, dán vào ô “Mã kết quả” của biểu mẫu (hoặc gửi cho thầy qua Zalo, email). Mã chứa thông tin học sinh và toàn bộ điểm kiểm tra của em.</p><textarea class="code" readonly rows="3" id="mycode">${makeCode()}</textarea><p><button class="btn sm" id="cpy">📋 Sao chép mã</button> <span id="cpmsg" style="color:var(--ok)"></span></p>`;
}
function wireCode(redo) {
  const pb = $('#pfbtn2'); if (pb) pb.onclick = () => profForm(redo || (() => route()));
  const b = $('#cpy'); if (!b) return; const ta = $('#mycode');
  ta.onclick = () => ta.select();
  b.onclick = () => { ta.select(); const ok = () => $('#cpmsg').textContent = 'Đã sao chép!'; try { navigator.clipboard.writeText(ta.value).then(ok, () => { try { document.execCommand('copy'); ok(); } catch (e) { $('#cpmsg').textContent = 'Hãy bấm vào ô mã rồi nhấn Ctrl+C.'; } }); } catch (e) { $('#cpmsg').textContent = 'Hãy bấm vào ô mã rồi nhấn Ctrl+C.'; } };
}
/* Tạo file .xlsx tối thiểu (không cần thư viện): rows là mảng 2 chiều, dòng đầu là tiêu đề. */
function makeXlsx(rows, sheetName) {
  const enc = new TextEncoder();
  const xe = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const isNum = v => /^-?\d+(,\d+)?$/.test(v) && !/^0\d/.test(v);
  const ncol = Math.max(...rows.map(r => r.length));
  const widths = Array.from({ length: ncol }, (_, j) => Math.min(60, Math.max(8, ...rows.slice(0, 60).map(r => String(r[j] || '').length + 2))));
  const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>' +
    rows.map((r, i) => `<row r="${i + 1}">` + r.map((v, j) => { v = String(v == null ? '' : v); if (v === '') return ''; const ref = col(j) + (i + 1); if (i > 0 && isNum(v)) return `<c r="${ref}"><v>${v.replace(',', '.')}</v></c>`; return `<c r="${ref}" t="inlineStr"${i === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xe(v)}</t></is></c>`; }).join('') + '</row>').join('') + '</sheetData></worksheet>';
  const files = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xe(sheetName || 'Dữ liệu')}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['xl/worksheets/sheet1.xml', sheet]
  ];
  const T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
  const crc = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const parts = [], cen = []; let off = 0;
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  files.forEach(([name, text]) => {
    const nb = enc.encode(name), data = enc.encode(text), c = crc(data);
    const lh = new Uint8Array([0x50, 0x4b, 3, 4, 20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0, ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), 0, 0]);
    parts.push(lh, nb, data);
    cen.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0, ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(off)]), nb);
    off += lh.length + nb.length + data.length;
  });
  const cl = cen.reduce((s, x) => s + x.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cl), ...u32(off), 0, 0]);
  return new Blob([...parts, ...cen, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function pageTeacher() {
  render(`<div class="crumb"><a href="#/">Trang chủ</a> › Dành cho giáo viên</div><h1>👩‍🏫 Thu thập điểm của học sinh</h1>
  <div class="card" id="srvbox" style="margin-bottom:16px;${inApp() ? '' : 'display:none'}"><h3 style="margin-top:0">☁ Kết quả từ tài khoản học sinh</h3><p>Mọi bài học sinh làm trong app được lưu tự động. Bấm nút để tải về, xem phân tích và tải Excel.</p><p><button class="btn" id="srv">☁ Tải kết quả của tất cả học sinh</button> <span id="srvmsg" style="color:var(--mute)"></span></p></div><div class="card"><ol><li>Học sinh làm bài kiểm tra chương, rồi vào <b>Kết quả của tôi</b> (hoặc cuối bài kiểm tra) để sao chép <b>mã kết quả</b> và gửi cho thầy/cô.</li><li>Dán các mã vào ô dưới (mỗi mã một dòng) rồi bấm “Đọc kết quả”.</li><li>Bấm “Sao chép bảng” và dán vào Excel/Google Sheets.</li></ol>
  <textarea class="code" id="tin" rows="7" placeholder="Dán mã kết quả của học sinh vào đây, mỗi mã một dòng…">${escH(LS.get('vl11_tcodes') || '')}</textarea>
  <p><label><input type="checkbox" id="best" checked> Chỉ giữ lần làm điểm cao nhất của mỗi học sinh ở mỗi chương</label></p>
  <p><button class="btn" id="rd">Đọc kết quả</button> <button class="btn ghost" id="cp" disabled>📋 Sao chép bảng</button> <button class="btn ghost" id="xl" disabled>⬇ Tải file Excel (.xlsx)</button> <span id="tmsg" style="color:var(--ok)"></span></p><p style="color:var(--mute);font-size:14px;margin:0">Các mã đã dán được lưu trên trình duyệt của máy này để lần sau chỉ cần dán thêm mã mới rồi bấm “Đọc kết quả”. <button class="btn ghost sm" id="clr">Xóa mã đã lưu</button></p></div><div id="tres"></div>`);
  let tsv = '';
  const show = (rows, bad) => {
    if ($('#best').checked) { const m = new Map(); rows.forEach(r => { const k = r.who + '|' + r.ch; if (!m.has(k) || m.get(k).sc < r.sc) m.set(k, r); }); rows = [...m.values()]; }
    rows.sort((a, b) => a.p[1].localeCompare(b.p[1], 'vi') || a.p[2].localeCompare(b.p[2]) || a.p[3].localeCompare(b.p[3], 'vi', { numeric: true }) || (+a.p[6] || 0) - (+b.p[6] || 0) || a.p[4].localeCompare(b.p[4], 'vi') || String(a.ch).localeCompare(String(b.ch), 'vi', { numeric: true }));
    const dt = t => new Date(t).toLocaleString('vi-VN');
    tsv = 'Tỉnh/TP\tTrường\tNăm học\tLớp\tSTT\tHọ và tên\tNgày sinh / SĐT\tChương/Chuyên đề\tĐiểm\tSố câu đúng\tTổng số câu\tThời gian làm (phút)\tThời điểm nộp\tCâu 1\tCâu 2\tCâu 3\tCâu 4\tCâu 5\tCâu 6\tCâu 7\tTC1 (%)\tTC2 (%)\tTC3 (%)\tTC4 (%)\tCâu mở 1 (nội dung)\tCâu mở 2 (nội dung)\tMã GV câu mở 1\tMã GV câu mở 2\n' + rows.map(r => [r.p[0], r.p[1], r.p[2], r.p[3], r.p[6], r.p[4], fmtDate(r.p[5]), cshort(r.ch), String(r.sc).replace('.', ','), r.r, r.q, String(r.m).replace('.', ','), dt(r.at), ...pisaRowCols(r)].join('\t')).join('\n');
    const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    $('#tres').innerHTML = `<div class="card" style="margin-top:16px"><p>Đọc được <b>${rows.length}</b> kết quả${bad ? ` · <span style="color:var(--bad)">${bad} mã không đọc được</span>` : ''}${rows.some(r => !r.ok) ? ' · <span style="color:var(--bad)">có mã bị chỉnh sửa (đánh dấu ⚠)</span>' : ''}.</p><table class="hist"><tr><th>Trường</th><th>Năm học</th><th>Lớp</th><th>STT</th><th>Họ và tên</th><th>Ngày sinh / SĐT</th><th>Chương / CĐ</th><th>Điểm</th><th>Đúng</th><th>Phút</th><th>Thời điểm</th><th></th></tr>${rows.map(r => `<tr><td>${esc(r.p[1])}<br><small>${esc(r.p[0])}</small></td><td>${esc(r.p[2])}</td><td>${esc(r.p[3])}</td><td>${esc(r.p[6])}</td><td>${esc(r.p[4])}</td><td>${esc(fmtDate(r.p[5]))}</td><td>${esc(cshort(r.ch))}</td><td><b>${esc(r.sc)}</b></td><td>${esc(r.r)}/${esc(r.q)}</td><td>${esc(r.m)}</td><td>${dt(r.at)}</td><td>${r.ok ? '' : '⚠'}</td></tr>`).join('')}</table></div>`;
    $('#tres').innerHTML += pisaAnalysis(rows);
    $('#cp').disabled = !rows.length; $('#xl').disabled = !rows.length;
  };
  $('#srv').onclick = () => { const m = $('#srvmsg'); if (!window.APP || !APP.isTeacher()) { m.textContent = 'Chỉ tài khoản giáo viên mới tải được.'; return; } m.textContent = 'Đang tải…'; APP.loadAll().then(rows => { m.textContent = 'Đã tải ' + rows.length + ' bài làm.'; show(rows, 0); }, e => { m.textContent = 'Không tải được: ' + (e && e.message || e); }); };
  $('#rd').onclick = () => {
    const lines = $('#tin').value.split(/\s+/).filter(Boolean); LS.set('vl11_tcodes', [...new Set(lines)].join('\n')); let rows = [], bad = 0, seen = new Set();
    lines.forEach(l => { const o = readCode(l); if (!o) { bad++; return; } const p = o.p || ['', '', '', o.c, o.n, '', '']; const who = p.join('|'); o.t.forEach(t => { const key = who + '|' + t[5]; if (seen.has(key)) return; seen.add(key); rows.push({ p, who, ch: t[0], sc: t[1], r: t[2], q: t[3], m: Math.round(t[4] / 60 * 10) / 10, at: t[5], ip: t[6] || null, ans: t[7] || null, ok: o.ok }); }); });
    show(rows, bad);
  };
  $('#xl').onclick = () => {
    try {
      const d = new Date(), pad = n => String(n).padStart(2, '0'), name = `ket-qua-hoc-sinh-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.xlsx`;
      const blob = makeXlsx(tsv.split('\n').map(l => l.split('\t')), 'Kết quả'), url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      $('#tmsg').textContent = 'Đã tạo file ' + name + '. Nếu trình duyệt không tải, dùng “Sao chép bảng” rồi dán vào Excel.';
    } catch (e) { $('#tmsg').textContent = 'Không tải được file, hãy dùng “Sao chép bảng” rồi dán vào Excel.'; }
  };
  $('#clr').onclick = () => askYN('Xóa các mã kết quả đã lưu trên trình duyệt này?', () => { LS.set('vl11_tcodes', ''); $('#tin').value = ''; $('#tmsg').textContent = 'Đã xóa mã đã lưu.'; });
  $('#cp').onclick = () => { const ok = () => $('#tmsg').textContent = 'Đã sao chép bảng!'; try { navigator.clipboard.writeText(tsv).then(ok, () => $('#tmsg').textContent = 'Không sao chép tự động được, hãy bôi đen bảng và nhấn Ctrl+C.'); } catch (e) { $('#tmsg').textContent = 'Không sao chép tự động được, hãy bôi đen bảng và nhấn Ctrl+C.'; } };
}

/* ---------- Trang chủ ---------- */
function pageHome() {
  const tot = allLessons().length, done = allLessons().filter(l => Store.d.done[l.id]).length;
  render(`
  <section class="hero"><div class="orb">⚛</div>
    <h1>Học Vật lí với thầy Phùng Nhật Anh</h1>
    ${en('Learn Physics with Mr. Phung Nhat Anh')}
    <p>Bài giảng ngắn gọn, ví dụ có hướng dẫn, thí nghiệm ảo, trò chơi và bài kiểm tra tính giờ cho Vật lí 11 (chương trình GDPT 2018), kèm 3 chuyên đề học tập.</p>
    <a class="btn white" href="#/ch/1">Bắt đầu học →</a> <a class="btn white" style="background:#ffffff33;color:#fff" href="#/lab">🔬 Vào phòng thí nghiệm</a>
  </section>
  <div class="grid g2" style="margin-top:20px">
    <div class="school"><img src="images/truong.jpg" alt="Trường THPT Nguyễn Hữu Huân" onerror="this.parentNode.classList.add('nophoto');this.remove()"><div class="cap">🏫 Phối cảnh Trường THPT Nguyễn Hữu Huân – TP. Hồ Chí Minh</div></div>
    <div class="card"><h2>Tiến độ của bạn</h2><div class="bar" style="--cc:var(--brand)"><i style="width:${done / tot * 100}%"></i></div><p>Đã hoàn thành <b>${done}/${tot}</b> bài học. ${Store.d.name ? 'Chào ' + Store.d.name + '!' : ''}</p>
    ${profCard()}<a class="btn ghost sm" href="#/progress">Xem kết quả của tôi</a></div>
  </div>
  <div class="sec-title"><h2>📚 Các chương học</h2></div>
  <div class="grid g3">${CH.filter(c => c.kind !== 'cd').map(chCard).join('')}
</div>
  <div class="sec-title"><h2>🧩 Chuyên đề học tập</h2></div>
  <div class="grid g3">${CH.filter(c => c.kind === 'cd').map(chCard).join('')}</div>
  <div class="sec-title"><h2>📝 Ôn tập & đề kiểm tra</h2></div>
  <div class="grid g3"><a class="card lab-card" href="#/exams"><span class="ic">📝</span><b>Đề ôn tập cuối học kì I</b><span style="color:var(--mute);font-size:14px">${EXAMS.length} đề làm trực tuyến, có tính giờ, chấm tự động và lời giải chi tiết.</span></a><a class="card lab-card" href="#/exams"><span class="ic">📥</span><b>Tài liệu tải về</b><span style="color:var(--mute);font-size:14px">Đề bản in (PDF), 8 đề kiểm tra thường xuyên kèm hướng dẫn tự sửa bài.</span></a><a class="card lab-card" href="#/exams"><span class="ic">⭐</span><b>Bài tóm tắt bằng AI tiêu biểu</b><span style="color:var(--mute);font-size:14px">8 bài tóm tắt điểm cao của học sinh để tham khảo cách học.</span></a></div>
  <div class="sec-title"><h2>🌏 Đánh giá theo hướng PISA</h2></div>
  <div class="grid g3"><a class="card lab-card" href="#/pisa"><span class="ic">🌏</span><b>${PISA.length} bài kiểm tra PISA</b><span style="color:var(--mute);font-size:14px">Mỗi bài học một tình huống thực tế, 4 câu hỏi, thang điểm 10, có rubric tự đánh giá.</span></a><a class="card lab-card" href="#/pisacd"><span class="ic">📘</span><b>Chuyên đề cho giáo viên</b><span style="color:var(--mute);font-size:14px">Nguyên tắc, kỹ thuật và ví dụ vận dụng PISA trong đánh giá Vật lí 11 (có bản PDF).</span></a></div>
  <div class="sec-title"><h2>🎮 Vui mà học</h2></div>
  <div class="grid g3">${Object.entries(GAMES).filter(([k, g]) => !g.lesson).map(([k, g]) => `<a class="card lab-card" href="#/games/${k}"><span class="ic">${g.icon}</span><b>${g.title}</b><span style="color:var(--mute);font-size:14px">${g.desc}</span>${gameEn(k)}</a>`).join('')}<a class="card lab-card" href="#/games"><span class="ic">🧩</span><b>${Object.values(GAMES).filter(g => g.lesson).length} game mô phỏng theo bài</b><span style="color:var(--mute);font-size:14px">Mỗi bài một game giải đố vật lí nhiều màn: con lắc, sóng, điện tích, mạch điện… Thu thập sao!</span></a></div>`);
  const pb = $('#pfbtn'); if (pb) pb.onclick = () => profForm(pageHome);
}

/* ---------- Tải dữ liệu chương, bài học & bài kiểm tra từ Backend API (JSON phía server) ---------- */
let chaptersReady = false;
const chapterContentCache = new Map();
const publicTestCache = new Map();
let unlockStatusCache = { classId: null, byCode: new Map(), loaded: false };

function getChapterUnlock(chapterCode) {
  if (!unlockStatusCache.loaded) return null;
  return unlockStatusCache.byCode.get(chapterCode) || null;
}

function formatMissingLine(m) {
  const passStr = String(m.passScore).replace('.', ',');
  const curStr = (m.bestScore !== null && m.bestScore !== undefined)
    ? ` (hiện tại: ${String(m.bestScore).replace('.', ',')} điểm)`
    : ' (chưa làm)';
  return `${m.title} – cần ≥ ${passStr} điểm${curStr}`;
}

function renderChapterLockedView(c, lockInfo) {
  const blockingTitle = (lockInfo && lockInfo.blockingChapterTitle) || 'chương trước';
  const blockingCode = lockInfo && lockInfo.blockingChapterCode;
  const blockingCh = blockingCode ? CH.find(x => x.code === blockingCode) : null;
  const missing = (lockInfo && (lockInfo.blockingMissingTests || lockInfo.missingTests)) || [];
  const listHtml = missing.length
    ? `<ul class="locked-list">${missing.map(m => `<li>${escH(formatMissingLine(m))}</li>`).join('')}</ul>`
    : `<p style="color:var(--mute)">Em hãy hoàn thành các bài bắt buộc ở <b>${escH(blockingTitle)}</b> để mở khóa chương này.</p>`;
  const backBtn = blockingCh
    ? `<a class="btn" href="#/ch/${blockingCh.id}">← Về ${escH(blockingTitle)}</a>`
    : '';
  render(`<div class="crumb"><a href="#/">Trang chủ</a> › ${cname(c)}</div>
  <div class="card locked-box">
    <div class="lk-ic">🔒</div>
    <h2>${cname(c)}: ${escH(c.title)} chưa mở khóa</h2>
    <p style="color:var(--mute);margin:4px 0 0">Cần hoàn thành <b>${escH(blockingTitle)}</b> trước khi học chương này:</p>
    ${listHtml}
    <div class="locked-actions">${backBtn}<a class="btn ghost" href="#/">Về trang chủ</a></div>
  </div>`);
}

async function fetchApiJson(path, options) {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      ...(options && options.body ? { 'Content-Type': 'application/json' } : {}),
      ...((options && options.headers) || {})
    },
    ...(options || {})
  });
  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Lỗi máy chủ (HTTP ${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function loadUnlockStatus(force) {
  const classId = await getActiveClassId();
  if (!classId) {
    unlockStatusCache = { classId: null, byCode: new Map(), loaded: false };
    return null;
  }
  if (!force && unlockStatusCache.loaded && unlockStatusCache.classId === classId) {
    return unlockStatusCache.byCode;
  }
  try {
    const data = await fetchApiJson(`/api/classes/${encodeURIComponent(classId)}/unlock-status`);
    const byCode = new Map();
    if (data && Array.isArray(data.chapters)) {
      data.chapters.forEach(item => byCode.set(item.chapterCode, item));
    }
    unlockStatusCache = { classId, byCode, loaded: true };
    return byCode;
  } catch (_) {
    return null;
  }
}

function syncStudentNavVisibility() {
  const navTasks = document.getElementById('navTasks');
  if (!navTasks) return;
  const user = window.VL11Auth && typeof window.VL11Auth.getUser === 'function'
    ? window.VL11Auth.getUser()
    : null;
  const hide = Boolean(user && (user.role === 'admin' || user.role === 'teacher'));
  navTasks.style.display = hide ? 'none' : '';
}

window.addEventListener('vl11:auth-changed', () => {
  activeClassCache = { userId: null, classId: null, classes: [], loaded: false };
  unlockStatusCache = { classId: null, byCode: new Map(), loaded: false };
  chapterContentCache.clear();
  syncStudentNavVisibility();
  if (!chaptersReady) return;
  loadUnlockStatus(true).then(() => {
    if (!timerHandle) route();
  });
});

async function loadChapters() {
  if (chaptersReady && CH.length) return CH;
  const data = await fetchApiJson('/api/chapters');
  const list = (data && Array.isArray(data.chapters)) ? data.chapters : [];
  const mapped = list.map(c => ({
    id: c.id,
    code: c.code,
    kind: c.kind === 'topic' ? 'cd' : undefined,
    rn: c.romanNumeral || undefined,
    color: c.color,
    icon: c.icon,
    title: c.title.vi,
    en: c.title.en || '',
    desc: c.description.vi,
    chapterTestCode: c.chapterTestCode,
    test: {
      time: Math.round(((c.chapterTestMeta && c.chapterTestMeta.timeLimitSec) || 720) / 60),
      count: (c.chapterTestMeta && c.chapterTestMeta.questionCount) || 0,
      qs: []
    },
    lessons: (c.lessons || []).map(l => ({
      id: l.id,
      no: l.displayNo || undefined,
      title: l.title.vi,
      sim: l.simKey,
      quizTestCode: l.quizTestCode,
      en: { title: (l.title && l.title.en) || '' }
    }))
  }));
  CH.splice(0, CH.length, ...mapped);
  chaptersReady = true;
  return CH;
}

async function ensureChapterContent(chapterCode) {
  if (chapterContentCache.has(chapterCode)) return chapterContentCache.get(chapterCode);
  const classId = await getActiveClassId();
  const url = classId
    ? `/api/classes/${encodeURIComponent(classId)}/chapters/${encodeURIComponent(chapterCode)}/content`
    : `/api/chapters/${encodeURIComponent(chapterCode)}/content`;
  const data = await fetchApiJson(url);
  const chapter = data && data.chapter;
  if (!chapter) throw new Error('Không tải được nội dung chương học.');
  chapterContentCache.set(chapterCode, chapter);
  return chapter;
}

async function loadPublicTest(testCode) {
  if (publicTestCache.has(testCode)) return publicTestCache.get(testCode);
  const data = await fetchApiJson(`/api/tests/${encodeURIComponent(testCode)}`);
  const test = data && data.test;
  if (!test) throw new Error('Không tải được đề kiểm tra.');
  publicTestCache.set(testCode, test);
  return test;
}

async function checkTestAnswers(testCode, answersMap) {
  return fetchApiJson(`/api/tests/${encodeURIComponent(testCode)}/check`, {
    method: 'POST',
    body: JSON.stringify({ answers: answersMap })
  });
}

function renderLoading(label) {
  render(`<div class="card" style="text-align:center;padding:36px 20px;color:var(--mute)">⏳ ${escH(label || 'Đang tải dữ liệu…')}</div>`);
}

/* ---------- Trang chương ---------- */
function pageChapter(id) {
  const c = CH.find(x => x.id === id); if (!c) return pageHome();
  const st = getChapterUnlock(c.code);
  if (st && !st.unlocked) return renderChapterLockedView(c, st);
  const last = Store.d.tests.filter(t => t.ch === id).slice(-1)[0];
  render(`<div class="crumb"><a href="#/">Trang chủ</a> › ${cname(c)}</div>
  <div class="lhead" style="--cc:${c.color}"><h1>${c.icon} ${cname(c)}. ${c.title}</h1>${bi() ? `<p><i>${c.en}</i></p>` : ''}<p>${c.desc}</p></div>
  <div class="sec-title"><h2>Các bài học</h2></div>
  <ul class="lesson-list" style="--cc:${c.color}">${c.lessons.map(l => `<li><a href="#/lesson/${l.id}"><span class="n">${c.kind === 'cd' ? l.no : l.id}</span><span class="t">${l.title}${bi() ? ` <span class="en t-en">– ${l.en.title}</span>` : ''}</span><span class="st ${Store.d.done[l.id] ? 'done' : ''}">${Store.d.done[l.id] ? '✓ Đã học' : (Store.d.quiz[l.id] !== undefined ? 'Quiz ' + Store.d.quiz[l.id] + '/5' : '')}</span></a></li>`).join('')}</ul>
  <div class="sec-title"><h2>📝 Bài kiểm tra ${c.kind === 'cd' ? 'chuyên đề' : 'chương'}</h2></div>
  <div class="card"><p>${c.test.count} câu trắc nghiệm · ${c.test.time} phút · tự động nộp khi hết giờ · xem điểm sau khi nộp, đáp án chi tiết được gửi về email và lưu trong Danh sách bài tập.</p>${last ? `<p>Lần gần nhất: <b>${last.score}/10</b> (${last.right}/${last.n} câu)</p>` : ''}<a class="btn" href="#/test/${c.id}">Bắt đầu làm bài</a></div>`);
}

function prepQ(q) {
  const opts = q.options || [];
  const shuffled = shuffle(opts);
  return {
    code: q.code,
    q: q.prompt.vi,
    o: shuffled.map(x => x.vi),
    origIdx: shuffled.map(x => x.index),
    en: q.prompt.en ? {
      q: q.prompt.en,
      o: shuffled.map(x => x.en || '')
    } : null
  };
}
const enQ = q => q.en ? `<div class="en2">${q.en.q}</div>` : '';
const enO = (q, j) => (q.en && q.en.o[j]) ? `<span class="en2">${q.en.o[j]}</span>` : '';
/* ---------- Lưu đáp án xem lại cho học sinh tự do (chỉ sau khi submit) ---------- */
const FREE_REVIEW_PREFIX = 'vl11_free_review_';
function saveFreeReview(testCode, payload) {
  try { localStorage.setItem(FREE_REVIEW_PREFIX + testCode, JSON.stringify(payload)); } catch (_) {}
}
function readFreeReview(testCode) {
  try {
    const raw = localStorage.getItem(FREE_REVIEW_PREFIX + testCode);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

/* ---------- Bài học ---------- */
function quizWidget(box, testCode, qs, onDone, opts) {
  const sq = qs.map(prepQ);
  const selected = new Array(sq.length).fill(-1);
  let submitted = false;
  const chapterCode = opts && opts.chapterCode;
  const quizTitle = (opts && opts.title) || 'Kiểm tra nhanh';

  box.innerHTML = sq.map((q, i) => `<div class="quiz-q" data-i="${i}"><div class="qt">Câu ${i + 1}. ${q.q}${enQ(q)}</div><div class="opts">${q.o.map((o, j) => `<button type="button" class="opt" data-j="${j}"><span class="k">${'ABCD'[j]}.</span><span>${o}${enO(q, j)}</span></button>`).join('')}</div></div>`).join('') +
    `<div id="qres"></div>`;

  const paintBar = () => {
    const doneCnt = selected.filter(x => x >= 0).length;
    const incomplete = doneCnt < sq.length;
    $('#qres', box).innerHTML = `<div class="quiz-bar"><span style="font-size:13.5px;color:var(--mute)">Đã chọn <b>${doneCnt}/${sq.length}</b> câu · Hoàn thành tất cả các câu để nộp bài và xem kết quả đúng/sai ở mục <b>Danh sách bài tập</b>.</span><button type="button" class="btn sm" id="qSub" ${incomplete ? 'disabled' : ''}>Nộp bài kiểm tra nhanh</button></div>`;
    $('#qSub', box).onclick = () => {
      if (submitted || selected.includes(-1)) return;
      submitQuiz();
    };
  };

  const submitQuiz = async () => {
    if (submitted) return;
    submitted = true;
    $$('.opt', box).forEach(x => x.disabled = true);
    const subBtn = $('#qSub', box);
    if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Đang chấm bài…'; }

    const answersMap = {};
    sq.forEach((q, i) => {
      if (selected[i] >= 0) answersMap[q.code] = q.origIdx[selected[i]];
    });

    try {
      const classId = chapterCode ? await getActiveClassId() : null;
      let score, rightCount, totalCount, passScore, passed, chapterCompleted = false, mailSent = false;

      if (classId && chapterCode) {
        const res = await fetchApiJson('/api/attempts/quick-submit', {
          method: 'POST',
          body: JSON.stringify({ classId, chapterCode, testCode, answers: answersMap })
        });
        score = res.score;
        rightCount = res.rightCount;
        totalCount = res.totalCount;
        passScore = res.passScore;
        passed = res.passed;
        chapterCompleted = Boolean(res.chapterCompleted);
        mailSent = true;
        await loadUnlockStatus(true);
      } else {
        const graded = await checkTestAnswers(testCode, answersMap);
        score = graded.score;
        rightCount = graded.rightCount;
        totalCount = graded.totalCount;
        const byCode = new Map((graded.results || []).map(r => [r.code, r]));
        saveFreeReview(testCode, {
          testCode,
          title: quizTitle,
          attempt: {
            score,
            rightCount,
            totalCount,
            submittedAt: new Date().toISOString()
          },
          questions: sq.map((q, i) => {
            const r = byCode.get(q.code) || {};
            return {
              code: q.code,
              prompt: { vi: q.q, en: q.en ? q.en.q : null },
              options: q.o.map((vi, j) => ({ index: q.origIdx[j], vi, en: q.en ? q.en.o[j] : null })),
              selectedIndex: selected[i] >= 0 ? q.origIdx[selected[i]] : null,
              isCorrect: Boolean(r.isCorrect)
            };
          })
        });
      }

      Music.beep(rightCount >= Math.ceil(totalCount / 2));
      const scoreStr = String(score).replace('.', ',');
      const passLine = typeof passScore === 'number'
        ? ` · Chỉ tiêu: ≥ ${String(passScore).replace('.', ',')} (${passed ? 'Đạt ✅' : 'Chưa đạt'})`
        : '';
      const mailNote = mailSent
        ? (chapterCompleted
            ? '🎉 Em đã đạt điều kiện qua chương! Kết quả chi tiết (câu đúng/sai) đã được <b>gửi về email của em</b> và mở trong trang <b>Danh sách bài tập</b>.'
            : 'Điểm số đã được gửi về email của em. 🔒 <b>Chi tiết từng câu đúng/sai đang được khóa</b> và sẽ tự động mở sau khi em đạt đủ điều kiện tối thiểu để qua chương này.')
        : 'Kết quả chi tiết (câu đúng/sai) đã được mở trong trang <b>Danh sách bài tập</b> (bấm <i>Xem kết quả</i>).';
      const ctaLabel = (mailSent && !chapterCompleted)
        ? '📋 Về Danh sách bài tập'
        : '📋 Xem kết quả ở Danh sách bài tập';

      $('#qres', box).innerHTML = `<div class="submit-summary">
        <div class="score"><span class="big">${rightCount}/${totalCount}</span><div><b>Điểm: ${scoreStr}/10${passLine}</b><br><span style="font-size:13px;color:var(--mute)">Đã nộp bài kiểm tra nhanh thành công.</span></div></div>
        <div class="submit-notice">📩 ${mailNote}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn sm" href="#/tasks">${ctaLabel}</a>
          <button type="button" class="btn ghost sm" id="retry">Làm lại</button>
        </div>
      </div>`;
      $('#retry', box).onclick = () => quizWidget(box, testCode, qs, onDone, opts);
      onDone(rightCount);
    } catch (err) {
      submitted = false;
      $$('.opt', box).forEach(x => x.disabled = false);
      paintBar();
      alert('Không thể nộp bài: ' + ((err && err.message) || err));
    }
  };

  $$('.quiz-q', box).forEach((qq, i) => $$('.opt', qq).forEach(b => b.onclick = () => {
    if (submitted) return;
    selected[i] = +b.dataset.j;
    $$('.opt', qq).forEach((x, idx) => x.classList.toggle('sel', idx === selected[i]));
    paintBar();
  }));

  paintBar();
}
function lessonGames(id, slidesUrl) {
  const gs = Object.entries(GAMES).filter(([k, g]) => g.lesson === id);
  const href = slidesUrl || (LECT[id] ? `https://phungnhatanh.github.io/vatli11/${LECT[id]}` : '');
  if (!gs.length && !href) return '';
  return `<section class="sec card" id="sg"><h2>🎮 Chơi mà học</h2>${gs.map(([k, g]) => `<a class="gk-lesson" href="#/games/${k}"><span class="ic">${g.icon}</span><span><b>${g.title}</b><br><span style="color:var(--mute)">${g.desc}</span>${gameEn(k)}</span><span class="chip">⭐ ${Store.d.games[k] || 0}/${g.levels.length * 3}</span></a>`).join('')}
  ${href ? `<a class="gk-lesson" href="${escH(href)}" target="_blank" rel="noopener"><span class="ic">📥</span><span><b>Bài giảng song ngữ Việt – Anh (PowerPoint)</b><br><span style="color:var(--mute)">Có nút <b>Listen</b> đọc tiếng Anh chuẩn Mỹ trên từng slide, công thức Equation, ví dụ, đề kiểm tra.</span><span class="en2">Bilingual slides with an English audio button on each slide.</span></span><span class="chip">PPTX</span></a>` : ''}</section>`;
}
async function pageLesson(id) {
  const baseLesson = findLesson(id); if (!baseLesson) return pageHome();
  const c = baseLesson.ch;
  const st = getChapterUnlock(c.code);
  if (st && !st.unlocked) return renderChapterLockedView(c, st);
  const reqHash = location.hash;
  if (!chapterContentCache.has(c.code)) renderLoading('Đang tải nội dung bài học…');
  let chapterData, quizTest;
  try {
    [chapterData, quizTest] = await Promise.all([
      ensureChapterContent(c.code),
      loadPublicTest(baseLesson.quizTestCode)
    ]);
  } catch (err) {
    if (location.hash !== reqHash) return;
    if (err && err.data && err.data.code === 'CHAPTER_LOCKED') {
      return renderChapterLockedView(c, err.data);
    }
    render(`<div class="card"><h2>Không tải được bài học</h2><p style="color:var(--bad)">${escH((err && err.message) || err)}</p><a class="btn ghost" href="#/ch/${c.id}">← Về chương</a></div>`);
    return;
  }
  if (location.hash !== reqHash) return;
  const L = chapterData.lessons.find(x => x.id === id);
  if (!L) return pageHome();
  const all = allLessons(), i = all.findIndex(x => x.id === id), prev = all[i - 1], next = all[i + 1], sim = SIMS[L.simKey];
  const noLabel = c.kind === 'cd' ? L.displayNo : L.id;
  render(`<div class="crumb"><a href="#/">Trang chủ</a> › <a href="#/ch/${c.id}">${cname(c)}. ${c.title}</a> › Bài ${noLabel}</div>
  <div class="lhead" style="--cc:${c.color}"><h1>Bài ${noLabel}. ${L.title.vi}</h1>${en(L.title.en || '')}<p><b>Mục tiêu:</b> ${L.goal.vi}</p></div>
  <div class="tabs"><a href="#" data-s="s1">📖 Kiến thức</a><a href="#" data-s="s2">🔬 Thí nghiệm</a>${VIDEOS[id] ? '<a href="#" data-s="sv">🎬 Video</a>' : ''}<a href="#" data-s="sg">🎮 Game</a><a href="#" data-s="s3">✍ Ví dụ</a><a href="#" data-s="s4">❓ Kiểm tra nhanh</a></div>
  <section class="sec card" id="s1"><h2>📖 Kiến thức cần nhớ</h2>${L.knowledgeHtml.vi}
    <div class="vocab">${L.knowledgeHtml.en ? `<h3>🇬🇧 Key knowledge in English</h3>${L.knowledgeHtml.en}` : ''}${L.summaryEn ? `<h3>🇬🇧 English summary</h3><p class="en" style="display:block;font-style:normal;color:var(--ink)">${L.summaryEn}</p>` : ''}${L.vocab.length ? `<table class="t"><tr><th>Tiếng Việt</th><th>English</th></tr>${L.vocab.map(v => `<tr><td>${v.vi}</td><td><b>${v.en}</b></td></tr>`).join('')}</table>` : ''}</div></section>
  ${aiBlock(id)}
  <section class="sec" id="s2"><h2>🔬 Thí nghiệm ảo: ${sim.title}</h2>${simEn(L.simKey)}<div id="simbox"></div>${phetBlock(L.simKey)}</section>
  ${videoBlock(id)}
  ${lessonGames(id, L.slidesUrl)}
  <section class="sec" id="s3"><h2>✍ Ví dụ có hướng dẫn</h2><p style="color:var(--mute)">Tự suy nghĩ trước, sau đó bấm <b>Gợi ý</b>, cuối cùng mới xem <b>Lời giải</b>.</p>
    ${L.examples.map((e, k) => `<div class="ex"><div class="ex-q"><b>Ví dụ ${k + 1}.</b> ${e.question.vi}${e.question.en ? `<div class="en2">${e.question.en}</div>` : ''}</div><div class="ex-btns"><button class="btn sm ghost" data-t="h">💡 Gợi ý</button><button class="btn sm" data-t="s">✔ Lời giải</button></div><div class="ex-body" data-b="h"><h4>Gợi ý</h4>${e.hint.vi}${e.hint.en ? `<div class="en2"><b>Hint:</b> ${e.hint.en}</div>` : ''}</div><div class="ex-body" data-b="s"><h4>Lời giải</h4>${e.solution.vi}${e.solution.en ? `<div class="en2"><b>Solution:</b> ${e.solution.en}</div>` : ''}</div></div>`).join('')}</section>
  <section class="sec" id="s4"><h2>❓ Kiểm tra nhanh (${quizTest.questions.length} câu)</h2><div id="quizbox"></div></section>
  ${pisaLink(id)}
  <div class="pager">${prev ? `<a class="btn ghost" href="#/lesson/${prev.id}">← Bài ${lno(prev)}</a>` : '<span></span>'}<button class="btn" id="markdone">${Store.d.done[id] ? '✓ Đã hoàn thành bài' : 'Đánh dấu đã học xong'}</button>${next ? `<a class="btn ghost" href="#/lesson/${next.id}">Bài ${lno(next)} →</a>` : `<a class="btn ghost" href="#/test/${c.id}">Làm bài kiểm tra chương →</a>`}</div>`);
  sim.build($('#simbox'));
  $$('.ex', app).forEach(ex => ex.onclick = e => { const t = e.target.dataset.t; if (!t) return; $$('.ex-body', ex).forEach(b => b.classList.toggle('open', b.dataset.b === t ? !b.classList.contains('open') : (t === 's' ? b.classList.contains('open') : false))); });
  quizWidget($('#quizbox'), L.quizTestCode, quizTest.questions, r => { Store.d.quiz[id] = Math.max(Store.d.quiz[id] || 0, r); if (r >= 4) Store.d.done[id] = true; Store.save(); const m = $('#markdone'); if (Store.d.done[id]) m.textContent = '✓ Đã hoàn thành bài'; }, { chapterCode: c.code, title: (quizTest.title && quizTest.title.vi) || `Kiểm tra nhanh Bài ${noLabel}` });
  $('#markdone').onclick = () => { Store.d.done[id] = true; Store.save(); $('#markdone').textContent = '✓ Đã hoàn thành bài'; };
  $$('.tabs a', app).forEach(a => a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.s).scrollIntoView({ behavior: 'smooth' }); });
  try {
    if (sessionStorage.getItem('vl11_scroll_to') === 's4') {
      sessionStorage.removeItem('vl11_scroll_to');
      setTimeout(() => { const el = document.getElementById('s4'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }, 60);
    }
  } catch (_) {}
}

/* ---------- Lưu nháp 2 lớp, Resume & Chấm điểm máy chủ (Solution 02) ---------- */
const DRAFT_PREFIX = 'vl11_draft_';
let activeClassCache = { userId: null, classId: null, classes: [], loaded: false };
let selectedStudentClassId = null;
let taskFilter = 'all';

function draftKey(testCode) { return DRAFT_PREFIX + testCode; }
function readLocalDraft(testCode) {
  try {
    const raw = localStorage.getItem(draftKey(testCode));
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}
function writeLocalDraft(testCode, payload) {
  try {
    localStorage.setItem(draftKey(testCode), JSON.stringify(payload));
  } catch (_) {}
}
function clearLocalDraft(testCode) {
  try {
    localStorage.removeItem(draftKey(testCode));
  } catch (_) {}
}

async function loadMyClassesList() {
  const user = window.VL11Auth && typeof window.VL11Auth.getUser === 'function'
    ? window.VL11Auth.getUser()
    : null;
  if (!user) return [];
  if (activeClassCache.loaded && activeClassCache.userId === user.id) {
    return activeClassCache.classes || [];
  }
  try {
    const data = await fetchApiJson('/api/attempts/my-classes');
    const classes = data && Array.isArray(data.classes) ? data.classes : [];
    const chosenId = (selectedStudentClassId && classes.some(c => c.id === selectedStudentClassId))
      ? selectedStudentClassId
      : (classes[0] ? classes[0].id : null);
    activeClassCache = { userId: user.id, classId: chosenId, classes, loaded: true };
    return classes;
  } catch (_) {
    return [];
  }
}

async function getActiveClassId() {
  const classes = await loadMyClassesList();
  if (!classes.length) return null;
  if (selectedStudentClassId && classes.some(c => c.id === selectedStudentClassId)) {
    return selectedStudentClassId;
  }
  return classes[0].id;
}

async function getStudentManagedClasses() {
  const user = window.VL11Auth && typeof window.VL11Auth.getUser === 'function'
    ? window.VL11Auth.getUser()
    : null;
  if (!user || user.role !== 'student') return [];
  return loadMyClassesList();
}

function renderTestResultView(c, opts) {
  const { auto, score, right, n, used, passScore, passed, chapterCompleted, newlyUnlockedChapter, isServerMode } = opts;
  const scoreText = String(score).replace('.', ',');
  const passBadge = typeof passScore === 'number'
    ? ` · Ngưỡng đạt: ${String(passScore).replace('.', ',')} (${passed ? 'Đạt ✅' : 'Chưa đạt'})`
    : '';
  const unlockBanner = newlyUnlockedChapter
    ? `<div class="unlock-banner"><span>🎉 <b>Chúc mừng!</b> Em đã mở khóa <b>${escH(cname(newlyUnlockedChapter))}: ${escH(newlyUnlockedChapter.title)}</b>.</span><a class="btn sm" href="#/ch/${newlyUnlockedChapter.id}">Học ngay →</a></div>`
    : '';
  const noticeMsg = isServerMode
    ? (chapterCompleted
        ? '🎉 Em đã đạt điều kiện qua chương! Kết quả chi tiết (câu đúng/sai) đã được <b>gửi về email của em</b> và mở trong mục <b>Danh sách bài tập</b> (bấm <i>Xem kết quả</i>).'
        : 'Điểm số đã được gửi về email của em. 🔒 <b>Chi tiết từng câu đúng/sai đang được khóa</b> và sẽ tự động mở sau khi em đạt đủ điều kiện tối thiểu để qua chương này.')
    : 'Kết quả chi tiết (câu đúng/sai) đã được mở trong mục <b>Danh sách bài tập</b> (bấm <i>Xem kết quả</i>).';
  const ctaLabel = (isServerMode && !chapterCompleted)
    ? '📋 Về Danh sách bài tập'
    : '📋 Xem kết quả ở Danh sách bài tập';
  const legacyCodeSection = isServerMode ? '' : `<div class="card" style="margin:16px 0"><h3>📤 Gửi kết quả cho thầy</h3>${codeBox()}</div>`;
  render(`<div class="lhead" style="--cc:${c.color}"><h1>${auto ? '⏰ Hết giờ (tự nộp)! ' : ''}Kết quả: ${scoreText}/10</h1><p>Đúng ${right}/${n} câu · Thời gian làm bài ${Math.floor(used / 60)} phút ${used % 60} giây${passBadge}${Store.d.name ? ' · ' + escH(Store.d.name) : ''}</p></div>
  ${unlockBanner}
  <div class="card" style="margin:16px 0">
    <h3 style="margin-top:0">Đã ghi nhận kết quả bài làm</h3>
    <div class="submit-notice">📩 ${noticeMsg}</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <a class="btn" href="#/tasks">${ctaLabel}</a>
      <a class="btn ghost" href="#/ch/${c.id}">← Về chương</a>
      <button class="btn ghost" onclick="go('/test/${c.id}')">Làm lại</button>
    </div>
  </div>
  ${legacyCodeSection}`);
  if (!isServerMode) wireCode();
  Music.beep(score >= 5);
}

function buildAnswersMapFromArray(qs, A) {
  const map = {};
  qs.forEach((q, i) => {
    if (A[i] >= 0) map[q.code] = q.origIdx[A[i]];
  });
  return map;
}

function arrayFromAnswersMap(qs, answersMap) {
  return qs.map(q => {
    if (!answersMap || !Object.prototype.hasOwnProperty.call(answersMap, q.code)) return -1;
    return q.origIdx.indexOf(answersMap[q.code]);
  });
}

function prepServerQ(q) {
  const opts = q.options || [];
  return {
    code: q.code,
    q: q.prompt.vi,
    o: opts.map(x => x.vi),
    origIdx: opts.map(x => x.index),
    en: q.prompt.en ? {
      q: q.prompt.en,
      o: opts.map(x => x.en || '')
    } : null
  };
}

/* ---------- Bài kiểm tra chương ---------- */
function pageTest(id) {
  const c = CH.find(x => x.id === id); if (!c) return pageHome();
  const st = getChapterUnlock(c.code);
  if (st && !st.unlocked) return renderChapterLockedView(c, st);
  const hist = Store.d.tests.filter(t => t.ch === id).slice(-5).reverse();
  const draft = readLocalDraft(c.chapterTestCode);
  const hasActiveDraft = draft && Array.isArray(draft.qs) && draft.deadlineMs && Date.now() < draft.deadlineMs;
  const draftAnsCount = hasActiveDraft ? Object.keys(draft.answers || {}).length : 0;
  const draftRemSec = hasActiveDraft ? Math.max(0, Math.ceil((draft.deadlineMs - Date.now()) / 1000)) : 0;
  const draftBanner = hasActiveDraft
    ? `<div class="note tip" style="margin:12px 0"><b>💾 Em có bài làm đang dở</b> (${draftAnsCount}/${draft.qs.length} câu đã chọn · còn khoảng ${Math.floor(draftRemSec / 60)} phút ${draftRemSec % 60} giây). Bấm nút bên dưới để tiếp tục ngay.</div>`
    : '';
  render(`<div class="crumb"><a href="#/">Trang chủ</a> › <a href="#/ch/${id}">${cname(c)}</a> › Kiểm tra</div>
  <div class="lhead" style="--cc:${c.color}"><h1>📝 Kiểm tra ${cname(c)}. ${c.title}</h1><p>${c.test.count} câu · ${c.test.time} phút · tự động lưu nháp & chấm điểm trên máy chủ</p></div>
  <div class="card" style="margin-top:18px"><h3>Lưu ý</h3><ul><li>Đồng hồ đếm ngược bắt đầu khi em bấm “Bắt đầu”. Hết giờ hệ thống tự nộp bài.</li><li>Tiến độ được <b>tự động lưu nháp</b> (chuyển tab hay tải lại trang vẫn không mất câu đã chọn).</li><li>Cần hoàn thành tất cả các câu trước khi nộp bài; kết quả <b>đúng/sai từng câu</b> xem ở trang <b>Danh sách bài tập</b> sau khi hoàn thành.</li></ul>${draftBanner}<button class="btn" id="go">${hasActiveDraft ? '▶ Tiếp tục bài đang làm' : '▶ Bắt đầu làm bài'}</button></div>
  ${hist.length ? `<div class="card" style="margin-top:16px"><h3>Các lần làm gần đây</h3><table class="hist"><tr><th>Thời điểm</th><th>Điểm</th><th>Đúng</th></tr>${hist.map(h => `<tr><td>${new Date(h.at).toLocaleString('vi-VN')}</td><td><b>${h.score}</b></td><td>${h.right}/${h.n}</td></tr>`).join('')}</table></div>` : ''}`);
  $('#go').onclick = () => { if (profDone()) runTest(c); else profForm(() => runTest(c)); };
}

async function runTest(c) {
  cleanupActiveTest();
  renderLoading('Đang khởi tạo bài kiểm tra…');

  const classId = await getActiveClassId();
  const localDraft = readLocalDraft(c.chapterTestCode);

  let mode = 'local'; // 'server' | 'local'
  let attemptId = null;
  let qs = [];
  let A = [];
  let cur = 0;
  let total = c.test.time * 60;
  let deadlineMs = Date.now() + total * 1000;
  let needsInitialSync = false;

  if (classId) {
    try {
      const started = await fetchApiJson('/api/attempts/start', {
        method: 'POST',
        body: JSON.stringify({
          classId,
          chapterCode: c.code,
          testCode: c.chapterTestCode
        })
      });

      if (started.mode === 'auto_submitted') {
        clearLocalDraft(c.chapterTestCode);
        Store.d.tests.push({ ch: c.id, score: started.score, right: started.rightCount, n: started.totalCount, at: Date.now(), used: started.durationSec || 0 });
        Store.save();
        const prevLocked = new Set(CH.filter(x => { const s = getChapterUnlock(x.code); return s && !s.unlocked; }).map(x => x.code));
        await loadUnlockStatus(true);
        const newlyUnlockedChapter = CH.find(x => prevLocked.has(x.code) && (getChapterUnlock(x.code)?.unlocked)) || null;
        renderTestResultView(c, {
          auto: true,
          score: started.score,
          right: started.rightCount,
          n: started.totalCount,
          used: started.durationSec || 0,
          passScore: started.passScore,
          passed: started.passed,
          chapterCompleted: Boolean(started.chapterCompleted),
          newlyUnlockedChapter,
          isServerMode: true
        });
        return;
      }

      mode = 'server';
      attemptId = started.attemptId;
      qs = (started.questions || []).map(prepServerQ);
      const serverAnswers = started.answers || {};
      const serverDraftMs = started.draftUpdatedAt ? new Date(started.draftUpdatedAt).getTime() : 0;
      const localSame = localDraft && localDraft.mode === 'server' && localDraft.attemptId === attemptId;
      let chosenAnswers = serverAnswers;

      if (localSame && Number(localDraft.updatedAt || 0) > serverDraftMs) {
        chosenAnswers = { ...serverAnswers, ...(localDraft.answers || {}) };
        cur = Math.max(0, Math.min(qs.length - 1, Number(localDraft.cur || 0)));
        needsInitialSync = true;
      } else if (localSame && typeof localDraft.cur === 'number') {
        cur = Math.max(0, Math.min(qs.length - 1, localDraft.cur));
      }

      A = arrayFromAnswersMap(qs, chosenAnswers);
      const remSec = typeof started.remainingSec === 'number' ? started.remainingSec : total;
      deadlineMs = Date.now() + remSec * 1000;
      total = Math.max(remSec, c.test.time * 60);
    } catch (err) {
      if (err && err.data && err.data.code === 'CHAPTER_LOCKED') {
        renderChapterLockedView(c, err.data);
        return;
      }
      render(`<div class="card"><h2>Không thể bắt đầu bài kiểm tra</h2><p style="color:var(--bad)">${escH((err && err.message) || err)}</p><a class="btn ghost" href="#/test/${c.id}">← Quay lại</a></div>`);
      return;
    }
  } else {
    // Chế độ tự do (chưa tham gia lớp học): vẫn auto-save localStorage, Resume và chấm điểm trên server
    if (localDraft && localDraft.mode === 'local' && Array.isArray(localDraft.qs) && localDraft.qs.length > 0 && localDraft.deadlineMs) {
      qs = localDraft.qs;
      A = arrayFromAnswersMap(qs, localDraft.answers || {});
      cur = Math.max(0, Math.min(qs.length - 1, Number(localDraft.cur || 0)));
      total = Number(localDraft.total || total);
      deadlineMs = Number(localDraft.deadlineMs);
    } else {
      let pubTest;
      try {
        pubTest = await loadPublicTest(c.chapterTestCode);
      } catch (err) {
        render(`<div class="card"><h2>Không tải được đề kiểm tra</h2><p style="color:var(--bad)">${escH((err && err.message) || err)}</p><a class="btn ghost" href="#/test/${c.id}">← Thử lại</a></div>`);
        return;
      }
      qs = shuffle(pubTest.questions).map(prepQ);
      A = new Array(qs.length).fill(-1);
      total = pubTest.timeLimitSec || c.test.time * 60;
      deadlineMs = Date.now() + total * 1000;
    }
  }

  const n = qs.length;
  let finished = false;
  let draftTimer = null;
  let dirty = false;

  const saveLocalNow = () => {
    writeLocalDraft(c.chapterTestCode, {
      mode,
      attemptId,
      classId,
      testCode: c.chapterTestCode,
      qs,
      answers: buildAnswersMapFromArray(qs, A),
      cur,
      total,
      deadlineMs,
      updatedAt: Date.now()
    });
  };

  saveLocalNow();

  const setDraftStatus = (kind, text) => {
    const el = $('#draftSt');
    if (!el) return;
    el.className = 'draft-st' + (kind ? ' ' + kind : '');
    el.textContent = text;
  };

  const syncDraftToServer = async (keepalive) => {
    if (mode !== 'server' || !attemptId || finished) return;
    clearTimeout(draftTimer);
    draftTimer = null;
    const body = JSON.stringify({ answers: buildAnswersMapFromArray(qs, A) });
    if (keepalive) {
      try {
        fetch(`/api/attempts/${encodeURIComponent(attemptId)}/draft`, {
          method: 'PATCH',
          credentials: 'include',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body
        }).catch(() => {});
        return;
      } catch (_) {
        if (navigator.sendBeacon) {
          try {
            navigator.sendBeacon(
              `/api/attempts/${encodeURIComponent(attemptId)}/draft`,
              new Blob([body], { type: 'application/json' })
            );
          } catch (_) {}
        }
        return;
      }
    }

    dirty = false;
    setDraftStatus('saving', '⏳ Đang lưu…');
    try {
      const res = await fetch(`/api/attempts/${encodeURIComponent(attemptId)}/draft`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body
      });
      if (res.ok) {
        setDraftStatus('ok', '✓ Đã lưu máy chủ');
      } else {
        setDraftStatus('warn', '⚠ Chưa lưu máy chủ — kiểm tra mạng');
      }
    } catch (_) {
      setDraftStatus('warn', '⚠ Chưa lưu máy chủ — kiểm tra mạng');
    }
  };

  const scheduleDraftSync = () => {
    if (mode !== 'server' || !attemptId || finished) return;
    dirty = true;
    setDraftStatus('saving', '⏳ Chờ lưu…');
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => syncDraftToServer(false), 6000);
  };

  const getLeftSec = () => Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));

  function paint() {
    $('#pal').innerHTML = qs.map((_, i) => `<button class="${A[i] >= 0 ? 'ans' : ''} ${i === cur ? 'cur' : ''}" data-i="${i}">${i + 1}</button>`).join('');
    $$('#pal button').forEach(b => b.onclick = () => { cur = +b.dataset.i; saveLocalNow(); paint(); });
    const q = qs[cur];
    $('#qa').innerHTML = `<div class="quiz-q"><div class="qt">Câu ${cur + 1}/${n}. ${q.q}${enQ(q)}</div><div class="opts">${q.o.map((o, j) => `<button class="opt ${A[cur] === j ? 'sel' : ''}" data-j="${j}"><span class="k">${'ABCD'[j]}.</span><span>${o}${enO(q, j)}</span></button>`).join('')}</div></div><div class="pager"><button class="btn ghost" id="pv" ${cur === 0 ? 'disabled' : ''}>← Câu trước</button><button class="btn ghost" id="nx" ${cur === n - 1 ? 'disabled' : ''}>Câu sau →</button></div>`;
    $$('#qa .opt').forEach(b => b.onclick = () => {
      A[cur] = +b.dataset.j;
      saveLocalNow();
      scheduleDraftSync();
      paint();
    });
    $('#pv').onclick = () => { cur--; saveLocalNow(); paint(); };
    $('#nx').onclick = () => { cur++; saveLocalNow(); paint(); };
  }

  function clock() {
    const left = getLeftSec();
    const m = Math.floor(left / 60), s = left % 60, e = $('#clk');
    if (e) {
      e.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
      e.classList.toggle('low', left <= 60);
    }
    return left;
  }

  async function finish(auto) {
    if (finished) return;
    if (!auto && A.includes(-1)) {
      const missing = A.filter(x => x < 0).length;
      cur = A.indexOf(-1);
      saveLocalNow();
      paint();
      alert(`Em còn ${missing} câu chưa trả lời. Hãy hoàn thành đầy đủ tất cả các câu trước khi nộp bài!`);
      return;
    }
    finished = true;
    cleanupActiveTest();
    const subBtn = $('#sub');
    if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Đang chấm…'; }
    const answersMap = buildAnswersMapFromArray(qs, A);

    try {
      if (mode === 'server' && attemptId) {
        const prevLocked = new Set(CH.filter(x => { const s = getChapterUnlock(x.code); return s && !s.unlocked; }).map(x => x.code));
        const res = await fetchApiJson(`/api/attempts/${encodeURIComponent(attemptId)}/submit`, {
          method: 'POST',
          body: JSON.stringify({ answers: answersMap })
        });
        clearLocalDraft(c.chapterTestCode);
        Store.d.tests.push({ ch: c.id, score: res.score, right: res.rightCount, n: res.totalCount, at: Date.now(), used: res.durationSec || 0 });
        Store.save();
        await loadUnlockStatus(true);
        const newlyUnlockedChapter = CH.find(x => prevLocked.has(x.code) && (getChapterUnlock(x.code)?.unlocked)) || null;
        renderTestResultView(c, {
          auto: res.mode === 'auto_submitted' || auto,
          score: res.score,
          right: res.rightCount,
          n: res.totalCount,
          used: res.durationSec || Math.max(0, total - getLeftSec()),
          passScore: res.passScore,
          passed: res.passed,
          chapterCompleted: Boolean(res.chapterCompleted),
          newlyUnlockedChapter,
          isServerMode: true
        });
      } else {
        const graded = await checkTestAnswers(c.chapterTestCode, answersMap);
        clearLocalDraft(c.chapterTestCode);
        const byCode = new Map((graded.results || []).map(r => [r.code, r]));
        const used = Math.max(0, total - getLeftSec());
        saveFreeReview(c.chapterTestCode, {
          testCode: c.chapterTestCode,
          title: `Kiểm tra ${cname(c)}: ${c.title}`,
          attempt: {
            score: graded.score,
            rightCount: graded.rightCount,
            totalCount: n,
            submittedAt: new Date().toISOString()
          },
          questions: qs.map((q, i) => {
            const r = byCode.get(q.code) || {};
            return {
              code: q.code,
              prompt: { vi: q.q, en: q.en ? q.en.q : null },
              options: q.o.map((vi, j) => ({ index: q.origIdx[j], vi, en: q.en ? q.en.o[j] : null })),
              selectedIndex: A[i] >= 0 ? q.origIdx[A[i]] : null,
              isCorrect: Boolean(r.isCorrect)
            };
          })
        });
        Store.d.tests.push({ ch: c.id, score: graded.score, right: graded.rightCount, n, at: Date.now(), used });
        Store.save();
        renderTestResultView(c, {
          auto,
          score: graded.score,
          right: graded.rightCount,
          n,
          used,
          isServerMode: false
        });
      }
    } catch (err) {
      finished = false;
      attachListeners();
      if (subBtn) { subBtn.disabled = false; subBtn.textContent = 'Nộp bài'; }
      alert('Không thể nộp bài để chấm điểm: ' + ((err && err.message) || err));
    }
  }

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      saveLocalNow();
      if (dirty || mode === 'server') syncDraftToServer(true);
    } else if (document.visibilityState === 'visible') {
      if (clock() <= 0) finish(true);
    }
  };
  const onPageHide = () => {
    saveLocalNow();
    if (dirty || mode === 'server') syncDraftToServer(true);
  };
  const onOnline = () => {
    if (dirty && mode === 'server') syncDraftToServer(false);
  };

  function attachListeners() {
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    timerHandle = setInterval(() => {
      if (clock() <= 0) finish(true);
    }, 500);
  }

  activeTestCleanup = () => {
    clearTimeout(draftTimer);
    draftTimer = null;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('online', onOnline);
  };

  render(`<div class="timer"><span>⏱</span><span class="clock" id="clk"></span><span class="draft-st ok" id="draftSt">${mode === 'server' ? '✓ Lưu máy chủ' : '✓ Lưu trên máy'}</span><div class="pal" id="pal" style="flex:1"></div><button class="btn sm" id="sub">Nộp bài</button></div><div id="qa"></div>`);
  $('#sub').onclick = () => finish(false);
  paint();
  attachListeners();

  if (needsInitialSync) {
    syncDraftToServer(false);
  }

  // Nếu học sinh mở lại khi đã quá giờ (deadlineMs), tự động nộp ngay
  if (clock() <= 0) {
    finish(true);
  }
}

/* ---------- Phòng thí nghiệm / Trò chơi ---------- */
function pageLab(k) {
  if (k && SIMS[k]) { const s = SIMS[k]; render(`<div class="crumb"><a href="#/lab">Phòng thí nghiệm</a> › ${s.title}</div><h1>${s.icon} ${s.title}</h1>${simEn(k)}<div id="simbox"></div>${phetBlock(k)}`); s.build($('#simbox')); return; }
  render(`<h1>🔬 Phòng thí nghiệm ảo</h1><p style="color:var(--mute)">Kéo thanh trượt, quan sát và rút ra quy luật. Mỗi thí nghiệm cũng nằm trong bài học tương ứng. Phía dưới là các mô phỏng chính thức của <a target="_blank" rel="noopener" href="https://phet.colorado.edu/vi/">PhET (Đại học Colorado)</a>.</p><div class="grid g3">${Object.entries(SIMS).map(([k, s]) => `<a class="card lab-card" href="#/lab/${k}"><span class="ic">${s.icon}</span><b>${s.title}</b><span style="color:var(--mute);font-size:14px">${s.desc}</span>${simEn(k)}</a>`).join('')}</div><div class="sec-title"><h2>🌐 Mô phỏng PhET</h2></div><div class="grid g2">${Object.keys(PHET).map(s => `<div class="card phet-box"><b>${PHET[s]}</b>${phetBtns(s)}<div class="phet-frame"></div></div>`).join('')}</div>`);
}
function pageGames(k) {
  if (k && GAMES[k]) { const g = GAMES[k]; render(`<div class="crumb"><a href="#/games">Trò chơi</a> › ${g.title}</div><h1>${g.icon} ${g.title}</h1>${gameEn(k)}<div class="card gm-area" id="gm"></div>`); g.build($('#gm')); return; }
  const gcard = ([k, g]) => `<a class="card lab-card" href="#/games/${k}"><span class="ic">${g.icon}</span><b>${g.lesson ? `Bài ${g.lesson.split('.')[1]}: ` : ''}${g.title}</b><span style="color:var(--mute);font-size:14px">${g.desc}</span>${gameEn(k)}<span class="chip">${g.lesson ? `⭐ ${Store.d.games[k] || 0}/${g.levels.length * 3}` : `Kỉ lục: ${Store.d.games[k] ?? '–'}`}</span></a>`;
  const E = Object.entries(GAMES);
  render(`<h1>🎮 Trò chơi vật lí</h1>
  <a class="card th-banner" href="#/thi"><span class="ic">🏆</span><span><b>Đấu trường – thi đua trên điện thoại</b><br><span style="color:var(--mute)">Ôn PISA cho giáo viên · Thi cá nhân học sinh · Leo núi tri thức 4 đội. Tính giờ, điểm tốc độ, bảng xếp hạng, vào phòng bằng mã PIN.</span></span><span class="btn sm">Vào →</span></a>
  <p style="color:var(--mute)">Mỗi bài có một game mô phỏng nhiều màn chơi. Hoàn thành màn trước để mở màn sau; càng ít lần thử càng nhiều sao.</p>
  ${CH.map(c => { const gs = E.filter(([k, g]) => g.lesson && g.lesson.split('.')[0] === String(c.id)); return gs.length ? `<div class="sec-title"><h2>${cname(c)}. ${c.title}</h2></div><div class="grid g3">${gs.map(gcard).join('')}</div>` : ''; }).join('')}
  <div class="sec-title"><h2>🎲 Trò chơi tổng hợp</h2></div><div class="grid g3">${E.filter(([k, g]) => !g.lesson).map(gcard).join('')}</div>`);
}

function renderReviewQuestionsHtml(questions) {
  return (questions || []).map((q, i) => {
    const opts = q.options || [];
    const ok = Boolean(q.isCorrect);
    const unanswered = q.selectedIndex === null || q.selectedIndex === undefined;
    const statusBadge = ok
      ? `<span class="task-pill ok">✅ Đúng</span>`
      : unanswered
        ? `<span class="task-pill wip">⚠ Chưa trả lời</span>`
        : `<span class="task-pill bad">❌ Sai</span>`;
    const noteHtml = ok
      ? ''
      : `<div class="expl show bad">${unanswered ? 'Em chưa chọn đáp án cho câu này.' : 'Câu trả lời chưa chính xác. Em hãy xem lại bài học và thử làm lại.'}</div>`;
    return `<div class="quiz-q" style="margin:12px 0">
      <div class="qt" style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span style="flex:1;min-width:0">Câu ${i + 1}. ${(q.prompt && q.prompt.vi) || ''}${q.prompt && q.prompt.en ? `<div class="en2">${q.prompt.en}</div>` : ''}</span>
        ${statusBadge}
      </div>
      <div class="opts">${opts.map((o, j) => {
        const isSel = o.index === q.selectedIndex;
        const cls = isSel ? (ok ? 'right' : 'wrong') : '';
        const mark = isSel ? (ok ? ' ✔ (em chọn đúng)' : ' ✘ (em chọn sai)') : '';
        return `<div class="opt ${cls}"><span class="k">${'ABCD'[j]}.</span><span>${o.vi}${mark}${o.en ? `<span class="en2">${o.en}</span>` : ''}</span></div>`;
      }).join('')}</div>
      ${noteHtml}
    </div>`;
  }).join('');
}

function openReviewModal(title, loader) {
  const prev = document.getElementById('vl11ReviewModal');
  if (prev) prev.remove();
  const modal = document.createElement('div');
  modal.id = 'vl11ReviewModal';
  modal.className = 'modal';
  modal.innerHTML = `<div class="modal-box review-modal-box">
    <button type="button" class="review-modal-close" aria-label="Đóng">×</button>
    <h2 style="margin:0 36px 6px 0">📋 Kết quả: ${escH(title)}</h2>
    <div id="revBody" style="color:var(--mute);padding:18px 0">⏳ Đang tải kết quả chi tiết…</div>
  </div>`;
  document.body.appendChild(modal);

  const close = () => {
    document.removeEventListener('keydown', onKey);
    modal.remove();
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  modal.onclick = e => { if (e.target === modal) close(); };
  modal.querySelector('.review-modal-close').onclick = close;

  Promise.resolve()
    .then(loader)
    .then(data => {
      const body = modal.querySelector('#revBody');
      if (!body) return;
      if (!data || !Array.isArray(data.questions)) {
        body.innerHTML = `<p style="color:var(--bad)">Không có dữ liệu kết quả.</p>`;
        return;
      }
      const a = data.attempt || {};
      const scoreStr = String(a.score ?? 0).replace('.', ',');
      const passStr = typeof a.passScore === 'number'
        ? ` · Chỉ tiêu: ≥ ${String(a.passScore).replace('.', ',')} (${a.passed ? 'Đạt ✅' : 'Chưa đạt'})`
        : '';
      const timeStr = a.submittedAt ? ` · Nộp lúc ${new Date(a.submittedAt).toLocaleString('vi-VN')}` : '';
      body.style.color = '';
      body.style.padding = '';
      body.innerHTML = `<p style="margin:0 0 12px;font-size:13.5px;color:var(--mute)">Điểm: <b style="color:var(--ink)">${scoreStr}/10</b> (${a.rightCount ?? 0}/${a.totalCount ?? data.questions.length} câu đúng)${passStr}${timeStr}</p>${renderReviewQuestionsHtml(data.questions)}`;
    })
    .catch(err => {
      const body = modal.querySelector('#revBody');
      if (body) body.innerHTML = `<p style="color:var(--bad)">${escH((err && err.message) || 'Không tải được kết quả.')}</p>`;
    });
}

/* ---------- Danh sách bài tập (#/tasks) ---------- */
function fmtTaskTime(sec) {
  if (!sec) return '';
  return ` · ${Math.round(sec / 60)} phút`;
}

function openTaskTest(chapterId, testType, lessonCode) {
  if (testType === 'chapter_test') {
    go(`/test/${chapterId}`);
    return;
  }
  if (lessonCode) {
    try { sessionStorage.setItem('vl11_scroll_to', 's4'); } catch (_) {}
    go(`/lesson/${lessonCode}`);
    return;
  }
  go(`/ch/${chapterId}`);
}

async function pageTasks() {
  const reqHash = location.hash;
  renderLoading('Đang tải danh sách bài tập…');
  const managedClasses = await getStudentManagedClasses();
  if (location.hash !== reqHash) return;

  if (managedClasses.length > 0) {
    const activeClassId = (selectedStudentClassId && managedClasses.some(c => c.id === selectedStudentClassId))
      ? selectedStudentClassId
      : managedClasses[0].id;
    selectedStudentClassId = activeClassId;
    activeClassCache.classId = activeClassId;

    let payload;
    try {
      payload = await fetchApiJson(`/api/classes/${encodeURIComponent(activeClassId)}/my-tasks`);
    } catch (err) {
      if (location.hash !== reqHash) return;
      render(`<div class="card"><h2>Không tải được danh sách bài tập</h2><p style="color:var(--bad)">${escH((err && err.message) || err)}</p><a class="btn ghost" href="#/">← Về trang chủ</a></div>`);
      return;
    }
    if (location.hash !== reqHash) return;

    // Đồng bộ trạng thái mở khóa vào cache chung để Trang chủ / Trang chương nhất quán
    const byCode = new Map();
    (payload.chapters || []).forEach(ch => byCode.set(ch.chapterCode, ch));
    unlockStatusCache = { classId: activeClassId, byCode, loaded: true };

    const validFilters = ['all', 'todo', 'done'];
    if (!validFilters.includes(taskFilter)) taskFilter = 'all';

    renderManagedTasksView(payload, managedClasses);
    return;
  }

  let catalog;
  try {
    catalog = await fetchApiJson('/api/tasks/catalog');
  } catch (err) {
    if (location.hash !== reqHash) return;
    render(`<div class="card"><h2>Không tải được danh sách bài tập</h2><p style="color:var(--bad)">${escH((err && err.message) || err)}</p><a class="btn ghost" href="#/">← Về trang chủ</a></div>`);
    return;
  }
  if (location.hash !== reqHash) return;

  const validFilters = ['all', 'chapter_test', 'quiz'];
  if (!validFilters.includes(taskFilter)) taskFilter = 'all';

  renderFreeTasksView(catalog);
}

function renderManagedTasksView(payload, managedClasses) {
  const { classInfo, chapters } = payload;
  const unlockedChapters = chapters.filter(c => c.unlocked).length;
  const totalReq = chapters.reduce((s, c) => s + (c.requiredCount || 0), 0);
  const passedReq = chapters.reduce((s, c) => s + (c.passedRequiredCount || 0), 0);
  const todoCount = chapters.reduce((s, c) => s + c.tests.filter(t => !t.passed).length, 0);

  const classSelectHtml = managedClasses.length > 1
    ? `<label class="task-class-pick"><span style="font-size:13px;font-weight:700;color:var(--mute)">Lớp:</span><select class="fld" id="taskClassSel" style="padding:6px 10px;width:auto">${managedClasses.map(c => `<option value="${escH(c.id)}" ${c.id === classInfo.id ? 'selected' : ''}>${escH(c.name)} (${escH(c.school_year)})</option>`).join('')}</select></label>`
    : `<span class="task-pill req">🏫 Lớp ${escH(classInfo.name)} (${escH(classInfo.schoolYear)})</span>`;

  const chapterCardsHtml = chapters.map(ch => {
    const filteredTests = ch.tests.filter(t => {
      if (taskFilter === 'todo') return !t.passed;
      if (taskFilter === 'done') return t.passed;
      return true;
    });

    if (taskFilter !== 'all' && filteredTests.length === 0) return '';

    const chStatusBadge = !ch.unlocked
      ? `<span class="ch-lock-badge">🔒 Chưa mở khóa</span>`
      : (ch.completed && ch.requiredCount > 0)
        ? `<span class="ch-done-badge">✅ Đã đạt chỉ tiêu</span>`
        : ch.overrideReason
          ? `<span class="ch-override-badge">${ch.overrideReason === 'grandfathered' ? '🔓 Giữ mở cũ' : '🔓 GV đã mở khóa'}</span>`
          : ch.requiredCount > 0
            ? `<span class="task-pill muted">Đạt ${ch.passedRequiredCount}/${ch.requiredCount} bài bắt buộc</span>`
            : `<span class="task-pill muted">Đang mở</span>`;

    let lockNoteHtml = '';
    if (!ch.unlocked) {
      const blockingTitle = ch.blockingChapterTitle || 'chương trước';
      const firstMissing = ch.blockingMissingTests && ch.blockingMissingTests[0];
      const extraCount = ch.blockingMissingTests && ch.blockingMissingTests.length > 1
        ? ` (+${ch.blockingMissingTests.length - 1} bài khác)`
        : '';
      const msg = firstMissing
        ? `Cần hoàn thành <b>${escH(blockingTitle)}</b> (còn thiếu: ${escH(formatMissingLine(firstMissing))}${extraCount}).`
        : `Cần hoàn thành <b>${escH(blockingTitle)}</b> để mở khóa bài tập chương này.`;
      const jumpBtn = ch.blockingChapterCode
        ? `<button type="button" class="btn sm ghost" data-jump-ch="${escH(ch.blockingChapterCode)}">↑ Xem ${escH(blockingTitle)}</button>`
        : '';
      lockNoteHtml = `<div class="task-lock-note"><span>🔒 ${msg}</span>${jumpBtn}</div>`;
    }

    const itemsHtml = filteredTests.length
      ? filteredTests.map((t, idx) => {
          const typeLabel = t.testType === 'chapter_test' ? 'Kiểm tra chương' : 'Kiểm tra nhanh';
          const reqBadge = t.isRequired
            ? `<span class="task-pill req">Bắt buộc</span>`
            : `<span class="task-pill opt">Tự luyện</span>`;
          const targetBadge = `<span class="task-pill target">Chỉ tiêu: ≥ ${String(t.passScore).replace('.', ',')} điểm</span>`;
          const statusBadge = t.inProgress
            ? `<span class="task-pill wip">⏳ Đang làm dở</span>`
            : t.passed
              ? `<span class="task-pill ok">✅ Đạt · ${String(t.bestScore).replace('.', ',')}/10</span>`
              : t.bestScore !== null
                ? `<span class="task-pill bad">❌ Chưa đạt · ${String(t.bestScore).replace('.', ',')}/10</span>`
                : `<span class="task-pill muted">Chưa làm</span>`;
          const reviewBtn = (ch.unlocked && t.attemptCount > 0)
            ? (ch.completed
                ? `<button type="button" class="btn sm ghost" data-review-managed="${escH(t.testCode)}" data-review-class="${escH(classInfo.id)}" data-review-title="${escH(t.title)}">👁 Xem kết quả</button>`
                : `<button type="button" class="btn sm task-lock-btn" disabled title="Đạt điều kiện tối thiểu qua chương để xem chi tiết từng câu">🔒 Xem chi tiết</button>`)
            : '';
          const actionHtml = !ch.unlocked
            ? `<button type="button" class="btn sm task-lock-btn" disabled>🔒 Chưa mở khóa</button>`
            : `${reviewBtn}<button type="button" class="btn sm${t.passed ? ' ghost' : ''}" data-open-task="${ch.chapterId}" data-task-type="${escH(t.testType)}" data-task-lesson="${escH(t.lessonCode || '')}">${t.inProgress ? 'Tiếp tục →' : t.passed ? 'Làm lại' : 'Làm bài →'}</button>`;

          return `<div class="task-row${ch.unlocked ? '' : ' is-locked'}">
            <div class="task-row-main">
              <div class="task-row-title">
                <span>${idx + 1}. ${escH(t.title)}</span>
              </div>
              <div class="task-row-meta">
                <span>${typeLabel} · ${t.questionCount} câu${fmtTaskTime(t.timeLimitSec)}</span>
                ${reqBadge}
                ${targetBadge}
              </div>
            </div>
            <div class="task-row-right">
              ${statusBadge}
              ${actionHtml}
            </div>
          </div>`;
        }).join('')
      : `<p class="task-empty">${ch.tests.length === 0 ? 'Giáo viên chưa giao bài tập cho chương này.' : 'Không có bài tập khớp bộ lọc.'}</p>`;

    return `<section class="task-ch${ch.unlocked ? '' : ' locked'}" id="task-ch-${escH(ch.chapterCode)}" style="--cc:${escH(ch.color)}">
      <div class="task-ch-head">
        <h2>${!ch.unlocked ? '🔒 ' : ''}${ch.icon} ${escH(ch.chapterTitle)}</h2>
        <div class="ch-status-row">${chStatusBadge}</div>
      </div>
      ${lockNoteHtml}
      <div class="task-items">${itemsHtml}</div>
    </section>`;
  }).filter(Boolean).join('');

  render(`<div class="crumb"><a href="#/">Trang chủ</a> › Danh sách bài tập</div>
  <section class="task-hero">
    <div class="task-hero-top">
      <div>
        <h1>📋 Danh sách bài tập</h1>
        <p>Hoàn thành các bài <b>Bắt buộc</b> đạt chỉ tiêu điểm số ở chương trước để tự động mở khóa bài tập chương tiếp theo.</p>
      </div>
      <div>${classSelectHtml}</div>
    </div>
    <div class="task-stats">
      <span class="task-pill muted">Chương đã mở: ${unlockedChapters}/${chapters.length}</span>
      <span class="task-pill ok">Bài bắt buộc đạt: ${passedReq}/${totalReq}</span>
      <span class="task-pill wip">Còn cần đạt: ${todoCount} bài</span>
    </div>
    <div class="task-filters">
      <button type="button" class="task-filter-btn${taskFilter === 'all' ? ' active' : ''}" data-tfilter="all">Tất cả</button>
      <button type="button" class="task-filter-btn${taskFilter === 'todo' ? ' active' : ''}" data-tfilter="todo">Cần làm (${todoCount})</button>
      <button type="button" class="task-filter-btn${taskFilter === 'done' ? ' active' : ''}" data-tfilter="done">Đã đạt</button>
    </div>
  </section>
  <div class="task-ch-list">${chapterCardsHtml || '<div class="card"><p style="margin:0;color:var(--mute)">Không có bài tập nào khớp bộ lọc hiện tại.</p></div>'}</div>`);

  const clsSel = document.getElementById('taskClassSel');
  if (clsSel) {
    clsSel.onchange = () => {
      selectedStudentClassId = clsSel.value;
      activeClassCache.classId = clsSel.value;
      unlockStatusCache = { classId: null, byCode: new Map(), loaded: false };
      pageTasks();
    };
  }
  app.querySelectorAll('[data-tfilter]').forEach(btn => {
    btn.onclick = () => {
      taskFilter = btn.dataset.tfilter;
      renderManagedTasksView(payload, managedClasses);
    };
  });
  app.querySelectorAll('[data-jump-ch]').forEach(btn => {
    btn.onclick = () => {
      const target = document.getElementById(`task-ch-${btn.dataset.jumpCh}`);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
  app.querySelectorAll('[data-open-task]').forEach(btn => {
    btn.onclick = () => openTaskTest(+btn.dataset.openTask, btn.dataset.taskType, btn.dataset.taskLesson);
  });
  app.querySelectorAll('[data-review-managed]').forEach(btn => {
    btn.onclick = () => {
      const testCode = btn.dataset.reviewManaged;
      const cid = btn.dataset.reviewClass;
      const title = btn.dataset.reviewTitle;
      openReviewModal(title, () => fetchApiJson(`/api/classes/${encodeURIComponent(cid)}/my-tasks/${encodeURIComponent(testCode)}/review`));
    };
  });
}

function renderFreeTasksView(catalog) {
  const chapters = (catalog && catalog.chapters) || [];
  const totalTests = chapters.reduce((s, c) => s + c.tests.length, 0);

  const chapterCardsHtml = chapters.map(ch => {
    const filteredTests = ch.tests.filter(t => {
      if (taskFilter === 'chapter_test') return t.testType === 'chapter_test';
      if (taskFilter === 'quiz') return t.testType === 'quiz';
      return true;
    });
    if (filteredTests.length === 0) return '';

    const chBest = Store.d.tests
      .filter(t => t.ch === ch.chapterId)
      .reduce((max, t) => Math.max(max, Number(t.score || 0)), -1);

    const itemsHtml = filteredTests.map((t, idx) => {
      const typeLabel = t.testType === 'chapter_test' ? 'Kiểm tra chương' : 'Kiểm tra nhanh';
      let localScoreBadge = '';
      if (t.testType === 'chapter_test' && chBest >= 0) {
        localScoreBadge = `<span class="task-pill muted">Tự luyện gần nhất: ${String(chBest).replace('.', ',')}/10</span>`;
      } else if (t.testType === 'quiz' && t.lessonCode && Store.d.quiz[t.lessonCode] !== undefined) {
        localScoreBadge = `<span class="task-pill muted">Đã làm: ${Store.d.quiz[t.lessonCode]}/5</span>`;
      }
      const savedRev = readFreeReview(t.testCode);
      const revBtn = savedRev
        ? `<button type="button" class="btn sm ghost" data-review-free="${escH(t.testCode)}" data-review-title="${escH(t.title)}">👁 Xem kết quả</button>`
        : '';
      return `<div class="task-row">
        <div class="task-row-main">
          <div class="task-row-title"><span>${idx + 1}. ${escH(t.title)}</span></div>
          <div class="task-row-meta">
            <span>${typeLabel} · ${t.questionCount} câu${fmtTaskTime(t.timeLimitSec)}</span>
          </div>
        </div>
        <div class="task-row-right">
          ${localScoreBadge}
          ${revBtn}
          <button type="button" class="btn sm" data-open-task="${ch.chapterId}" data-task-type="${escH(t.testType)}" data-task-lesson="${escH(t.lessonCode || '')}">Làm bài →</button>
        </div>
      </div>`;
    }).join('');

    return `<section class="task-ch" style="--cc:${escH(ch.color)}">
      <div class="task-ch-head">
        <h2>${ch.icon} ${escH(ch.chapterTitle)}</h2>
        <span class="task-pill muted">${filteredTests.length} bài tập</span>
      </div>
      <div class="task-items">${itemsHtml}</div>
    </section>`;
  }).filter(Boolean).join('');

  render(`<div class="crumb"><a href="#/">Trang chủ</a> › Danh sách bài tập</div>
  <section class="task-hero">
    <div class="task-hero-top">
      <div>
        <h1>📋 Danh sách bài tập</h1>
        <p>Em đang học ở chế độ <b>Học sinh tự do</b> — có thể tự do mở và làm bài tập ở tất cả các chương mà không bị giới hạn thứ tự hay chỉ tiêu điểm số.</p>
      </div>
      <span class="task-pill opt">Học sinh tự do</span>
    </div>
    <div class="task-stats">
      <span class="task-pill muted">${chapters.length} chương / chuyên đề</span>
      <span class="task-pill muted">${totalTests} bài tập mở tự do</span>
    </div>
    <div class="task-filters">
      <button type="button" class="task-filter-btn${taskFilter === 'all' ? ' active' : ''}" data-tfilter="all">Tất cả</button>
      <button type="button" class="task-filter-btn${taskFilter === 'chapter_test' ? ' active' : ''}" data-tfilter="chapter_test">Kiểm tra chương</button>
      <button type="button" class="task-filter-btn${taskFilter === 'quiz' ? ' active' : ''}" data-tfilter="quiz">Kiểm tra nhanh</button>
    </div>
  </section>
  <div class="task-ch-list">${chapterCardsHtml}</div>`);

  app.querySelectorAll('[data-tfilter]').forEach(btn => {
    btn.onclick = () => {
      taskFilter = btn.dataset.tfilter;
      renderFreeTasksView(catalog);
    };
  });
  app.querySelectorAll('[data-open-task]').forEach(btn => {
    btn.onclick = () => openTaskTest(+btn.dataset.openTask, btn.dataset.taskType, btn.dataset.taskLesson);
  });
  app.querySelectorAll('[data-review-free]').forEach(btn => {
    btn.onclick = () => {
      const code = btn.dataset.reviewFree;
      const title = btn.dataset.reviewTitle;
      openReviewModal(title, () => readFreeReview(code));
    };
  });
}

/* ---------- Kết quả ---------- */
function pageProgress() {
  const rows = allLessons();
  render(`<h1>📊 Kết quả của tôi</h1><div class="card" style="margin-bottom:16px"><h3>Thông tin học sinh</h3>${profCard()}</div>
  <div class="card"><h3>Bài học & kiểm tra nhanh</h3><table class="hist"><tr><th>Bài</th><th>Trạng thái</th><th>Kiểm tra nhanh tốt nhất</th></tr>${rows.map(l => `<tr><td>${l.ch.kind === 'cd' ? 'CĐ ' + l.ch.rn + ' · Bài ' + l.no : l.id} ${l.title}</td><td class="${Store.d.done[l.id] ? 'done' : ''}">${Store.d.done[l.id] ? '✓ Đã học' : '–'}</td><td>${Store.d.quiz[l.id] !== undefined ? Store.d.quiz[l.id] + '/5' : '–'}</td></tr>`).join('')}</table></div>
  <div class="card" style="margin-top:16px"><h3>Bài kiểm tra chương và đề ôn tập</h3>${Store.d.tests.length ? `<table class="hist"><tr><th>Chương / Chuyên đề</th><th>Thời điểm</th><th>Điểm</th><th>Đúng</th></tr>${Store.d.tests.slice().reverse().map(t => `<tr><td>${cshort(t.ch)}</td><td>${new Date(t.at).toLocaleString('vi-VN')}</td><td><b>${t.score}</b></td><td>${t.right}/${t.n}</td></tr>`).join('')}</table>` : '<div class="empty">Chưa có bài kiểm tra nào.</div>'}</div>
  <div class="card" style="margin-top:16px"><h3>Trò chơi</h3>${Object.entries(GAMES).map(([k, g]) => `<p>${g.icon} ${g.title}: <b>${Store.d.games[k] ?? '–'}</b> (${g.best})</p>`).join('')}</div>
  <div class="card" style="margin-top:16px"><h3>📤 Gửi kết quả cho thầy</h3>${codeBox()}</div>${inApp() ? '<p style="color:var(--mute);font-size:14px">Kết quả được lưu vào tài khoản của em, đăng nhập trên máy khác vẫn thấy.</p>' : '<p style="color:var(--mute);font-size:14px">Kết quả được lưu trên trình duyệt của thiết bị này.</p><button class="btn ghost sm" id="rst">Xóa toàn bộ kết quả</button>'}`);
  wireCode(pageProgress); const pb = $('#pfbtn'); if (pb) pb.onclick = () => profForm(pageProgress); const rb = $('#rst'); if (rb) rb.onclick = () => askYN('Xóa toàn bộ kết quả đã lưu trên thiết bị này?', () => { Store.reset(); pageProgress(); });
}

/* ---------- Nút giao diện ---------- */
(function init() {
  const root = document.documentElement;
  if (LS.get('vl_theme') === 'dark') root.dataset.theme = 'dark';
  $('#themeBtn').onclick = () => { const d = root.dataset.theme === 'dark'; if (d) delete root.dataset.theme; else root.dataset.theme = 'dark'; LS.set('vl_theme', d ? 'light' : 'dark'); };
  const lb = $('#langBtn'); if (LS.get('vl_bi') === '1') { document.body.classList.add('bi'); lb.textContent = 'VI·EN'; }
  lb.onclick = () => { const on = document.body.classList.toggle('bi'); lb.textContent = on ? 'VI·EN' : 'VI'; LS.set('vl_bi', on ? '1' : '0'); route(); };
  const mb = $('#musicBtn'); mb.onclick = () => { const on = Music.toggle(); mb.style.background = on ? 'var(--brand)' : ''; mb.style.color = on ? '#fff' : ''; mb.title = on ? 'Tắt nhạc nền' : 'Bật nhạc nền'; };
  window.addEventListener('hashchange', () => { if (chaptersReady) route(); });
  renderLoading('Đang tải danh mục bài học…');
  const startApp = () => {
    const authReady = (window.VL11Auth && typeof window.VL11Auth.refresh === 'function')
      ? window.VL11Auth.refresh().then(() => { syncStudentNavVisibility(); return loadUnlockStatus(true); }).catch(() => { syncStudentNavVisibility(); })
      : Promise.resolve().then(syncStudentNavVisibility);
    Promise.all([loadChapters(), authReady])
      .then(() => route())
      .catch(err => {
        render(`<div class="card"><h2>Không tải được dữ liệu bài học</h2><p style="color:var(--bad)">${escH((err && err.message) || err)}</p><button class="btn" id="retryLoad">Thử lại</button></div>`);
        const btn = $('#retryLoad'); if (btn) btn.onclick = () => { renderLoading('Đang tải lại…'); startApp(); };
      });
  };
  startApp();
})();


