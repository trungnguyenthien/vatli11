/* Màn hình quản lý hợp nhất /manage (phong cách Microsoft Office)
   Dành cho Admin & Giáo viên: Danh sách giáo viên · Danh sách lớp · Giao bài · Tiến độ */

const root = document.getElementById('manageRoot');

if (localStorage.getItem('vl_theme') === 'dark') {
  document.documentElement.dataset.theme = 'dark';
}

const ROLE_LABEL = {
  admin: 'Quản trị viên',
  teacher: 'Giáo viên',
  student: 'Học sinh'
};

const MEMBER_STATUS = {
  pending: { label: 'Chờ duyệt', cls: 'warn' },
  needs_revision: { label: 'Cần bổ sung', cls: 'info' },
  approved: { label: 'Đã vào lớp', cls: 'ok' },
  removed: { label: 'Đã gỡ', cls: 'muted' }
};

const TEACHER_STATUS = {
  active: { label: 'Đang hoạt động', cls: 'ok' },
  pending_login: { label: 'Chưa đăng nhập', cls: 'info' },
  revoked: { label: 'Đã tạm gỡ quyền', cls: 'warn' }
};

const state = {
  user: null,
  tab: null, // 'teachers' | 'classes' | 'assignments' | 'progress'
  chapters: [],
  teachers: [],
  teacherSearch: '',
  teacherFilter: 'all',
  classes: [],
  selectedClassId: null,
  memberTab: 'all',
  members: [],
  selectedChapterCode: 'ch1',
  assignmentClassIds: [],
  assignmentSourceClassId: null,
  assignmentDirty: false,
  assignmentTests: [],
  assignmentSavedTests: [],
  progressOverview: null,
  progressData: null,
  progressSearch: '',
  progressFilter: 'all',
  drawerOpen: false
};

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function fmtDate(iso) {
  if (!iso) return '–';
  try { return new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }); }
  catch (_) { return iso; }
}

function fmtScore(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '–';
  return String(Math.round(Number(n) * 100) / 100).replace('.', ',');
}

function toast(msg, kind = 'ok') {
  const prev = document.getElementById('mToast');
  if (prev) prev.remove();
  const el = document.createElement('div');
  el.id = 'mToast';
  el.className = `m-toast ${kind}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

let pendingRequests = 0;
let tabSwitchSeq = 0;

function ensureGlobalLoader() {
  let bar = document.getElementById('mTopLoader');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'mTopLoader';
    bar.className = 'm-top-loader';
    bar.innerHTML = '<div class="m-top-loader-bar"></div>';
    document.body.appendChild(bar);
  }
  let pill = document.getElementById('mGlobalLoading');
  if (!pill) {
    pill = document.createElement('div');
    pill.id = 'mGlobalLoading';
    pill.className = 'm-global-pill';
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    pill.innerHTML = '<span class="m-spinner"></span><span>Đang tải…</span>';
    document.body.appendChild(pill);
  }
  return { bar, pill };
}

function setGlobalLoading(delta) {
  pendingRequests = Math.max(0, pendingRequests + delta);
  const { bar, pill } = ensureGlobalLoader();
  const active = pendingRequests > 0;
  bar.classList.toggle('active', active);
  pill.classList.toggle('active', active);
}

async function withButtonLoading(btn, loadingText, asyncFn) {
  if (!btn || btn.disabled) return;
  const origHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="m-spinner"></span> ${esc(loadingText)}`;
  try {
    return await asyncFn();
  } finally {
    if (btn.isConnected) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function apiJson(url, opts = {}) {
  setGlobalLoading(1);
  try {
    const res = await fetch(url, {
      credentials: 'include',
      headers: {
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers || {})
      },
      ...opts
    });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    return { ok: res.ok, status: res.status, data };
  } finally {
    setGlobalLoading(-1);
  }
}

let gsiPromise = null;
function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gsiPromise) {
    gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Không tải được Google Sign-In.'));
      document.head.appendChild(s);
    });
  }
  return gsiPromise;
}

function openModal(html, size = false) {
  closeModal();
  const bg = document.createElement('div');
  bg.id = 'mModal';
  bg.className = 'm-modal-bg';
  const sizeCls = size === 'xl' ? 'xl' : (size ? 'wide' : '');
  bg.innerHTML = `<div class="m-modal ${sizeCls}">
    <button type="button" class="m-modal-close" id="mModalClose" aria-label="Đóng">×</button>
    ${html}
  </div>`;
  document.body.appendChild(bg);
  bg.onclick = e => { if (e.target === bg) closeModal(); };
  bg.querySelector('#mModalClose').onclick = closeModal;
  return bg;
}
function closeModal() {
  const el = document.getElementById('mModal');
  if (el) el.remove();
}

function totalPendingStudents() {
  return state.classes.reduce((sum, cl) => sum + (cl.pendingCount || 0), 0);
}

function currentSchoolYear() {
  const t = new Date();
  const y = t.getMonth() >= 7 ? t.getFullYear() : t.getFullYear() - 1;
  return `${y}-${y + 1}`;
}

function chapterLabel(ch) {
  return ch.kind === 'topic'
    ? `Chuyên đề ${ch.romanNumeral}: ${ch.title.vi}`
    : `Chương ${ch.id}: ${ch.title.vi}`;
}

function navItemsForRole(role) {
  const pending = totalPendingStudents();
  const items = [];
  if (role === 'admin') {
    items.push({ group: 'Quản trị hệ thống' });
    items.push({ id: 'teachers', icon: '🧑‍🏫', label: 'Danh sách giáo viên' });
  }
  items.push({ group: 'Giảng dạy & Lớp học' });
  items.push({ id: 'classes', icon: '🏫', label: 'Danh sách lớp', badge: pending > 0 ? pending : null });
  items.push({ id: 'assignments', icon: '🗂', label: 'Giao bài' });
  items.push({ id: 'progress', icon: '📊', label: 'Tiến độ' });
  return items;
}

function renderGate(mode, message) {
  if (mode === 'login') {
    root.innerHTML = `<div class="m-gate">
      <div class="m-gate-card">
        <div class="m-gate-logo">⚛</div>
        <h2 style="margin:0 0 6px">Trang quản lý – Vật lí 11</h2>
        <p style="margin:0 0 18px;color:var(--m-muted)">Đăng nhập bằng tài khoản Google của Quản trị viên hoặc Giáo viên để tiếp tục.</p>
        <div id="mGsiBtn" style="display:flex;justify-content:center;min-height:44px"></div>
        <p id="mGateErr" class="m-err"></p>
        <p style="margin:18px 0 0"><a href="/">← Quay lại trang học</a></p>
      </div>
    </div>`;
    (async () => {
      try {
        const cfg = await apiJson('/api/auth/config');
        if (!cfg.ok || !cfg.data?.googleClientId) {
          throw new Error('Máy chủ chưa cấu hình GOOGLE_CLIENT_ID.');
        }
        await loadGsi();
        const isDark = document.documentElement.dataset.theme === 'dark';
        window.google.accounts.id.initialize({
          client_id: cfg.data.googleClientId,
          callback: async resp => {
            const r = await apiJson('/api/auth/google', {
              method: 'POST',
              body: JSON.stringify({ credential: resp.credential })
            });
            if (!r.ok) {
              document.getElementById('mGateErr').textContent = r.data?.error || 'Đăng nhập thất bại.';
              return;
            }
            init();
          }
        });
        window.google.accounts.id.renderButton(document.getElementById('mGsiBtn'), {
          theme: isDark ? 'filled_black' : 'outline',
          size: 'large',
          shape: 'pill',
          text: 'signin_with',
          locale: 'vi',
          width: 280
        });
      } catch (err) {
        document.getElementById('mGateErr').textContent = err?.message || 'Không tải được đăng nhập Google.';
      }
    })();
    return;
  }

  root.innerHTML = `<div class="m-gate">
    <div class="m-gate-card">
      <div class="m-gate-logo">🔒</div>
      <h2 style="margin:0 0 8px">Không có quyền truy cập</h2>
      <p style="margin:0 0 18px;color:var(--m-muted)">${esc(message || 'Trang quản lý chỉ dành cho Quản trị viên và Giáo viên.')}</p>
      <div style="display:flex;gap:8px;justify-content:center">
        <a class="m-btn" href="/">← Về trang học</a>
        <button type="button" class="m-btn secondary" id="mGateOut">Đăng xuất</button>
      </div>
    </div>
  </div>`;
  document.getElementById('mGateOut').onclick = async () => {
    await apiJson('/api/auth/logout', { method: 'POST' });
    init();
  };
}

function renderShell(mainHtml) {
  const u = state.user;
  const initial = esc((u.full_name || u.email || 'U').trim().charAt(0).toUpperCase());
  const avatarHtml = u.avatar_url
    ? `<img src="${esc(u.avatar_url)}" alt="" referrerpolicy="no-referrer">`
    : initial;

  const navHtml = navItemsForRole(u.role).map(item => {
    if (item.group) return `<div class="m-nav-group">${esc(item.group)}</div>`;
    const badge = item.badge ? `<span class="m-nav-badge">${item.badge}</span>` : '';
    return `<button type="button" class="m-nav-item ${state.tab === item.id ? 'active' : ''}" data-tab="${item.id}">
      <span class="m-nav-ic">${item.icon}</span>
      <span class="m-nav-label">${esc(item.label)}</span>
      ${badge}
    </button>`;
  }).join('');

  root.innerHTML = `<div class="m-shell">
    <header class="m-topbar">
      <div class="m-topbar-left">
        <button type="button" class="m-burger" id="mBurger" aria-label="Menu">☰</button>
        <a class="m-brand" href="/manage">
          <span class="m-brand-mark">⚛</span>
          <span>Quản lý · Vật lí 11</span>
        </a>
      </div>
      <div class="m-topbar-right">
        <a class="m-top-link" href="/">← Trang học</a>
        <button type="button" class="m-top-btn" id="mThemeBtn" title="Đổi giao diện Sáng/Tối">◐</button>
        <div class="m-user-pill">
          <span class="m-user-avatar">${avatarHtml}</span>
          <span class="m-user-name">${esc(u.full_name || u.email)}</span>
          <span class="m-user-role">${esc(u.is_super_admin ? 'Super Admin' : (ROLE_LABEL[u.role] || u.role))}</span>
        </div>
        <button type="button" class="m-top-btn" id="mLogoutBtn" title="Đăng xuất">Thoát</button>
      </div>
    </header>
    <div class="m-body">
      <div class="m-sidebar-backdrop ${state.drawerOpen ? 'open' : ''}" id="mBackdrop"></div>
      <aside class="m-sidebar ${state.drawerOpen ? 'open' : ''}" id="mSidebar">${navHtml}</aside>
      <main class="m-main">${mainHtml}</main>
    </div>
  </div>`;

  document.getElementById('mBurger').onclick = () => {
    state.drawerOpen = !state.drawerOpen;
    document.getElementById('mSidebar').classList.toggle('open', state.drawerOpen);
    document.getElementById('mBackdrop').classList.toggle('open', state.drawerOpen);
  };
  document.getElementById('mBackdrop').onclick = () => {
    state.drawerOpen = false;
    document.getElementById('mSidebar').classList.remove('open');
    document.getElementById('mBackdrop').classList.remove('open');
  };
  document.getElementById('mThemeBtn').onclick = () => {
    const isDark = document.documentElement.dataset.theme === 'dark';
    if (isDark) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = 'dark';
    localStorage.setItem('vl_theme', isDark ? 'light' : 'dark');
  };
  document.getElementById('mLogoutBtn').onclick = e => {
    withButtonLoading(e.currentTarget, 'Đang thoát…', async () => {
      await apiJson('/api/auth/logout', { method: 'POST' });
      init();
    });
  };
  root.querySelectorAll('[data-tab]').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });
}

