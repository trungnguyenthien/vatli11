/* Client xác thực Google OAuth + Backend Hono (/api/auth/*).
   Thay thế js/auth.js (Firebase Auth) cũ. Không chặn học sinh xem bài học / Đấu trường khi chưa cấu hình backend. */

const ROLE_LABEL = {
  admin: 'Quản trị viên',
  teacher: 'Giáo viên',
  student: 'Học sinh'
};

let currentUser = null;
let googleClientId = null;
let gsiPromise = null;

function escHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

async function apiJson(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    },
    ...options
  });
  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }
  return { ok: res.ok, status: res.status, data };
}

function loadGsiScript() {
  if (window.google && window.google.accounts && window.google.accounts.id) {
    return Promise.resolve();
  }
  if (!gsiPromise) {
    gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => {
        gsiPromise = null;
        reject(new Error('Không tải được Google Sign-In. Kiểm tra kết nối mạng.'));
      };
      document.head.appendChild(s);
    });
  }
  return gsiPromise;
}

async function fetchConfig() {
  if (googleClientId) return googleClientId;
  const { ok, status, data } = await apiJson('/api/auth/config');
  if (status === 404) {
    throw new Error('Không tìm thấy Backend API (/api/auth/config → 404). Hãy chạy bằng npm run dev hoặc kiểm tra cấu hình deploy Vercel.');
  }
  if (!ok) {
    throw new Error(`Backend API lỗi (HTTP ${status}) — kiểm tra log máy chủ và đủ biến môi trường (VD: DATABASE_URL).`);
  }
  if (!data || !data.googleClientId) {
    throw new Error('Máy chủ chưa cấu hình Google OAuth (GOOGLE_CLIENT_ID).');
  }
  googleClientId = data.googleClientId;
  return googleClientId;
}

async function refresh() {
  try {
    const { ok, data } = await apiJson('/api/auth/me');
    currentUser = ok && data && data.user ? data.user : null;
  } catch (_) {
    currentUser = null;
  }
  updateButton();
  return currentUser;
}

async function logout() {
  try { await apiJson('/api/auth/logout', { method: 'POST' }); } catch (_) {}
  currentUser = null;
  updateButton();
}

function updateButton() {
  const btn = document.getElementById('acctBtn');
  if (!btn) return;
  if (currentUser) {
    btn.title = `${currentUser.full_name || currentUser.email} (${ROLE_LABEL[currentUser.role] || currentUser.role})`;
    btn.setAttribute('aria-label', 'Tài khoản đã đăng nhập');
    btn.style.outline = '2px solid var(--ok, #16a34a)';
    btn.style.outlineOffset = '-2px';
  } else {
    btn.title = 'Đăng nhập bằng Google';
    btn.setAttribute('aria-label', 'Đăng nhập');
    btn.style.outline = '';
    btn.style.outlineOffset = '';
  }
}

function ensureButton() {
  if (document.getElementById('acctBtn')) return;
  const themeBtn = document.getElementById('themeBtn');
  if (!themeBtn || !themeBtn.parentNode) return;
  const b = document.createElement('button');
  b.id = 'acctBtn';
  b.className = 'icon-btn';
  b.textContent = '👤';
  b.onclick = () => openModal();
  themeBtn.parentNode.insertBefore(b, themeBtn);
  updateButton();
}

function closeModal() {
  const el = document.getElementById('vl11AuthModal');
  if (el) el.remove();
}

function setMsg(text, isError) {
  const el = document.getElementById('vl11AuthMsg');
  if (!el) return;
  el.style.color = isError ? 'var(--bad, #dc2626)' : 'var(--ok, #16a34a)';
  el.textContent = text;
}

async function handleGoogleCredential(response) {
  if (!response || !response.credential) {
    setMsg('Không nhận được mã xác thực từ Google.', true);
    return;
  }
  setMsg('Đang đăng nhập…', false);
  try {
    const { ok, data } = await apiJson('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential: response.credential })
    });
    if (!ok || !data || !data.user) {
      setMsg((data && data.error) || 'Đăng nhập thất bại. Vui lòng thử lại.', true);
      return;
    }
    currentUser = data.user;
    updateButton();
    closeModal();
  } catch (_) {
    setMsg('Không thể kết nối máy chủ. Vui lòng thử lại.', true);
  }
}

async function openModal() {
  closeModal();
  const modal = document.createElement('div');
  modal.id = 'vl11AuthModal';
  modal.className = 'modal';

  if (currentUser) {
    const roleText = ROLE_LABEL[currentUser.role] || currentUser.role;
    modal.innerHTML = `<div class="modal-box">
      <h3 style="margin-top:0">👤 Tài khoản</h3>
      <p style="margin:0"><b>${escHtml(currentUser.full_name || currentUser.email)}</b></p>
      <p style="margin:4px 0 12px;color:var(--mute)">${escHtml(currentUser.email)} · <b style="color:var(--brand)">${escHtml(roleText)}</b></p>
      <p id="vl11AuthMsg" style="min-height:1.2em;margin:8px 0"></p>
      <div class="modal-btns">
        <button type="button" class="btn ghost" id="vl11AuthClose">Đóng</button>
        <button type="button" class="btn" id="vl11AuthLogout" style="background:var(--bad, #dc2626)">Đăng xuất</button>
      </div>
    </div>`;
    document.body.appendChild(modal);
    modal.onclick = e => { if (e.target === modal) closeModal(); };
    modal.querySelector('#vl11AuthClose').onclick = closeModal;
    modal.querySelector('#vl11AuthLogout').onclick = async () => {
      await logout();
      closeModal();
    };
    return;
  }

  modal.innerHTML = `<div class="modal-box">
    <h3 style="margin-top:0">Đăng nhập bằng Google</h3>
    <p style="margin:0 0 14px;color:var(--mute);font-size:14px">Dùng tài khoản Google để xác thực học sinh / giáo viên.</p>
    <div id="vl11GsiBtn" style="display:flex;justify-content:center;min-height:44px"></div>
    <p id="vl11AuthMsg" style="min-height:1.2em;margin:10px 0 0;font-size:14px"></p>
    <div class="modal-btns"><button type="button" class="btn ghost" id="vl11AuthClose">Đóng</button></div>
  </div>`;
  document.body.appendChild(modal);
  modal.onclick = e => { if (e.target === modal) closeModal(); };
  modal.querySelector('#vl11AuthClose').onclick = closeModal;

  try {
    const clientId = await fetchConfig();
    await loadGsiScript();
    const container = modal.querySelector('#vl11GsiBtn');
    if (!container) return;
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: handleGoogleCredential
    });
    window.google.accounts.id.renderButton(container, {
      theme: 'outline',
      size: 'large',
      shape: 'pill',
      text: 'signin_with',
      locale: 'vi'
    });
  } catch (err) {
    setMsg((err && err.message) || 'Không khởi tạo được đăng nhập Google.', true);
  }
}

window.VL11Auth = {
  getUser: () => currentUser,
  refresh,
  logout,
  openModal
};

ensureButton();
refresh();
