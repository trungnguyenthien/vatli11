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

function notifyAuthChange() {
  try {
    window.dispatchEvent(new CustomEvent('vl11:auth-changed', { detail: { user: currentUser } }));
  } catch (_) {}
}

async function refresh() {
  try {
    const { ok, data } = await apiJson('/api/auth/me');
    currentUser = ok && data && data.user ? data.user : null;
  } catch (_) {
    currentUser = null;
  }
  updateButton();
  notifyAuthChange();
  return currentUser;
}

async function logout() {
  try { await apiJson('/api/auth/logout', { method: 'POST' }); } catch (_) {}
  currentUser = null;
  updateButton();
  notifyAuthChange();
}

function updateButton() {
  const btn = document.getElementById('acctBtn');
  if (!btn) return;
  if (currentUser) {
    const roleLabel = currentUser.is_super_admin ? 'Super Admin' : (ROLE_LABEL[currentUser.role] || currentUser.role);
    btn.title = `${currentUser.full_name || currentUser.email} (${roleLabel})`;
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

function onModalKeydown(e) {
  if (e.key === 'Escape') closeModal();
}

function closeModal() {
  document.removeEventListener('keydown', onModalKeydown);
  const el = document.getElementById('vl11AuthModal');
  if (el) el.remove();
}

function setMsg(text, isError) {
  const el = document.getElementById('vl11AuthMsg');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('is-err', 'is-ok');
  if (text) {
    el.classList.add(isError ? 'is-err' : 'is-ok');
  }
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
    notifyAuthChange();
    closeModal();
  } catch (_) {
    setMsg('Không thể kết nối máy chủ. Vui lòng thử lại.', true);
  }
}

function avatarHtml(user) {
  const label = (user.full_name || user.email || 'U').trim();
  const initial = escHtml(label.charAt(0).toUpperCase());
  if (user.avatar_url) {
    return `<div class="auth-avatar"><img src="${escHtml(user.avatar_url)}" alt="${escHtml(label)}" referrerpolicy="no-referrer" onerror="this.remove();this.parentNode.textContent='${initial}'"></div>`;
  }
  return `<div class="auth-avatar">${initial}</div>`;
}

async function openModal() {
  closeModal();
  const modal = document.createElement('div');
  modal.id = 'vl11AuthModal';
  modal.className = 'auth-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const closeBtnHtml = `<button type="button" class="auth-close" id="vl11AuthClose" aria-label="Đóng" title="Đóng">×</button>`;

  if (currentUser) {
    const roleText = currentUser.is_super_admin ? 'Super Admin' : (ROLE_LABEL[currentUser.role] || currentUser.role);
    const manageBtn = (currentUser.role === 'admin' || currentUser.role === 'teacher')
      ? `<a class="btn" href="/manage" style="width:100%;justify-content:center;margin-top:18px;box-sizing:border-box">⚙ Trang quản lý</a>`
      : '';
    modal.innerHTML = `<div class="auth-card">
      ${closeBtnHtml}
      <div class="auth-profile">
        ${avatarHtml(currentUser)}
        <h3 class="auth-title">${escHtml(currentUser.full_name || currentUser.email)}</h3>
        <p class="auth-sub">${escHtml(currentUser.email)}</p>
        <span class="auth-role">${escHtml(roleText)}</span>
      </div>
      <p id="vl11AuthMsg" class="auth-msg"></p>
      ${manageBtn}
      <button type="button" class="auth-logout" id="vl11AuthLogout">Đăng xuất</button>
    </div>`;
    document.body.appendChild(modal);
    document.addEventListener('keydown', onModalKeydown);
    modal.onclick = e => { if (e.target === modal) closeModal(); };
    modal.querySelector('#vl11AuthClose').onclick = closeModal;
    modal.querySelector('#vl11AuthLogout').onclick = async () => {
      await logout();
      closeModal();
    };
    return;
  }

  modal.innerHTML = `<div class="auth-card">
    ${closeBtnHtml}
    <div class="auth-logo" aria-hidden="true">⚛</div>
    <h3 class="auth-title">Đăng nhập</h3>
    <p class="auth-sub">Học Vật lí 11 · THPT Nguyễn Hữu Huân</p>
    <p class="auth-desc">Dùng tài khoản Google để xác thực học sinh / giáo viên và đồng bộ kết quả học tập.</p>
    <div id="vl11GsiBtn" class="auth-gsi"></div>
    <p id="vl11AuthMsg" class="auth-msg"></p>
    <p class="auth-foot">Bằng việc đăng nhập, bạn đồng ý với <a href="terms.html">Điều khoản</a> và <a href="privacy.html">Chính sách bảo mật</a>.</p>
  </div>`;
  document.body.appendChild(modal);
  document.addEventListener('keydown', onModalKeydown);
  modal.onclick = e => { if (e.target === modal) closeModal(); };
  modal.querySelector('#vl11AuthClose').onclick = closeModal;

  try {
    const clientId = await fetchConfig();
    await loadGsiScript();
    const container = modal.querySelector('#vl11GsiBtn');
    if (!container) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: handleGoogleCredential
    });
    window.google.accounts.id.renderButton(container, {
      theme: isDark ? 'filled_black' : 'outline',
      size: 'large',
      shape: 'pill',
      text: 'signin_with',
      locale: 'vi',
      width: 280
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