async function switchTab(tab) {
  const seq = ++tabSwitchSeq;
  state.tab = tab;
  state.drawerOpen = false;
  renderShell(`<div class="m-loading-panel"><span class="m-spinner lg"></span><div>Đang tải dữ liệu…</div></div>`);
  if (tab === 'teachers') await loadTeachers();
  if (tab === 'classes') {
    await loadClasses();
    if (state.selectedClassId) await loadMembers(state.selectedClassId);
  }
  if (tab === 'assignments') {
    await loadClasses();
    if (state.assignmentClassIds.length > 0) {
      await loadAssignments();
    } else {
      state.assignmentSourceClassId = null;
      state.assignmentTests = [];
      state.assignmentSavedTests = [];
      state.assignmentDirty = false;
    }
  }
  if (tab === 'progress') {
    await Promise.all([loadClasses(), loadProgressOverview()]);
    if (state.selectedClassId) await loadProgress();
  }
  if (seq === tabSwitchSeq) renderActiveTab();
}

function renderActiveTab() {
  if (state.tab === 'teachers') return renderTeachersTab();
  if (state.tab === 'classes') return renderClassesTab();
  if (state.tab === 'assignments') return renderAssignmentsTab();
  if (state.tab === 'progress') return renderProgressTab();
}

/* ---------- Data Loaders ---------- */
async function loadChapters() {
  const res = await apiJson('/api/chapters');
  if (res.ok && Array.isArray(res.data?.chapters)) {
    state.chapters = res.data.chapters;
    if (!state.chapters.some(c => c.code === state.selectedChapterCode) && state.chapters[0]) {
      state.selectedChapterCode = state.chapters[0].code;
    }
  }
}

async function loadTeachers() {
  const res = await apiJson('/api/admin/teachers');
  if (res.ok && Array.isArray(res.data?.teachers)) {
    state.teachers = res.data.teachers;
  } else {
    toast(res.data?.error || 'Không tải được danh sách giáo viên.', 'bad');
  }
}

async function loadClasses() {
  const res = await apiJson('/api/classes');
  if (res.ok && Array.isArray(res.data?.classes)) {
    state.classes = res.data.classes;
    const validIds = new Set(state.classes.map(c => c.id));
    if (!validIds.has(state.selectedClassId)) {
      state.selectedClassId = state.classes[0]?.id || null;
    }
    state.assignmentClassIds = state.assignmentClassIds.filter(id => validIds.has(id));
    if (!validIds.has(state.assignmentSourceClassId)) {
      state.assignmentSourceClassId = state.assignmentClassIds[0] || null;
    }
  }
}

async function loadMembers(classId) {
  if (!classId) { state.members = []; return; }
  const res = await apiJson(`/api/classes/${encodeURIComponent(classId)}/members`);
  if (res.ok && Array.isArray(res.data?.members)) {
    state.members = res.data.members;
  }
}

async function loadAssignments(sourceClassId) {
  const cid = sourceClassId || state.assignmentSourceClassId || state.assignmentClassIds[0] || state.selectedClassId;
  if (!cid) {
    state.assignmentTests = [];
    state.assignmentSavedTests = [];
    state.assignmentDirty = false;
    return;
  }
  const res = await apiJson(`/api/classes/${encodeURIComponent(cid)}/chapters/${encodeURIComponent(state.selectedChapterCode)}/tests`);
  if (res.ok && Array.isArray(res.data?.tests)) {
    state.assignmentTests = res.data.tests.map(t => ({ ...t }));
    state.assignmentSavedTests = res.data.tests.map(t => ({ ...t }));
    state.assignmentSourceClassId = cid;
    state.assignmentDirty = false;
  } else {
    toast(res.data?.error || 'Không tải được cấu hình giao bài.', 'bad');
  }
}

async function loadProgressOverview() {
  const res = await apiJson('/api/classes/progress-overview');
  if (res.ok && res.data) {
    state.progressOverview = res.data;
  } else {
    toast(res.data?.error || 'Không tải được bảng tổng quan tiến độ.', 'bad');
  }
}

async function loadProgress() {
  if (!state.selectedClassId) { state.progressData = null; return; }
  const res = await apiJson(`/api/classes/${encodeURIComponent(state.selectedClassId)}/chapters/${encodeURIComponent(state.selectedChapterCode)}/progress`);
  if (res.ok) {
    state.progressData = res.data;
  } else {
    toast(res.data?.error || 'Không tải được bảng tiến độ.', 'bad');
  }
}

/* ---------- 1. (Admin) Danh sách giáo viên ---------- */
function renderTeachersTab() {
  const q = state.teacherSearch.trim().toLowerCase();
  const filtered = state.teachers.filter(t => {
    if (state.teacherFilter !== 'all' && t.status !== state.teacherFilter) return false;
    if (!q) return true;
    return (t.email || '').toLowerCase().includes(q) || (t.fullName || '').toLowerCase().includes(q);
  });

  const rowsHtml = filtered.length
    ? filtered.map(t => {
        const st = TEACHER_STATUS[t.status] || { label: t.status, cls: 'muted' };
        const roleBadge = t.isSuperAdmin
          ? ` <span class="m-badge info">Super Admin</span>`
          : t.role === 'admin'
            ? ` <span class="m-badge info">Admin</span>`
            : '';
        const actionBtn = t.isSuperAdmin
          ? `<button type="button" class="m-btn ok sm" data-teacher-restore="${t.id}" data-email="${esc(t.email)}" title="Tự đồng bộ & khôi phục full quyền Super Admin">Khôi phục quyền</button>`
          : t.status === 'revoked'
            ? `<button type="button" class="m-btn ok sm" data-teacher-restore="${t.id}" data-email="${esc(t.email)}">Khôi phục quyền</button>`
            : `<button type="button" class="m-btn warn sm" data-teacher-revoke="${t.id}" data-email="${esc(t.email)}">Tạm gỡ quyền</button>`;
        return `<tr>
          <td class="m-tcol-info">
            <div class="m-tinfo-name"><b>${esc(t.fullName || '(Chưa cập nhật tên)')}</b>${roleBadge}</div>
            <div class="m-tinfo-mob">
              <div class="m-tinfo-email">✉ ${esc(t.email)}</div>
              <div class="m-tinfo-meta">
                <span>${t.classCount} lớp · ${t.studentCount} HS</span>
                <span>·</span>
                <span>◷ ${fmtDate(t.createdAt)}</span>
              </div>
              <div class="m-tinfo-status"><span class="m-badge ${st.cls}">${esc(st.label)}</span></div>
            </div>
          </td>
          <td class="m-tcol-hide-mob">${esc(t.email)}</td>
          <td class="m-tcol-hide-mob"><span class="m-badge ${st.cls}">${esc(st.label)}</span></td>
          <td class="m-tcol-hide-mob">${t.classCount} lớp · ${t.studentCount} HS</td>
          <td class="m-tcol-hide-mob">${fmtDate(t.createdAt)}</td>
          <td class="m-tcol-act"><div class="m-actions">${actionBtn}</div></td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="6" class="m-empty">Chưa có giáo viên nào khớp điều kiện lọc.</td></tr>`;

  renderShell(`
    <div class="m-cmdbar">
      <div class="m-cmdbar-title">
        <h1>Danh sách giáo viên</h1>
        <p>Cấp quyền giáo viên bằng Google Account. Khi tạm gỡ quyền, toàn bộ lớp học và dữ liệu vẫn được giữ nguyên.</p>
      </div>
      <div class="m-cmdbar-actions">
        <button type="button" class="m-btn" id="mAddTeacher">+ Thêm giáo viên</button>
      </div>
    </div>
    <div class="m-toolbar">
      <input class="m-field grow" id="mTeacherSearch" placeholder="Tìm theo tên hoặc email Google…" value="${esc(state.teacherSearch)}">
      <select class="m-field" id="mTeacherFilter">
        <option value="all" ${state.teacherFilter === 'all' ? 'selected' : ''}>Tất cả trạng thái</option>
        <option value="active" ${state.teacherFilter === 'active' ? 'selected' : ''}>Đang hoạt động</option>
        <option value="pending_login" ${state.teacherFilter === 'pending_login' ? 'selected' : ''}>Chưa đăng nhập</option>
        <option value="revoked" ${state.teacherFilter === 'revoked' ? 'selected' : ''}>Đã tạm gỡ quyền</option>
      </select>
    </div>
    <div class="m-table-wrap">
      <table class="m-table m-teachers-table">
        <thead><tr>
          <th class="m-tcol-info"><span class="m-tcol-desk">Họ và tên</span><span class="m-tcol-mob">Thông tin</span></th>
          <th class="m-tcol-hide-mob">Email Google</th>
          <th class="m-tcol-hide-mob">Trạng thái</th>
          <th class="m-tcol-hide-mob">Phụ trách</th>
          <th class="m-tcol-hide-mob">Ngày cấp</th>
          <th class="m-tcol-act">Thao tác</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `);

  document.getElementById('mTeacherSearch').oninput = e => {
    state.teacherSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderTeachersTab();
    const next = document.getElementById('mTeacherSearch');
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
  };
  document.getElementById('mTeacherFilter').onchange = e => {
    state.teacherFilter = e.target.value;
    renderTeachersTab();
  };
  document.getElementById('mAddTeacher').onclick = openAddTeacherModal;

  root.querySelectorAll('[data-teacher-revoke]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.teacherRevoke;
      const email = btn.dataset.email;
      const m = openModal(`<h2>Tạm gỡ quyền giáo viên</h2>
        <p style="color:var(--m-muted)">Tài khoản <b>${esc(email)}</b> sẽ tạm thời không truy cập được trang <code>/manage</code>.</p>
        <p style="font-size:13.5px">Toàn bộ lớp học, danh sách học sinh, cấu hình bài giao và điểm số <b>vẫn được giữ nguyên 100%</b>. Bạn có thể bấm <b>Khôi phục quyền</b> bất cứ lúc nào.</p>
        <div class="m-form-btns">
          <button type="button" class="m-btn secondary" id="mCancel">Hủy</button>
          <button type="button" class="m-btn warn" id="mConfirm">Tạm gỡ quyền</button>
        </div>`);
      m.querySelector('#mCancel').onclick = closeModal;
      m.querySelector('#mConfirm').onclick = e => {
        withButtonLoading(e.currentTarget, 'Đang gỡ…', async () => {
          const res = await apiJson(`/api/admin/teachers/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'revoke' })
          });
          if (!res.ok) return toast(res.data?.error || 'Không thực hiện được.', 'bad');
          closeModal();
          toast('Đã tạm gỡ quyền giáo viên (dữ liệu được giữ nguyên).');
          await loadTeachers();
          renderTeachersTab();
        });
      };
    };
  });

  root.querySelectorAll('[data-teacher-restore]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.teacherRestore;
      withButtonLoading(btn, 'Đang khôi phục…', async () => {
        const res = await apiJson(`/api/admin/teachers/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'restore' })
        });
        if (!res.ok) return toast(res.data?.error || 'Không khôi phục được.', 'bad');
        toast('Đã khôi phục quyền giáo viên.');
        await loadTeachers();
        renderTeachersTab();
      });
    };
  });
}

