const root = document.getElementById('joinRoot');

if (localStorage.getItem('vl_theme') === 'dark') {
  document.documentElement.dataset.theme = 'dark';
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function getToken() {
  const m = /^\/join\/([^/?#]+)/.exec(location.pathname);
  return m ? decodeURIComponent(m[1]) : '';
}

async function apiJson(url, opts = {}) {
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

function normalizePhone(raw) {
  return String(raw ?? '').replace(/[\s.\-()]/g, '').replace(/^\+?84/, '0');
}

function validateVnPhone(raw) {
  const phone = normalizePhone(raw);
  if (!phone) return { ok: false, phone, error: 'Vui lòng nhập số điện thoại.' };
  if (!/^0\d{9}$/.test(phone)) {
    return { ok: false, phone, error: 'Số điện thoại phải gồm đúng 10 chữ số, bắt đầu bằng số 0.' };
  }
  if (!/^0[35789]\d{8}$/.test(phone)) {
    return { ok: false, phone, error: 'Đầu số chưa đúng chuẩn di động Việt Nam (03, 05, 07, 08, 09).' };
  }
  if (/^0[35789](\d)\1{7}$/.test(phone)) {
    return { ok: false, phone, error: 'Số điện thoại không hợp lệ (các chữ số cuối lặp giống nhau).' };
  }
  return { ok: true, phone, error: '' };
}

function classHeaderHtml(info) {
  return `<div class="auth-logo" aria-hidden="true">⚛</div>
    <h2 style="text-align:center;margin:0">Đăng ký vào lớp ${esc(info.name)}</h2>
    <p style="text-align:center;color:var(--mute);margin:4px 0 0;font-size:13.5px">Học Vật lí 11 · Xác thực bằng Google Account</p>
    <div class="join-meta">
      <div><b>Lớp:</b> ${esc(info.name)} · <b>Năm học:</b> ${esc(info.schoolYear)}</div>
      ${info.schoolName ? `<div><b>Trường:</b> ${esc(info.schoolName)}</div>` : ''}
      <div><b>Giáo viên:</b> ${esc(info.teacherName)}</div>
    </div>`;
}

async function renderJoin() {
  const token = getToken();
  if (!token) {
    root.innerHTML = `<h2>Đường link không hợp lệ</h2><p style="color:var(--mute)">Vui lòng mở lại đúng đường link đăng ký do giáo viên gửi.</p><a class="btn" href="/">Về trang chủ</a>`;
    return;
  }

  const [inviteRes, meRes] = await Promise.all([
    apiJson(`/api/classes/invite/${encodeURIComponent(token)}`),
    apiJson('/api/auth/me')
  ]);

  if (!inviteRes.ok || !inviteRes.data?.classInfo) {
    root.innerHTML = `<h2>Không tìm thấy lớp học</h2><p style="color:var(--bad)">${esc(inviteRes.data?.error || 'Đường link đăng ký không tồn tại hoặc đã bị thay đổi.')}</p><a class="btn ghost" href="/">Về trang chủ</a>`;
    return;
  }

  const info = inviteRes.data.classInfo;
  const member = inviteRes.data.membership;
  const user = meRes.ok && meRes.data?.user ? meRes.data.user : null;

  if (!user) {
    root.innerHTML = `${classHeaderHtml(info)}
      ${!info.inviteOpen ? '<p style="color:var(--bad);font-size:14px">⚠ Lớp học hiện đang tạm khóa nhận đăng ký mới. Nếu em đã từng gửi yêu cầu và cần bổ sung, hãy đăng nhập Google để tiếp tục.</p>' : '<p style="font-size:14px;color:var(--mute);text-align:center">Bước 1: Đăng nhập bằng tài khoản Google của em.</p>'}
      <div id="joinGsi" style="display:flex;justify-content:center;min-height:44px;margin:14px 0"></div>
      <p id="joinErr" class="join-err"></p>
      <p style="text-align:center;margin:14px 0 0;font-size:13px"><a href="/">← Về trang chủ</a></p>`;
    try {
      const cfg = await apiJson('/api/auth/config');
      if (!cfg.ok || !cfg.data?.googleClientId) {
        throw new Error('Máy chủ chưa cấu hình Google OAuth.');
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
            const el = document.getElementById('joinErr');
            if (el) el.textContent = r.data?.error || 'Đăng nhập thất bại.';
            return;
          }
          renderJoin();
        }
      });
      window.google.accounts.id.renderButton(document.getElementById('joinGsi'), {
        theme: isDark ? 'filled_black' : 'outline',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        locale: 'vi',
        width: 280
      });
    } catch (err) {
      const el = document.getElementById('joinErr');
      if (el) el.textContent = err?.message || 'Không khởi tạo được Google Sign-In.';
    }
    return;
  }

  if (member?.status === 'approved') {
    root.innerHTML = `${classHeaderHtml(info)}
      <div class="join-ok">✅ <b>Em đã được cho vào lớp ${esc(info.name)}!</b><br>Tài khoản: ${esc(user.email)}</div>
      <div style="display:flex;gap:10px;justify-content:center;margin-top:16px">
        <a class="btn" href="/">Bắt đầu học →</a>
      </div>`;
    return;
  }

  if (member?.status === 'removed') {
    root.innerHTML = `${classHeaderHtml(info)}
      <p style="color:var(--bad);font-size:14px">Tài khoản <b>${esc(user.email)}</b> hiện đã bị gỡ khỏi lớp. Vui lòng liên hệ giáo viên phụ trách để được hỗ trợ.</p>
      <a class="btn ghost" href="/">← Về trang chủ</a>`;
    return;
  }

  if (!info.inviteOpen && member?.status !== 'needs_revision') {
    root.innerHTML = `${classHeaderHtml(info)}
      <p style="color:var(--bad);font-size:14px">Lớp học hiện đang tạm khóa nhận đăng ký mới. Vui lòng liên hệ giáo viên phụ trách.</p>
      <a class="btn ghost" href="/">← Về trang chủ</a>`;
    return;
  }

  const statusHtml = member?.status === 'needs_revision'
    ? `<div class="join-note"><b>⚠ Giáo viên yêu cầu bổ sung thông tin:</b><br>${esc(member.revisionNote || '')}</div>`
    : member?.status === 'pending'
      ? `<div class="join-ok" style="color:var(--ink)">⏳ <b>Đã gửi yêu cầu, đang chờ giáo viên duyệt.</b><br>Nếu cần sửa Họ tên hoặc SĐT, em có thể cập nhật và gửi lại bên dưới.</div>`
      : '';

  root.innerHTML = `${classHeaderHtml(info)}
    ${statusHtml}
    <form id="joinForm">
      <div class="join-row">
        <label>Email Google (tự động gắn, không thể sửa)</label>
        <input class="fld" value="${esc(user.email)}" disabled>
      </div>
      <div class="join-row">
        <label for="jFullName">Họ và tên đầy đủ *</label>
        <input class="fld" id="jFullName" name="fullName" required minlength="2" maxlength="80" autocomplete="off" placeholder="Ví dụ: Nguyễn Văn An" value="${esc(member?.fullName || '')}">
      </div>
      <div class="join-row">
        <label for="jPhone">Số điện thoại di động (10 số: 03, 05, 07, 08, 09) *</label>
        <input class="fld" id="jPhone" name="phone" type="tel" required inputmode="tel" maxlength="16" autocomplete="off" placeholder="Ví dụ: 0912345678" value="${esc(member?.phone || '')}">
        <small id="jPhoneErr" style="color:var(--bad);font-size:12.5px;min-height:1em"></small>
      </div>
      <p id="joinErr" class="join-err"></p>
      <button type="submit" class="btn" style="width:100%;justify-content:center;margin-top:14px">
        ${member?.status === 'needs_revision' ? 'Gửi lại thông tin cho giáo viên' : member?.status === 'pending' ? 'Cập nhật yêu cầu' : 'Gửi yêu cầu vào lớp'}
      </button>
    </form>
    <p style="display:flex;justify-content:space-between;gap:8px;margin:16px 0 0;font-size:13px">
      <a href="/">← Về trang chủ</a>
      <button type="button" id="joinSwitch" style="background:none;border:0;color:var(--brand);font:inherit;font-weight:600;cursor:pointer;padding:0">Đổi tài khoản Google</button>
    </p>`;

  document.getElementById('joinSwitch').onclick = async () => {
    await apiJson('/api/auth/logout', { method: 'POST' });
    renderJoin();
  };

  const form = document.getElementById('joinForm');
  const phoneInput = document.getElementById('jPhone');
  const phoneErr = document.getElementById('jPhoneErr');

  const checkPhoneField = () => {
    const res = validateVnPhone(phoneInput.value);
    phoneErr.textContent = res.ok ? '' : res.error;
    phoneInput.style.borderColor = res.ok || !phoneInput.value.trim() ? '' : 'var(--bad)';
    return res;
  };
  phoneInput.addEventListener('blur', checkPhoneField);
  phoneInput.addEventListener('input', () => {
    if (phoneErr.textContent) checkPhoneField();
  });

  form.onsubmit = async e => {
    e.preventDefault();
    const errEl = document.getElementById('joinErr');
    const btn = form.querySelector('button[type="submit"]');
    errEl.textContent = '';

    const fullName = form.elements.fullName.value.trim().replace(/\s+/g, ' ');
    if (fullName.length < 2) {
      errEl.textContent = 'Vui lòng nhập đầy đủ họ và tên (ít nhất 2 ký tự).';
      form.elements.fullName.focus();
      return;
    }

    const phoneCheck = checkPhoneField();
    if (!phoneCheck.ok) {
      phoneInput.focus();
      return;
    }

    btn.disabled = true;
    const res = await apiJson(`/api/classes/join/${encodeURIComponent(token)}`, {
      method: 'POST',
      body: JSON.stringify({
        fullName,
        phone: phoneCheck.phone
      })
    });
    btn.disabled = false;
    if (!res.ok) {
      errEl.textContent = res.data?.error || 'Không gửi được yêu cầu.';
      return;
    }
    renderJoin();
  };
}

renderJoin();