function openAddTeacherModal() {
  const m = openModal(`<h2>Thêm tài khoản giáo viên</h2>
    <p style="margin:0;color:var(--m-muted);font-size:13.5px">Nhập Google Account của giáo viên (có thể gõ tên trước <code>@gmail.com</code>, có thể cấp trước khi giáo viên đăng nhập lần đầu).</p>
    <form id="mAddTeacherForm">
      <div class="m-form-row">
        <label for="tEmail">Email hoặc tên tài khoản Google *</label>
        <input class="m-field" id="tEmail" name="email" type="text" required autocomplete="off" placeholder="phungnhatanh hoặc giaovien@gmail.com">
        <small style="color:var(--m-muted);font-size:12px">Nếu không nhập đuôi <code>@</code>, hệ thống tự động thêm <code>@gmail.com</code>.</small>
      </div>
      <div class="m-form-row">
        <label for="tName">Họ và tên gợi nhớ (tùy chọn)</label>
        <input class="m-field" id="tName" name="fullName" maxlength="100" placeholder="VD: Thầy Nguyễn Văn B">
      </div>
      <p class="m-err" id="tErr"></p>
      <div class="m-form-btns">
        <button type="button" class="m-btn secondary" id="tCancel">Hủy</button>
        <button type="submit" class="m-btn">Cấp quyền giáo viên</button>
      </div>
    </form>`);
  let submittingTeacher = false;
  m.querySelector('#tCancel').onclick = closeModal;
  m.querySelector('#mAddTeacherForm').onsubmit = async e => {
    e.preventDefault();
    if (submittingTeacher) return;
    submittingTeacher = true;
    const form = e.target;
    const submitBtn = form.querySelector('button[type="submit"]');
    const origHtml = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="m-spinner"></span> Đang lưu…`;
    const errEl = m.querySelector('#tErr');
    errEl.textContent = '';
    try {
      const res = await apiJson('/api/admin/teachers', {
        method: 'POST',
        body: JSON.stringify({
          email: form.elements.email.value.trim(),
          fullName: form.elements.fullName.value.trim()
        })
      });
      if (!res.ok) {
        errEl.textContent = res.data?.error || 'Không thể thêm giáo viên.';
        return;
      }
      closeModal();
      const savedEmail = res.data?.teacher?.email || '';
      toast(savedEmail ? `Đã cấp quyền giáo viên cho ${savedEmail}.` : 'Đã cấp quyền giáo viên thành công.');
      await loadTeachers();
      renderTeachersTab();
    } finally {
      submittingTeacher = false;
      if (submitBtn.isConnected) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  };
}

/* ---------- 2. (Giáo viên) Danh sách lớp & Duyệt học sinh ---------- */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch (_) {
      return false;
    }
  }
}

function renderClassesTab() {
  const selectedClass = state.classes.find(c => c.id === state.selectedClassId) || null;

  const classBarHtml = state.classes.length
    ? state.classes.map(cl => `
      <button type="button" class="m-class-pill ${cl.id === state.selectedClassId ? 'active' : ''}" data-select-class="${cl.id}">
        <span>${esc(cl.name)}</span>
        ${cl.pendingCount > 0 ? `<span class="m-badge warn">${cl.pendingCount} chờ</span>` : `<span class="m-badge ok">${cl.approvedCount} HS</span>`}
      </button>`).join('')
    : `<div class="m-card m-empty" style="width:100%">Chưa có lớp nào. Bấm <b>+ Tạo lớp mới</b> để bắt đầu.</div>`;

  let detailHtml = `<div class="m-card m-empty">Chọn một lớp ở phía trên (hoặc tạo lớp mới) để lấy link đăng ký và duyệt học sinh.</div>`;

  if (selectedClass) {
    const counts = {
      all: state.members.length,
      pending: state.members.filter(m => m.status === 'pending').length,
      needs_revision: state.members.filter(m => m.status === 'needs_revision').length,
      approved: state.members.filter(m => m.status === 'approved').length,
      removed: state.members.filter(m => m.status === 'removed').length
    };
    const visibleMembers = state.memberTab === 'all'
      ? state.members
      : state.members.filter(m => m.status === state.memberTab);
    const fullInviteUrl = `${location.origin}/join/${selectedClass.inviteToken}`;
    const schoolSuffix = selectedClass.schoolName ? ` - ${selectedClass.schoolName}` : '';
    const inviteTemplate = `Chào các em, đây là link đăng ký vào lớp ${selectedClass.name} (năm học ${selectedClass.schoolYear}${schoolSuffix}):\n${fullInviteUrl}\n\nCác em bấm vào link, đăng nhập bằng tài khoản Google của mình, sau đó điền đầy đủ Họ và tên có dấu và Số điện thoại để thầy/cô duyệt vào lớp nhé!`;

    const memberRowsHtml = visibleMembers.length
      ? visibleMembers.map(m => {
          const st = MEMBER_STATUS[m.status] || { label: m.status, cls: 'muted' };
          const leftBtns = [];
          const rightBtns = [`<span class="m-badge ${st.cls}">${esc(st.label)}</span>`];
          if (m.status === 'pending' || m.status === 'needs_revision') {
            rightBtns.push(`<button type="button" class="m-btn warn sm" data-revise="${m.id}" data-name="${esc(m.fullName)}">Yêu cầu bổ sung</button>`);
            rightBtns.push(`<button type="button" class="m-btn ok sm" data-approve="${m.id}">Cho vào lớp</button>`);
          }
          if (m.status === 'approved') {
            leftBtns.push(`<button type="button" class="m-btn danger sm" data-remove="${m.id}" data-name="${esc(m.fullName)}">Gỡ khỏi lớp</button>`);
          }
          if (m.status === 'removed') {
            rightBtns.push(`<button type="button" class="m-btn ok sm" data-approve="${m.id}">Cho vào lại</button>`);
          }
          const telHref = String(m.phone || '').replace(/[^\d+]/g, '');
          const phoneHtml = telHref
            ? `<a class="m-btn secondary sm m-phone-btn" href="tel:${esc(telHref)}" title="Gọi ${esc(m.fullName)}">☎ ${esc(m.phone)}</a>`
            : `<span>☎ ${esc(m.phone || '–')}</span>`;
          return `<div class="m-member-row">
            <div class="m-stu-info">
              <div class="m-stu-name">${esc(m.fullName)}</div>
              <div class="m-stu-meta">
                <span>✉ ${esc(m.email)}</span>
                ${phoneHtml}
                <span>◷ ${fmtDate(m.createdAt)}</span>
              </div>
              ${m.revisionNote ? `<div class="m-stu-note">Lời nhắn: ${esc(m.revisionNote)}</div>` : ''}
            </div>
            <div class="m-member-foot">
              <div class="m-member-foot-left">${leftBtns.join('')}</div>
              <div class="m-member-foot-right">${rightBtns.join('')}</div>
            </div>
          </div>`;
        }).join('')
      : `<div class="m-empty">Không có học sinh nào ở trạng thái này.</div>`;

    detailHtml = `
      <div class="m-card">
        <div class="m-class-head">
          <div class="m-class-title-row">
            <div class="m-class-title-left">
              <button type="button" class="m-btn danger sm" id="mArchiveClass">Khóa lớp</button>
              <h2 style="margin:0">${esc(selectedClass.name)}</h2>
            </div>
            <span class="m-badge ${selectedClass.inviteOpen ? 'ok' : 'muted'}">${selectedClass.inviteOpen ? 'Đang mở đăng ký' : 'Đã tạm khóa link'}</span>
          </div>
          <div class="m-class-sub-row">
            <p style="margin:0;color:var(--m-muted);font-size:13px">Năm học ${esc(selectedClass.schoolYear)}${selectedClass.schoolName ? ' · ' + esc(selectedClass.schoolName) : ''}</p>
            <div class="m-actions">
              <button type="button" class="m-btn secondary sm" id="mToggleInvite">${selectedClass.inviteOpen ? 'Tạm khóa link' : 'Mở lại link'}</button>
              <button type="button" class="m-btn secondary sm" id="mRegenInvite">Tạo link mới</button>
            </div>
          </div>
        </div>
        <div class="m-invite-box">
          <input class="m-invite-url" id="mInviteUrl" readonly value="${esc(fullInviteUrl)}">
          <div class="m-invite-actions">
            <button type="button" class="m-btn sm" id="mCopyInvite">Copy link</button>
            <button type="button" class="m-btn secondary sm" id="mCopyTemplate">Copy tin nhắn mẫu</button>
          </div>
        </div>
        <p style="margin:8px 0 0;color:var(--m-muted);font-size:12.5px">Học sinh mở link, đăng nhập Google, tự nhập <b>Họ tên</b> và <b>SĐT</b> rồi chờ bạn duyệt ở danh sách bên dưới.</p>
      </div>

      <div class="m-tabs">
        <button type="button" class="m-tab ${state.memberTab === 'all' ? 'active' : ''}" data-mtab="all">Tất cả (${counts.all})</button>
        <button type="button" class="m-tab ${state.memberTab === 'pending' ? 'active' : ''}" data-mtab="pending">Chờ duyệt (${counts.pending})</button>
        <button type="button" class="m-tab ${state.memberTab === 'needs_revision' ? 'active' : ''}" data-mtab="needs_revision">Cần bổ sung (${counts.needs_revision})</button>
        <button type="button" class="m-tab ${state.memberTab === 'approved' ? 'active' : ''}" data-mtab="approved">Đã vào lớp (${counts.approved})</button>
        <button type="button" class="m-tab ${state.memberTab === 'removed' ? 'active' : ''}" data-mtab="removed">Đã gỡ (${counts.removed})</button>
      </div>

      <div class="m-member-list">${memberRowsHtml}</div>
    `;
  }

  renderShell(`
    <div class="m-cmdbar m-cmdbar-stacked">
      <div class="m-cmdbar-row">
        <h1>Danh sách lớp</h1>
        <button type="button" class="m-btn sm" id="mCreateClass">+ Tạo lớp mới</button>
      </div>
    </div>
    <div class="m-class-bar">${classBarHtml}</div>
    <div id="mClassDetail">${detailHtml}</div>
  `);

  document.getElementById('mCreateClass').onclick = openCreateClassModal;

  root.querySelectorAll('[data-select-class]').forEach(btn => {
    btn.onclick = async () => {
      if (btn.dataset.selectClass === state.selectedClassId) return;
      state.selectedClassId = btn.dataset.selectClass;
      root.querySelectorAll('[data-select-class]').forEach(b => b.classList.toggle('active', b === btn));
      document.getElementById('mClassDetail')?.classList.add('m-panel-busy');
      await loadMembers(state.selectedClassId);
      renderClassesTab();
    };
  });

  if (!selectedClass) return;

  document.getElementById('mCopyInvite').onclick = async () => {
    const input = document.getElementById('mInviteUrl');
    await copyText(input.value);
    toast('Đã sao chép link đăng ký lớp.');
  };

  document.getElementById('mCopyTemplate').onclick = async () => {
    const fullInviteUrl = `${location.origin}/join/${selectedClass.inviteToken}`;
    const schoolSuffix = selectedClass.schoolName ? ` - ${selectedClass.schoolName}` : '';
    const inviteTemplate = `Chào các em, đây là link đăng ký vào lớp ${selectedClass.name} (năm học ${selectedClass.schoolYear}${schoolSuffix}):\n${fullInviteUrl}\n\nCác em bấm vào link, đăng nhập bằng tài khoản Google của mình, sau đó điền đầy đủ Họ và tên có dấu và Số điện thoại để thầy/cô duyệt vào lớp nhé!`;
    await copyText(inviteTemplate);
    toast('Đã sao chép tin nhắn mẫu gửi học sinh.');
  };

  document.getElementById('mToggleInvite').onclick = e => {
    withButtonLoading(e.currentTarget, 'Đang cập nhật…', async () => {
      const res = await apiJson(`/api/classes/${encodeURIComponent(selectedClass.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ inviteOpen: !selectedClass.inviteOpen })
      });
      if (!res.ok) return toast(res.data?.error || 'Không cập nhật được.', 'bad');
      toast(selectedClass.inviteOpen ? 'Đã tạm khóa link đăng ký.' : 'Đã mở lại link đăng ký.');
      await loadClasses();
      renderClassesTab();
    });
  };

  document.getElementById('mRegenInvite').onclick = () => {
    const m = openModal(`<h2>Tạo link đăng ký mới</h2>
      <p style="color:var(--m-muted)">Đường link cũ sẽ bị <b>vô hiệu hóa ngay lập tức</b>. Các học sinh đã gửi yêu cầu trước đó không bị ảnh hưởng.</p>
      <div class="m-form-btns">
        <button type="button" class="m-btn secondary" id="rCancel">Hủy</button>
        <button type="button" class="m-btn" id="rOk">Tạo link mới</button>
      </div>`);
    m.querySelector('#rCancel').onclick = closeModal;
    m.querySelector('#rOk').onclick = e => {
      withButtonLoading(e.currentTarget, 'Đang tạo…', async () => {
        const res = await apiJson(`/api/classes/${encodeURIComponent(selectedClass.id)}/regenerate-invite`, { method: 'POST' });
        if (!res.ok) return toast(res.data?.error || 'Không tạo được link mới.', 'bad');
        closeModal();
        toast('Đã tạo link đăng ký mới.');
        await loadClasses();
        renderClassesTab();
      });
    };
  };

  const archiveClassBtn = document.getElementById('mArchiveClass');
  if (archiveClassBtn) {
    archiveClassBtn.onclick = () => {
      const m = openModal(`<h2>Khóa lớp ${esc(selectedClass.name)}</h2>
        <p style="color:var(--m-muted)">Bạn chắc chắn muốn khóa lớp <b>${esc(selectedClass.name)}</b> (năm học ${esc(selectedClass.schoolYear)})? Toàn bộ dữ liệu học sinh và lịch sử làm bài vẫn được <b>giữ nguyên an toàn</b>; lớp sẽ ẩn khỏi danh sách đang hoạt động và đường link đăng ký sẽ ngừng nhận học sinh mới.</p>
        <div class="m-form-btns">
          <button type="button" class="m-btn secondary" id="aCancel">Hủy</button>
          <button type="button" class="m-btn danger" id="aOk">Xác nhận khóa lớp</button>
        </div>`);
      m.querySelector('#aCancel').onclick = closeModal;
      m.querySelector('#aOk').onclick = e => {
        withButtonLoading(e.currentTarget, 'Đang khóa…', async () => {
          const res = await apiJson(`/api/classes/${encodeURIComponent(selectedClass.id)}/archive`, { method: 'POST' });
          if (!res.ok) return toast(res.data?.error || 'Không khóa được lớp.', 'bad');
          closeModal();
          toast(`Đã khóa lớp ${selectedClass.name} (dữ liệu vẫn được lưu trữ an toàn).`);
          state.selectedClassId = null;
          await loadClasses();
          if (state.selectedClassId) await loadMembers(state.selectedClassId);
          else state.members = [];
          renderClassesTab();
        });
      };
    };
  }

  root.querySelectorAll('[data-mtab]').forEach(btn => {
    btn.onclick = () => {
      state.memberTab = btn.dataset.mtab;
      renderClassesTab();
    };
  });

  root.querySelectorAll('[data-approve]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.approve;
      withButtonLoading(btn, 'Đang duyệt…', async () => {
        const res = await apiJson(`/api/classes/${encodeURIComponent(selectedClass.id)}/members/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'approve' })
        });
        if (!res.ok) return toast(res.data?.error || 'Không duyệt được.', 'bad');
        toast('Đã cho học sinh vào lớp.');
        await Promise.all([loadClasses(), loadMembers(selectedClass.id)]);
        renderClassesTab();
      });
    };
  });

  root.querySelectorAll('[data-revise]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.revise;
      const name = btn.dataset.name;
      const m = openModal(`<h2>Yêu cầu bổ sung thông tin</h2>
        <p style="margin:0;color:var(--m-muted);font-size:13.5px">Gửi lời nhắn riêng cho học sinh <b>${esc(name)}</b>:</p>
        <form id="mRevForm">
          <div class="m-form-row">
            <label for="revNote">Nội dung yêu cầu *</label>
            <textarea class="m-field" id="revNote" name="note" rows="4" required maxlength="500" placeholder="VD: Em vui lòng ghi đầy đủ họ tên có dấu và kiểm tra lại số điện thoại 10 chữ số."></textarea>
          </div>
          <p class="m-err" id="revErr"></p>
          <div class="m-form-btns">
            <button type="button" class="m-btn secondary" id="revCancel">Hủy</button>
            <button type="submit" class="m-btn warn">Gửi yêu cầu bổ sung</button>
          </div>
        </form>`);
      m.querySelector('#revCancel').onclick = closeModal;
      m.querySelector('#mRevForm').onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const submitBtn = form.querySelector('button[type="submit"]');
        const note = form.elements.note.value.trim();
        withButtonLoading(submitBtn, 'Đang gửi…', async () => {
          const res = await apiJson(`/api/classes/${encodeURIComponent(selectedClass.id)}/members/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'request_revision', revisionNote: note })
          });
          if (!res.ok) {
            m.querySelector('#revErr').textContent = res.data?.error || 'Không gửi được.';
            return;
          }
          closeModal();
          toast('Đã gửi yêu cầu bổ sung cho học sinh.');
          await Promise.all([loadClasses(), loadMembers(selectedClass.id)]);
          renderClassesTab();
        });
      };
    };
  });

  root.querySelectorAll('[data-remove]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.remove;
      const name = btn.dataset.name;
      const m = openModal(`<h2>Gỡ học sinh khỏi lớp</h2>
        <p style="color:var(--m-muted)">Xác nhận gỡ <b>${esc(name)}</b> khỏi lớp <b>${esc(selectedClass.name)}</b>? Lịch sử bài làm cũ vẫn được giữ nguyên để đối chiếu.</p>
        <div class="m-form-btns">
          <button type="button" class="m-btn secondary" id="rmCancel">Hủy</button>
          <button type="button" class="m-btn danger" id="rmOk">Gỡ khỏi lớp</button>
        </div>`);
      m.querySelector('#rmCancel').onclick = closeModal;
      m.querySelector('#rmOk').onclick = e => {
        withButtonLoading(e.currentTarget, 'Đang gỡ…', async () => {
          const res = await apiJson(`/api/classes/${encodeURIComponent(selectedClass.id)}/members/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'remove' })
          });
          if (!res.ok) return toast(res.data?.error || 'Không gỡ được.', 'bad');
          closeModal();
          toast('Đã gỡ học sinh khỏi lớp.');
          await Promise.all([loadClasses(), loadMembers(selectedClass.id)]);
          renderClassesTab();
        });
      };
    };
  });
}

function openCreateClassModal() {
  const nowYear = new Date().getFullYear();
  const yearChoices = [nowYear - 1, nowYear, nowYear + 1];
  const m = openModal(`<h2>Tạo lớp học mới</h2>
    <p style="margin:0;color:var(--m-muted);font-size:13.5px">Hệ thống sẽ tự sinh đường link đăng ký riêng cho lớp này.</p>
    <form id="mCreateClassForm">
      <div class="m-form-row">
        <label for="cName">Tên lớp * <small style="font-weight:400;color:var(--m-muted)">(tối đa 10 ký tự)</small></label>
        <input class="m-field" id="cName" name="name" required maxlength="10" placeholder="VD: 11A3">
      </div>
      <div class="m-form-row">
        <label for="cSchool">Trường học (tùy chọn)</label>
        <input class="m-field" id="cSchool" name="schoolName" maxlength="120" value="THPT Nguyễn Hữu Huân">
      </div>
      <div class="m-form-row">
        <label for="cStartYear">Năm học *</label>
        <div style="display:flex;align-items:center;gap:8px">
          <select class="m-field" id="cStartYear" name="startYear" style="flex:1">
            ${yearChoices.map(y => `<option value="${y}" ${y === nowYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <span id="cEndYearPreview" style="font-weight:700;font-size:15px;color:var(--m-muted);min-width:56px">-${nowYear + 1}</span>
        </div>
      </div>
      <p class="m-err" id="cErr"></p>
      <div class="m-form-btns">
        <button type="button" class="m-btn secondary" id="cCancel">Hủy</button>
        <button type="submit" class="m-btn">Tạo lớp</button>
      </div>
    </form>`);
  const startSel = m.querySelector('#cStartYear');
  const endPreview = m.querySelector('#cEndYearPreview');
  startSel.onchange = () => {
    endPreview.textContent = `-${Number(startSel.value) + 1}`;
  };
  let creatingClass = false;
  m.querySelector('#cCancel').onclick = closeModal;
  m.querySelector('#mCreateClassForm').onsubmit = async e => {
    e.preventDefault();
    if (creatingClass) return;
    creatingClass = true;
    const form = e.target;
    const submitBtn = form.querySelector('button[type="submit"]');
    const origHtml = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="m-spinner"></span> Đang tạo…`;
    const errEl = m.querySelector('#cErr');
    errEl.textContent = '';
    try {
      const startYear = Number(form.elements.startYear.value);
      const res = await apiJson('/api/classes', {
        method: 'POST',
        body: JSON.stringify({
          name: form.elements.name.value.trim(),
          schoolName: form.elements.schoolName.value.trim(),
          schoolYear: `${startYear}-${startYear + 1}`
        })
      });
      if (!res.ok) {
        errEl.textContent = res.data?.error || 'Không tạo được lớp.';
        return;
      }
      closeModal();
      state.selectedClassId = res.data.classItem.id;
      state.memberTab = 'all';
      toast('Đã tạo lớp học mới.');
      await loadClasses();
      await loadMembers(state.selectedClassId);
      renderClassesTab();
    } finally {
      creatingClass = false;
      if (submitBtn.isConnected) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  };
}

/* ---------- 3. (Giáo viên) Giao bài ---------- */
function getAssignMode(t) {
  if (!t.isActive) return 'off';
  return t.isRequired ? 'required' : 'optional';
}

function formatScoreNum(v) {
  const n = Math.max(0, Math.min(10, Number(v) || 0));
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1)));
}

function markAssignmentDirty() {
  state.assignmentDirty = true;
  const bar = document.getElementById('mDirtyBar');
  if (bar && state.assignmentClassIds.length > 0) {
    bar.hidden = false;
  }
}

function closeScoreSheet() {
  document.getElementById('mScoreSheet')?.remove();
}

function openScoreSheet(testIdx, triggerBtn) {
  closeScoreSheet();
  const item = state.assignmentTests[testIdx];
  if (!item) return;
  const current = Math.max(0, Math.min(10, Number(item.passScore) || 0));
  const scores = [];
  for (let s = 0; s <= 10; s += 0.5) scores.push(s);

  const bg = document.createElement('div');
  bg.id = 'mScoreSheet';
  bg.className = 'm-sheet-bg';
  bg.innerHTML = `
    <div class="m-sheet" role="dialog" aria-modal="true" aria-label="Chọn điểm đạt tối thiểu">
      <div class="m-sheet-handle" aria-hidden="true"></div>
      <div class="m-sheet-head">
        <div class="m-sheet-title-wrap">
          <h3>Điểm đạt tối thiểu</h3>
          <p>${esc(item.title)}</p>
        </div>
        <button type="button" class="m-modal-close" id="mSheetClose" aria-label="Đóng">×</button>
      </div>
      <div class="m-sheet-grid">
        ${scores.map(val => {
          const active = Math.abs(val - current) < 0.01;
          return `<button type="button" class="m-sheet-opt ${active ? 'active' : ''}" data-pick-score="${val}">${formatScoreNum(val)}đ</button>`;
        }).join('')}
      </div>
    </div>`;

  const onKey = e => {
    if (e.key === 'Escape') cleanup();
  };
  const cleanup = () => {
    document.removeEventListener('keydown', onKey);
    bg.remove();
  };

  bg.onclick = e => { if (e.target === bg) cleanup(); };
  bg.querySelector('#mSheetClose').onclick = cleanup;
  bg.querySelectorAll('[data-pick-score]').forEach(opt => {
    opt.onclick = () => {
      const val = Number(opt.dataset.pickScore);
      item.passScore = val;
      if (triggerBtn) {
        triggerBtn.dataset.passScore = String(val);
        triggerBtn.textContent = `Min ${formatScoreNum(val)}đ`;
      }
      markAssignmentDirty();
      cleanup();
    };
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(bg);
}

function syncAssignmentsFromDom() {
  const list = document.getElementById('mAssignList');
  if (!list) return;
  list.querySelectorAll('[data-test-idx]').forEach(row => {
    const idx = Number(row.dataset.testIdx);
    const item = state.assignmentTests[idx];
    if (!item) return;
    const mode = row.querySelector('.m-seg-btn.active')?.dataset.segVal || 'required';
    item.isActive = mode !== 'off';
    item.isRequired = mode === 'required';
    const scoreBtn = row.querySelector('[data-score-btn]');
    if (scoreBtn && scoreBtn.dataset.passScore !== undefined) {
      item.passScore = Math.max(0, Math.min(10, Number(scoreBtn.dataset.passScore) || 0));
    }
  });
}

function moveAssignmentTest(fromIdx, toIdx) {
  syncAssignmentsFromDom();
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= state.assignmentTests.length ||
    toIdx >= state.assignmentTests.length ||
    fromIdx === toIdx
  ) return;
  const [moved] = state.assignmentTests.splice(fromIdx, 1);
  state.assignmentTests.splice(toIdx, 0, moved);
  state.assignmentTests.forEach((t, i) => { t.sortOrder = i + 1; });
  state.assignmentDirty = true;
  renderAssignmentsTab();
}

function renderAssignmentsTab() {
  if (!state.classes.length) {
    renderShell(`<div class="m-cmdbar"><div class="m-cmdbar-title"><h1>Giao bài</h1><p>Cấu hình các bài test học sinh phải hoàn thành và điểm tối thiểu.</p></div></div>
      <div class="m-card m-empty">Bạn chưa có lớp học nào. Hãy vào mục <b>Danh sách lớp</b> để tạo lớp trước.</div>`);
    return;
  }

  const classMap = new Map(state.classes.map(c => [c.id, c]));
  state.assignmentClassIds = state.assignmentClassIds.filter(id => classMap.has(id));
  const selectedIdSet = new Set(state.assignmentClassIds);
  const selectedClasses = state.assignmentClassIds.map(id => classMap.get(id)).filter(Boolean);
  const activeChapter = state.chapters.find(ch => ch.code === state.selectedChapterCode);
  const isMulti = selectedClasses.length > 1;
  const saveLabel = selectedClasses.length > 1
    ? `Lưu cho ${selectedClasses.length} lớp`
    : 'Lưu cấu hình';

  const classListHtml = state.classes.map(cl => {
    const checked = selectedIdSet.has(cl.id);
    const isSource = isMulti && cl.id === state.assignmentSourceClassId;
    const meta = cl.schoolYear || '';
    return `<label class="m-class-check-item ${checked ? 'checked' : ''}">
      <input type="checkbox" data-assign-class="${cl.id}" ${checked ? 'checked' : ''}>
      <div class="m-class-check-body">
        <div class="m-class-check-name">
          <span>${esc(cl.name)}</span>
          ${isSource ? `<span class="m-pill-mini" title="Đang dùng làm mẫu cấu hình">Mẫu</span>` : ''}
        </div>
        <div class="m-class-check-meta" title="${esc(meta)}">${esc(meta)}</div>
      </div>
    </label>`;
  }).join('');

  const chapterListHtml = state.chapters.map(ch => {
    const label = chapterLabel(ch);
    return `
    <button type="button" class="m-chapter-btn ${ch.code === state.selectedChapterCode ? 'active' : ''}" data-assign-chapter="${esc(ch.code)}" title="${esc(label)}">
      <span class="m-chapter-label">${esc(label)}</span>
    </button>`;
  }).join('');

  let targetBarHtml = '';
  if (selectedClasses.length === 0) {
    targetBarHtml = `<div class="m-target-bar"><span class="m-target-warn">⚠ Vui lòng tick chọn ít nhất 1 lớp ở cột bên trái để lưu cấu hình.</span></div>`;
  } else if (selectedClasses.length === 1) {
    const cl = selectedClasses[0];
    targetBarHtml = `<div class="m-target-bar">
      <span style="color:var(--m-muted)">Đang cấu hình cho:</span>
      <span class="m-target-chip">${esc(cl.name)} (${esc(cl.schoolYear)})</span>
    </div>`;
  } else {
    const chips = selectedClasses.map(cl => `<span class="m-target-chip">${esc(cl.name)}</span>`).join('');
    const templateOpts = selectedClasses.map(cl => `<option value="${cl.id}" ${cl.id === state.assignmentSourceClassId ? 'selected' : ''}>${esc(cl.name)} (${esc(cl.schoolYear)})</option>`).join('');
    targetBarHtml = `<div class="m-target-bar">
      <span style="color:var(--m-muted)">Áp dụng đồng loạt cho <b>${selectedClasses.length} lớp</b>:</span>
      ${chips}
    </div>
    <div style="margin-top:8px">
      <label class="m-template-row">
        <span>Nạp mẫu cấu hình từ lớp:</span>
        <select class="m-field" id="mAssignTemplateSel" style="padding:4px 8px;font-size:12.5px">${templateOpts}</select>
      </label>
    </div>`;
  }

  const testsHtml = selectedClasses.length === 0
    ? `<div class="m-card m-empty" style="display:flex;flex-direction:column;align-items:center;gap:12px">
        <div>Hãy chọn một hoặc nhiều lớp ở mục <b>2. Lớp áp dụng</b> để xem và cấu hình bài tập cho chương này.</div>
        <button type="button" class="m-btn secondary sm" id="mAssignSelectAllEmpty">Chọn tất cả (${state.classes.length} lớp)</button>
      </div>`
    : state.assignmentTests.length
      ? state.assignmentTests.map((t, idx) => {
        const mode = getAssignMode(t);
        return `
      <div class="m-drag-row ${mode === 'off' ? 'is-off' : ''}" draggable="true" data-test-idx="${idx}">
        <div class="m-drag-handle" title="Kéo để đổi thứ tự">
          <span class="m-grip" aria-hidden="true">⋮⋮</span>
          <span class="m-order-num">#${idx + 1}</span>
        </div>
        <div class="m-drag-info">
          <div class="m-drag-title-row">
            <b>${esc(t.title)}</b>
            <span class="m-badge ${t.testType === 'chapter_test' ? 'info' : 'muted'}">${t.testType === 'chapter_test' ? 'Kiểm tra chương' : 'Kiểm tra nhanh'}</span>
          </div>
          <div class="m-drag-meta">${esc(t.testCode)} · ${t.questionCount} câu${t.timeLimitSec ? ` · ${Math.round(t.timeLimitSec / 60)} phút` : ''}</div>
        </div>
        <div class="m-drag-controls">
          <div class="m-seg" role="radiogroup" aria-label="Chế độ giao bài ${esc(t.title)}">
            <button type="button" class="m-seg-btn ${mode === 'required' ? 'active is-req' : ''}" data-seg-val="required" aria-pressed="${mode === 'required'}">Bắt buộc</button>
            <button type="button" class="m-seg-btn ${mode === 'optional' ? 'active is-opt' : ''}" data-seg-val="optional" aria-pressed="${mode === 'optional'}">Không bắt buộc</button>
            <button type="button" class="m-seg-btn ${mode === 'off' ? 'active is-off' : ''}" data-seg-val="off" aria-pressed="${mode === 'off'}">Không làm</button>
          </div>
          <button type="button" class="m-min-score-btn" data-score-btn="${idx}" data-pass-score="${esc(t.passScore)}" title="Chọn điểm đạt tối thiểu" ${mode === 'off' ? 'disabled' : ''}>Min ${formatScoreNum(t.passScore)}đ</button>
        </div>
        <button type="button" class="m-btn secondary sm m-move-up-btn" data-move-up="${idx}" title="Chuyển lên" aria-label="Chuyển lên" ${idx === 0 ? 'disabled' : ''}>↑</button>
      </div>`;
      }).join('')
    : `<div class="m-card m-empty">Không có bài test nào trong chương này.</div>`;

  renderShell(`
    <div class="m-dirty-bar" id="mDirtyBar" ${state.assignmentDirty && selectedClasses.length > 0 ? '' : 'hidden'}>
      <div class="m-dirty-bar-inner" role="status" aria-live="polite">
        <span class="m-dirty-bar-msg"><span class="m-dirty-dot" aria-hidden="true"></span>Chưa lưu thay đổi</span>
        <div class="m-dirty-bar-actions">
          <button type="button" class="m-btn secondary sm" id="mDiscardAssignments">Hoàn tác</button>
          <button type="button" class="m-btn sm" id="mSaveAssignmentsTop" ${selectedClasses.length === 0 ? 'disabled' : ''}>${esc(saveLabel)}</button>
        </div>
      </div>
    </div>
    <div class="m-cmdbar">
      <div class="m-cmdbar-title">
        <h1>Giao bài</h1>
        <p>Chọn chương trước, sau đó chọn 1 hoặc nhiều lớp để cùng cấu hình và kéo thả sắp xếp thứ tự bài tập.</p>
      </div>
    </div>
    <div class="m-assign-split">
      <aside class="m-assign-left">
        <section class="m-assign-box">
          <div class="m-assign-box-head">
            <h3>1. Chương / Chuyên đề</h3>
          </div>
          <div class="m-chapter-list">${chapterListHtml}</div>
        </section>
        <section class="m-assign-box">
          <div class="m-assign-box-head">
            <h3>2. Lớp áp dụng (${selectedClasses.length}/${state.classes.length})</h3>
            <div class="m-link-actions">
              ${selectedClasses.length > 0 ? `<button type="button" class="m-link-btn" id="mAssignClearAll">Bỏ chọn</button>` : ''}
            </div>
          </div>
          ${selectedClasses.length < state.classes.length ? `<div style="margin-top:8px"><button type="button" class="m-btn secondary sm" id="mAssignSelectAll" style="width:100%">Chọn tất cả ${state.classes.length} lớp</button></div>` : ''}
          <div class="m-class-check-list">${classListHtml}</div>
        </section>
      </aside>
      <section class="m-assign-right">
        <div class="m-assign-head">
          <div class="m-assign-head-top">
            <h2>${esc(activeChapter ? chapterLabel(activeChapter) : state.selectedChapterCode)}</h2>
          </div>
          ${targetBarHtml}
          <p class="m-assign-hint">Kéo thả biểu tượng <b>⋮⋮</b> (hoặc bấm <b>↑</b>) để sắp xếp thứ tự bài trong chương. Chọn <b>Không làm</b> vẫn giữ lịch sử làm bài cũ.</p>
          <div class="m-assign-head-actions">
            <button type="button" class="m-btn sm" id="mSaveAssignments" ${selectedClasses.length === 0 ? 'disabled' : ''}>${esc(saveLabel)}</button>
          </div>
        </div>
        <div class="m-drag-list" id="mAssignList">${testsHtml}</div>
      </section>
    </div>
  `);

  // Chọn / bỏ chọn lớp (hỗ trợ cấu hình 1 hoặc nhiều lớp)
  root.querySelectorAll('[data-assign-class]').forEach(chk => {
    chk.onchange = async () => {
      syncAssignmentsFromDom();
      const cid = chk.dataset.assignClass;
      const prevCount = state.assignmentClassIds.length;
      if (chk.checked) {
        if (!state.assignmentClassIds.includes(cid)) state.assignmentClassIds.push(cid);
      } else {
        state.assignmentClassIds = state.assignmentClassIds.filter(id => id !== cid);
      }
      if (state.assignmentClassIds.length === 0) {
        state.assignmentSourceClassId = null;
        state.assignmentTests = [];
        state.assignmentSavedTests = [];
        state.assignmentDirty = false;
      } else if (state.assignmentClassIds.length === 1) {
        const onlyId = state.assignmentClassIds[0];
        state.selectedClassId = onlyId;
        if (prevCount === 0 || (!state.assignmentDirty && onlyId !== state.assignmentSourceClassId)) {
          root.querySelector('.m-assign-right')?.classList.add('m-panel-busy');
          await loadAssignments(onlyId);
        }
      } else if (prevCount === 0) {
        root.querySelector('.m-assign-right')?.classList.add('m-panel-busy');
        await loadAssignments(state.assignmentClassIds[0]);
      }
      renderAssignmentsTab();
    };
  });

  const selectAllClasses = async () => {
    syncAssignmentsFromDom();
    state.assignmentClassIds = state.classes.map(c => c.id);
    if (!state.assignmentSourceClassId && state.classes[0]) {
      root.querySelector('.m-assign-right')?.classList.add('m-panel-busy');
      await loadAssignments(state.classes[0].id);
    }
    renderAssignmentsTab();
  };

  const selAllBtn = document.getElementById('mAssignSelectAll');
  if (selAllBtn) selAllBtn.onclick = selectAllClasses;
  const selAllEmptyBtn = document.getElementById('mAssignSelectAllEmpty');
  if (selAllEmptyBtn) selAllEmptyBtn.onclick = selectAllClasses;

  const clearAllBtn = document.getElementById('mAssignClearAll');
  if (clearAllBtn) {
    clearAllBtn.onclick = () => {
      state.assignmentClassIds = [];
      state.assignmentSourceClassId = null;
      state.assignmentTests = [];
      state.assignmentSavedTests = [];
      state.assignmentDirty = false;
      renderAssignmentsTab();
    };
  }

  const templateSel = document.getElementById('mAssignTemplateSel');
  if (templateSel) {
    templateSel.onchange = async e => {
      root.querySelector('.m-assign-right')?.classList.add('m-panel-busy');
      await loadAssignments(e.target.value);
      renderAssignmentsTab();
    };
  }

  // Đổi chương học -> reset việc chọn lớp (không chọn lớp nào)
  root.querySelectorAll('[data-assign-chapter]').forEach(btn => {
    btn.onclick = () => {
      const code = btn.dataset.assignChapter;
      if (code === state.selectedChapterCode) return;
      state.selectedChapterCode = code;
      state.assignmentClassIds = [];
      state.assignmentSourceClassId = null;
      state.assignmentTests = [];
      state.assignmentSavedTests = [];
      state.assignmentDirty = false;
      renderAssignmentsTab();
    };
  });

  // Cập nhật cờ chưa lưu & chế độ segment 3 lựa chọn
  const listEl = document.getElementById('mAssignList');
  if (listEl) {
    listEl.querySelectorAll('.m-seg-btn').forEach(btn => {
      btn.onclick = () => {
        const row = btn.closest('.m-drag-row');
        if (!row) return;
        const idx = Number(row.dataset.testIdx);
        const item = state.assignmentTests[idx];
        const val = btn.dataset.segVal;
        if (!item || !val) return;
        item.isActive = val !== 'off';
        item.isRequired = val === 'required';
        markAssignmentDirty();

        row.querySelectorAll('.m-seg-btn').forEach(b => {
          const active = b === btn;
          b.classList.remove('active', 'is-req', 'is-opt', 'is-off');
          if (active) {
            b.classList.add('active', val === 'required' ? 'is-req' : val === 'optional' ? 'is-opt' : 'is-off');
          }
          b.setAttribute('aria-pressed', String(active));
        });
        row.classList.toggle('is-off', val === 'off');
        const scoreBtn = row.querySelector('[data-score-btn]');
        if (scoreBtn) scoreBtn.disabled = val === 'off';
      };
    });

    listEl.querySelectorAll('[data-score-btn]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.scoreBtn);
        openScoreSheet(idx, btn);
      };
    });

    listEl.querySelectorAll('input, button').forEach(el => {
      el.addEventListener('dragstart', e => {
        e.preventDefault();
        e.stopPropagation();
      });
    });

    // Kéo thả HTML5 sắp xếp thứ tự bài
    let dragFromIdx = null;
    const clearDropMarks = () => {
      listEl.querySelectorAll('.m-drag-row').forEach(r => {
        r.classList.remove('drag-over-top', 'drag-over-bottom');
      });
    };

    listEl.querySelectorAll('.m-drag-row').forEach(row => {
      const rowIdx = Number(row.dataset.testIdx);

      row.addEventListener('dragstart', e => {
        if (e.target.closest('input, button')) {
          e.preventDefault();
          return;
        }
        dragFromIdx = rowIdx;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(rowIdx));
        }
        row.classList.add('dragging');
      });

      row.addEventListener('dragover', e => {
        if (dragFromIdx === null || dragFromIdx === rowIdx) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const rect = row.getBoundingClientRect();
        const insertBefore = (e.clientY - rect.top) < rect.height / 2;
        clearDropMarks();
        row.classList.add(insertBefore ? 'drag-over-top' : 'drag-over-bottom');
      });

      row.addEventListener('dragleave', e => {
        if (!row.contains(e.relatedTarget)) {
          row.classList.remove('drag-over-top', 'drag-over-bottom');
        }
      });

      row.addEventListener('drop', e => {
        e.preventDefault();
        if (dragFromIdx === null) return;
        const rect = row.getBoundingClientRect();
        const insertBefore = (e.clientY - rect.top) < rect.height / 2;
        let targetIdx = rowIdx + (insertBefore ? 0 : 1);
        if (dragFromIdx < targetIdx) targetIdx -= 1;
        const from = dragFromIdx;
        dragFromIdx = null;
        clearDropMarks();
        moveAssignmentTest(from, targetIdx);
      });

      row.addEventListener('dragend', () => {
        dragFromIdx = null;
        row.classList.remove('dragging');
        clearDropMarks();
      });
    });

    listEl.querySelectorAll('[data-move-up]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.moveUp);
        moveAssignmentTest(idx, idx - 1);
      };
    });
  }

  // Lưu cấu hình (bulk hỗ trợ cả 1 lớp lẫn nhiều lớp)
  let isSaving = false;
  const saveBtns = [
    document.getElementById('mSaveAssignments'),
    document.getElementById('mSaveAssignmentsTop')
  ].filter(Boolean);
  const discardBtn = document.getElementById('mDiscardAssignments');
  if (discardBtn) {
    discardBtn.onclick = async () => {
      if (isSaving) return;
      closeScoreSheet();
      if (state.assignmentSavedTests.length) {
        state.assignmentTests = state.assignmentSavedTests.map(t => ({ ...t }));
        state.assignmentDirty = false;
      } else {
        await loadAssignments();
      }
      renderAssignmentsTab();
      toast('Đã hoàn tác các thay đổi.');
    };
  }
  const handleSaveAssignments = async () => {
    if (isSaving) return;
    syncAssignmentsFromDom();
    if (!state.assignmentClassIds.length) {
      toast('Vui lòng chọn ít nhất 1 lớp.', 'bad');
      return;
    }
    const payload = state.assignmentTests.map((t, i) => ({
      testCode: t.testCode,
      isActive: Boolean(t.isActive),
      isRequired: Boolean(t.isRequired),
      passScore: Math.max(0, Math.min(10, Number(t.passScore) || 0)),
      sortOrder: i + 1
    }));

    isSaving = true;
    const origHtmls = saveBtns.map(b => b.innerHTML);
    saveBtns.forEach(b => {
      b.disabled = true;
      b.innerHTML = `<span class="m-spinner"></span> Đang lưu…`;
    });
    if (discardBtn) discardBtn.disabled = true;
    try {
      const res = await apiJson(`/api/classes/bulk/chapters/${encodeURIComponent(state.selectedChapterCode)}/tests`, {
        method: 'PUT',
        body: JSON.stringify({ classIds: state.assignmentClassIds, tests: payload })
      });
      if (!res.ok) {
        toast(res.data?.error || 'Không lưu được cấu hình.', 'bad');
        return;
      }
      const n = res.data?.classCount || state.assignmentClassIds.length;
      state.assignmentDirty = false;
      toast(`Đã lưu cấu hình giao bài cho ${n} lớp.`);
      await loadAssignments();
      renderAssignmentsTab();
    } finally {
      isSaving = false;
      saveBtns.forEach((b, i) => {
        if (b.isConnected) {
          b.disabled = state.assignmentClassIds.length === 0;
          b.innerHTML = origHtmls[i];
        }
      });
      if (discardBtn && discardBtn.isConnected) {
        discardBtn.disabled = false;
      }
    }
  };
  saveBtns.forEach(b => { b.onclick = handleSaveAssignments; });
}

/* ---------- 4. (Giáo viên) Tiến độ ---------- */
function exportProgressCsv(data) {
  if (!data || !data.rows?.length) return toast('Không có dữ liệu để xuất.', 'warn');
  const headers = ['Họ và tên', 'Email', 'SĐT', 'Trạng thái chương', ...data.columns.map(c => `${c.title} (>=${c.passScore})`)];
  const csvEsc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(csvEsc).join(',')];
  for (const r of data.rows) {
    const row = [
      r.fullName,
      r.email,
      `'${r.phone}`,
      r.chapterCompleted ? 'Đạt' : 'Chưa đạt',
      ...r.cells.map(cell => cell.bestScore === null ? 'Chưa làm' : String(cell.bestScore).replace('.', ','))
    ];
    lines.push(row.map(csvEsc).join(','));
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `tien-do-${data.classInfo.name}-${data.chapterCode}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast('Đã tải xuống bảng tiến độ (mở trực tiếp bằng Excel).');
}

function renderProgressTab() {
  if (!state.classes.length) {
    renderShell(`<div class="m-cmdbar"><div class="m-cmdbar-title"><h1>Tiến độ</h1><p>Theo dõi tiến độ học tập theo từng lớp và chương học.</p></div></div>
      <div class="m-card m-empty">Bạn chưa có lớp học nào. Hãy vào mục <b>Danh sách lớp</b> để tạo lớp trước.</div>`);
    return;
  }

  const activeClass = state.classes.find(c => c.id === state.selectedClassId) || state.classes[0];
  const activeChapter = state.chapters.find(ch => ch.code === state.selectedChapterCode);
  const data = state.progressData;
  const cols = data?.columns || [];
  const allRows = data?.rows || [];
  const totalCount = allRows.length;
  const completedCount = allRows.filter(r => r.chapterCompleted).length;
  const incompleteCount = totalCount - completedCount;

  const q = state.progressSearch.trim().toLowerCase();
  const rows = allRows.filter(r => {
    if (state.progressFilter === 'completed' && !r.chapterCompleted) return false;
    if (state.progressFilter === 'incomplete' && r.chapterCompleted) return false;
    if (state.progressFilter === 'not_started' && r.anyStarted) return false;
    if (!q) return true;
    return r.fullName.toLowerCase().includes(q) || r.email.toLowerCase().includes(q);
  });

  const ov = state.progressOverview;
  const ovClasses = ov?.classes?.length ? ov.classes : state.classes;
  const ovChapters = ov?.chapters?.length
    ? ov.chapters
    : state.chapters.map(ch => ({ code: ch.code, title: chapterLabel(ch) }));
  const ovCells = ov?.cells || {};

  const ovHeadCols = ovClasses.map(cl => `<th>
    <div>${esc(cl.name)}</div>
    <div class="m-ov-sub">${esc(cl.schoolYear)} · ${cl.approvedCount ?? 0} HS</div>
  </th>`).join('');

  const ovBodyRows = ovChapters.map(ch => {
    const tds = ovClasses.map(cl => {
      const cell = ovCells[`${ch.code}:${cl.id}`];
      const isSelected = cl.id === state.selectedClassId && ch.code === state.selectedChapterCode;
      if (!cell || cell.percent === null) {
        const sub = cell && cell.totalStudents === 0 ? '0 HS' : 'Chưa giao';
        return `<td><button type="button" class="m-ov-cell none${isSelected ? ' active' : ''}" data-ov-class="${cl.id}" data-ov-chapter="${esc(ch.code)}" title="Xem chi tiết ${esc(ch.title)} – lớp ${esc(cl.name)}">
          <span class="m-ov-pct">–</span>
          <span class="m-ov-meta">${sub}</span>
        </button></td>`;
      }
      const pct = Math.max(0, Math.min(100, Number(cell.percent)));
      const tone = pct >= 80 ? 'high' : pct >= 40 ? 'mid' : 'low';
      return `<td><button type="button" class="m-ov-cell ${tone}${isSelected ? ' active' : ''}" data-ov-class="${cl.id}" data-ov-chapter="${esc(ch.code)}" title="Xem chi tiết ${esc(ch.title)} – lớp ${esc(cl.name)}">
        <span class="m-ov-pct">${pct}%</span>
        <span class="m-ov-meta">(${cell.completedStudents}/${cell.totalStudents})</span>
        <span class="m-ov-bar"><i style="width:${pct}%"></i></span>
      </button></td>`;
    }).join('');
    return `<tr>
      <td class="sticky-col"><b>${esc(ch.title)}</b></td>
      ${tds}
    </tr>`;
  }).join('');

  const headCols = cols.map(c => `<th>${esc(c.title)}<div style="font-weight:500;font-size:11px">Đạt ≥ ${fmtScore(c.passScore)}${c.isRequired ? ' · Bắt buộc' : ''}</div></th>`).join('');
  const bodyRows = rows.length
    ? rows.map(r => {
        const stBadge = r.chapterCompleted
          ? `<span class="m-badge ok">✅ Đạt</span>`
          : `<span class="m-badge warn">⏳ Chưa đạt</span>`;
        const overrideBtn = r.overrideReason === 'grandfathered'
          ? `<button type="button" class="m-btn ok sm" data-override="${r.studentId}" data-enabled="0" title="Giữ mở cho học sinh cũ khi thay đổi cấu hình — bấm để gỡ">🔓 Giữ mở cũ</button>`
          : r.overrideReason
            ? `<button type="button" class="m-btn ok sm" data-override="${r.studentId}" data-enabled="0" title="Bấm để gỡ ngoại lệ">🔓 Đã mở tay</button>`
            : `<button type="button" class="m-btn secondary sm" data-override="${r.studentId}" data-enabled="1" title="Mở khóa ngoại lệ chương này">Mở tay</button>`;
        const cellHtml = r.cells.map(cell => {
          if (cell.bestScore === null) {
            return `<td><button type="button" class="m-cell-btn none" disabled>Chưa làm</button></td>`;
          }
          const cls = cell.passed ? 'passed' : 'failed';
          return `<td><button type="button" class="m-cell-btn ${cls}" data-history-stu="${r.studentId}" data-history-name="${esc(r.fullName)}" data-history-test="${esc(cell.testCode)}">${fmtScore(cell.bestScore)} <small style="font-weight:500">(${cell.attemptCount})</small></button></td>`;
        }).join('');
        return `<tr>
          <td class="sticky-col"><b>${esc(r.fullName)}</b><div style="margin-top:4px">${stBadge}</div></td>
          ${cellHtml}
          <td>${overrideBtn}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="${cols.length + 2}" class="m-empty">${cols.length === 0 ? 'Chưa bật bài test nào cho chương này (vào mục Giao bài để cấu hình).' : 'Chưa có học sinh đã duyệt hoặc không khớp bộ lọc.'}</td></tr>`;

  const hasManualClassOverride = allRows.some(r => r.overrideReason === 'teacher_override');
  const classOverrideBtns = (state.selectedChapterCode !== 'ch1' && allRows.length > 0)
    ? `<button type="button" class="m-btn ok sm" id="mOverrideClassOn">🔓 Mở khóa cả lớp</button>${hasManualClassOverride ? `<button type="button" class="m-btn warn sm" id="mOverrideClassOff">🔒 Gỡ mở cả lớp</button>` : ''}`
    : '';

  renderShell(`
    <div class="m-cmdbar">
      <div class="m-cmdbar-title">
        <h1>Tiến độ</h1>
        <p>Tổng quan tỷ lệ hoàn thành từng chương của các lớp ở bảng trên. Bấm vào một ô để xem chi tiết bên dưới.</p>
      </div>
      <div class="m-cmdbar-actions">
        ${classOverrideBtns}
        <button type="button" class="m-btn secondary" id="mExportCsv">⬇ Xuất Excel (.csv)</button>
      </div>
    </div>
    <div class="m-prog-stack">
      <section class="m-table-wrap">
        <div class="m-ov-head">
          <h2>Tổng quan tiến độ theo Chương × Lớp</h2>
          <span>Tỷ lệ học sinh đã đạt đủ bài bắt buộc của chương</span>
        </div>
        <table class="m-table m-ov-table">
          <thead><tr>
            <th class="sticky-col">Chương / Chuyên đề</th>
            ${ovHeadCols}
          </tr></thead>
          <tbody>${ovBodyRows}</tbody>
        </table>
      </section>

      <section id="mProgDetail" class="m-assign-right">
        <div class="m-assign-head">
          <div class="m-assign-head-top">
            <h2>${esc(activeChapter ? chapterLabel(activeChapter) : state.selectedChapterCode)}</h2>
            ${activeClass ? `<span class="m-target-chip">${esc(activeClass.name)} (${esc(activeClass.schoolYear)})</span>` : ''}
          </div>
          <div class="m-prog-stats">
            <span class="m-badge muted">Tổng: ${totalCount} HS</span>
            <span class="m-badge ok">✅ Đạt: ${completedCount}</span>
            <span class="m-badge warn">⏳ Chưa đạt: ${incompleteCount}</span>
          </div>
          <div class="m-prog-toolbar">
            <input class="m-field grow" id="mProgSearch" placeholder="Tìm theo họ tên hoặc email học sinh…" value="${esc(state.progressSearch)}">
            <select class="m-field" id="mProgFilter">
              <option value="all" ${state.progressFilter === 'all' ? 'selected' : ''}>Tất cả HS</option>
              <option value="completed" ${state.progressFilter === 'completed' ? 'selected' : ''}>Đã đạt chương</option>
              <option value="incomplete" ${state.progressFilter === 'incomplete' ? 'selected' : ''}>Chưa đạt chương</option>
              <option value="not_started" ${state.progressFilter === 'not_started' ? 'selected' : ''}>Chưa làm bài nào</option>
            </select>
          </div>
        </div>
        <div class="m-table-wrap">
          <table class="m-table">
            <thead><tr>
              <th class="sticky-col">Học sinh</th>
              ${headCols}
              <th>Ngoại lệ</th>
            </tr></thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
      </section>
    </div>
  `);

  root.querySelectorAll('[data-ov-class]').forEach(btn => {
    btn.onclick = async () => {
      const cid = btn.dataset.ovClass;
      const code = btn.dataset.ovChapter;
      if (cid === state.selectedClassId && code === state.selectedChapterCode) return;
      state.selectedClassId = cid;
      state.selectedChapterCode = code;
      root.querySelectorAll('[data-ov-class]').forEach(b => b.classList.toggle('active', b === btn));
      document.getElementById('mProgDetail')?.classList.add('m-panel-busy');
      await loadProgress();
      renderProgressTab();
    };
  });
  document.getElementById('mProgSearch').oninput = e => {
    state.progressSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderProgressTab();
    const next = document.getElementById('mProgSearch');
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
  };
  document.getElementById('mProgFilter').onchange = e => {
    state.progressFilter = e.target.value;
    renderProgressTab();
  };
  document.getElementById('mExportCsv').onclick = () => exportProgressCsv(data);

  const openAllBtn = document.getElementById('mOverrideClassOn');
  if (openAllBtn) {
    openAllBtn.onclick = () => {
      if (!confirm(`Mở khóa ${activeChapter ? chapterLabel(activeChapter) : state.selectedChapterCode} cho toàn bộ học sinh đã duyệt trong lớp ${activeClass ? activeClass.name : ''}?`)) return;
      withButtonLoading(openAllBtn, 'Đang mở khóa…', async () => {
        const res = await apiJson(`/api/classes/${encodeURIComponent(state.selectedClassId)}/chapters/${encodeURIComponent(state.selectedChapterCode)}/override-class`, {
          method: 'POST',
          body: JSON.stringify({ enabled: true })
        });
        if (!res.ok) return toast(res.data?.error || 'Không mở khóa được cả lớp.', 'bad');
        toast(`Đã mở khóa chương cho ${res.data?.count ?? allRows.length} học sinh.`);
        await loadProgress();
        renderProgressTab();
      });
    };
  }
  const closeAllBtn = document.getElementById('mOverrideClassOff');
  if (closeAllBtn) {
    closeAllBtn.onclick = () => {
      if (!confirm(`Gỡ mở khóa thủ công (teacher_override) của chương này cho cả lớp? Các trường hợp giữ mở cũ (grandfathered) sẽ được giữ nguyên.`)) return;
      withButtonLoading(closeAllBtn, 'Đang gỡ…', async () => {
        const res = await apiJson(`/api/classes/${encodeURIComponent(state.selectedClassId)}/chapters/${encodeURIComponent(state.selectedChapterCode)}/override-class`, {
          method: 'POST',
          body: JSON.stringify({ enabled: false })
        });
        if (!res.ok) return toast(res.data?.error || 'Không gỡ mở khóa được cả lớp.', 'bad');
        toast(`Đã gỡ mở khóa thủ công cho ${res.data?.count ?? 0} học sinh.`);
        await loadProgress();
        renderProgressTab();
      });
    };
  }

  root.querySelectorAll('[data-override]').forEach(btn => {
    btn.onclick = () => {
      const studentId = btn.dataset.override;
      const enabled = btn.dataset.enabled === '1';
      withButtonLoading(btn, 'Đang cập nhật…', async () => {
        const res = await apiJson(`/api/classes/${encodeURIComponent(state.selectedClassId)}/chapters/${encodeURIComponent(state.selectedChapterCode)}/override`, {
          method: 'POST',
          body: JSON.stringify({ studentId, enabled })
        });
        if (!res.ok) return toast(res.data?.error || 'Không cập nhật được ngoại lệ.', 'bad');
        toast(enabled ? 'Đã mở khóa ngoại lệ chương.' : 'Đã gỡ mở khóa ngoại lệ.');
        await loadProgress();
        renderProgressTab();
      });
    };
  });

  root.querySelectorAll('[data-history-stu]').forEach(btn => {
    btn.onclick = async () => {
      const studentId = btn.dataset.historyStu;
      const name = btn.dataset.historyName;
      const testCode = btn.dataset.historyTest;
      const m = openModal(
        `<div id="mHistRoot">
          <div class="m-hist-head"><h2>Lịch sử làm bài: ${esc(name)}</h2></div>
          <p style="color:var(--m-muted);display:flex;align-items:center;gap:8px;margin:0"><span class="m-spinner"></span> Đang tải lịch sử &amp; chi tiết từng câu…</p>
        </div>`,
        'xl'
      );
      const container = m.querySelector('#mHistRoot');
      const res = await apiJson(`/api/classes/${encodeURIComponent(state.selectedClassId)}/chapters/${encodeURIComponent(state.selectedChapterCode)}/students/${encodeURIComponent(studentId)}/attempts?testCode=${encodeURIComponent(testCode)}`);
      if (!container.isConnected) return;
      if (!res.ok) {
        container.innerHTML = `<div class="m-hist-head"><h2>Lịch sử làm bài: ${esc(name)}</h2></div><p class="m-empty" style="color:var(--m-bad)">${esc(res.data?.error || 'Không tải được lịch sử.')}</p>`;
        return;
      }
      const list = res.data.attempts || [];
      if (!list.length) {
        container.innerHTML = `<div class="m-hist-head"><h2>Lịch sử làm bài: ${esc(name)}</h2></div><p class="m-empty">Chưa có lượt nộp bài nào.</p>`;
        return;
      }

      const bestScore = Math.max(...list.map(a => Number(a.score || 0)));
      const testTitle = list[0]?.title || testCode;
      let selectedIdx = 0;
      let qFilter = 'all';

      const renderHistory = () => {
        const cur = list[selectedIdx] || list[0];
        const questions = Array.isArray(cur.questions) ? cur.questions : [];
        const rightCnt = questions.filter(q => q.isCorrect).length;
        const wrongCnt = questions.length - rightCnt;
        const visibleQs = questions.filter(q => {
          if (qFilter === 'wrong') return !q.isCorrect;
          if (qFilter === 'right') return q.isCorrect;
          return true;
        });

        const listHtml = list.map((a, idx) => {
          const passed = Number(a.score) >= Number(a.passScore);
          const attemptNo = list.length - idx;
          const dur = a.durationSec > 0 ? ` · ${Math.floor(a.durationSec / 60)}p ${a.durationSec % 60}s` : '';
          const dots = (Array.isArray(a.questions) ? a.questions : [])
            .map((q, qi) => `<span class="m-dot ${q.isCorrect ? 'ok' : 'bad'}" title="Câu ${qi + 1}: ${q.isCorrect ? 'Đúng' : 'Sai'}"></span>`)
            .join('');
          return `<button type="button" class="m-hist-item ${idx === selectedIdx ? 'active' : ''}" data-pick-attempt="${idx}">
            <div class="m-hist-item-top">
              <b>Lần ${attemptNo}${idx === 0 ? ' (Mới nhất)' : ''}</b>
              <span class="m-badge ${passed ? 'ok' : 'bad'}">${passed ? 'Đạt' : 'Chưa đạt'}</span>
            </div>
            <div class="m-hist-item-score">
              <b>${fmtScore(a.score)}<small style="font-size:12px;font-weight:500;color:var(--m-muted)">/10</small></b>
              <span style="font-size:12.5px;color:var(--m-muted)">${a.rightCount}/${a.totalCount} câu đúng</span>
            </div>
            <div class="m-hist-item-time">${fmtDate(a.submittedAt)}${dur}</div>
            ${dots ? `<div class="m-hist-dots">${dots}</div>` : ''}
          </button>`;
        }).join('');

        const detailQsHtml = visibleQs.length
          ? visibleQs.map((q) => {
              const origIdx = questions.indexOf(q);
              const unanswered = q.selectedIndex === null || q.selectedIndex === undefined;
              const badge = q.isCorrect
                ? `<span class="m-badge ok">✅ Đúng</span>`
                : unanswered
                  ? `<span class="m-badge warn">⚠ Bỏ trống</span>`
                  : `<span class="m-badge bad">❌ Sai</span>`;
              const optsHtml = (q.options || []).map((o, oi) => {
                const isRight = o.index === q.correctIndex;
                const isSel = o.index === q.selectedIndex;
                const cls = isRight ? 'right' : (isSel ? 'wrong' : '');
                const tag = isRight && isSel
                  ? '✔ Đúng · HS chọn'
                  : isRight
                    ? '✔ Đáp án đúng'
                    : isSel
                      ? '✘ HS chọn'
                      : '';
                return `<div class="m-hist-opt ${cls}">
                  <span><b>${'ABCDEFGH'[oi] || ''}.</b> ${o.vi}</span>
                  ${tag ? `<span class="m-hist-opt-tag">${tag}</span>` : ''}
                </div>`;
              }).join('');
              return `<div class="m-hist-q ${q.isCorrect ? 'is-ok' : 'is-bad'}">
                <div class="m-hist-q-head">Câu ${origIdx + 1}. ${q.prompt} ${badge}</div>
                <div class="m-hist-opts">${optsHtml}</div>
                ${q.explanation ? `<div class="m-hist-expl"><b>Giải thích:</b> ${q.explanation}</div>` : ''}
              </div>`;
            }).join('')
          : `<p class="m-empty">${questions.length === 0 ? 'Lượt làm bài này chưa có dữ liệu chi tiết từng câu.' : 'Không có câu hỏi nào khớp bộ lọc.'}</p>`;

        const curPassed = Number(cur.score) >= Number(cur.passScore);
        container.innerHTML = `
          <div class="m-hist-head">
            <h2>Lịch sử làm bài: ${esc(name)}</h2>
            <div class="m-hist-meta">
              <span><b>${esc(testTitle)}</b></span>
              <span class="m-badge muted">${list.length} lượt nộp</span>
              <span class="m-badge ${bestScore >= Number(cur.passScore) ? 'ok' : 'bad'}">Cao nhất: ${fmtScore(bestScore)}/10</span>
            </div>
          </div>
          <div class="m-hist-layout">
            <div class="m-hist-list">${listHtml}</div>
            <div class="m-hist-detail">
              <div class="m-hist-summary">
                <span><b>Lần ${list.length - selectedIdx}</b> · ${fmtScore(cur.score)}/10 (${cur.rightCount}/${cur.totalCount} đúng) · <span class="m-badge ${curPassed ? 'ok' : 'bad'}">${curPassed ? 'Đạt' : 'Chưa đạt'}</span></span>
                <div class="m-hist-filters">
                  <button type="button" class="m-btn sm ${qFilter === 'all' ? '' : 'secondary'}" data-qfilter="all">Tất cả (${questions.length})</button>
                  <button type="button" class="m-btn sm ${qFilter === 'wrong' ? '' : 'secondary'}" data-qfilter="wrong">Sai (${wrongCnt})</button>
                  <button type="button" class="m-btn sm ${qFilter === 'right' ? '' : 'secondary'}" data-qfilter="right">Đúng (${rightCnt})</button>
                </div>
              </div>
              ${detailQsHtml}
            </div>
          </div>`;

        container.querySelectorAll('[data-pick-attempt]').forEach(el => {
          el.onclick = () => {
            selectedIdx = Number(el.dataset.pickAttempt);
            renderHistory();
          };
        });
        container.querySelectorAll('[data-qfilter]').forEach(el => {
          el.onclick = () => {
            qFilter = el.dataset.qfilter;
            renderHistory();
          };
        });
      };

      renderHistory();
    };
  });
}

/* ---------- Boot ---------- */
async function init() {
  root.innerHTML = `<div class="m-gate"><div class="m-gate-card"><p style="margin:0;color:var(--m-muted);display:flex;align-items:center;justify-content:center;gap:8px"><span class="m-spinner"></span> Đang mở trang quản lý…</p></div></div>`;
  const me = await apiJson('/api/auth/me');
  if (!me.ok || !me.data?.user) {
    renderGate('login');
    return;
  }
  state.user = me.data.user;
  if (state.user.role !== 'admin' && state.user.role !== 'teacher') {
    renderGate('denied', `Tài khoản ${state.user.email} hiện có vai trò Học sinh, không có quyền vào trang quản lý.`);
    return;
  }

  await loadChapters();
  const params = new URLSearchParams(window.location.search);
  const allowedTabs = state.user.role === 'admin'
    ? ['teachers', 'classes', 'assignments', 'progress']
    : ['classes', 'assignments', 'progress'];
  const requestedTab = params.get('tab');
  const requestedClassId = params.get('classId');
  const requestedChapter = params.get('chapter');
  if (requestedClassId) state.selectedClassId = requestedClassId;
  if (requestedChapter && state.chapters.some(c => c.code === requestedChapter)) {
    state.selectedChapterCode = requestedChapter;
  }
  const defaultTab = state.user.role === 'admin' ? 'teachers' : 'classes';
  const initialTab = allowedTabs.includes(requestedTab) ? requestedTab : defaultTab;
  await switchTab(initialTab);
}

init();
