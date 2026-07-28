const API_BASE = '/menu';

function menuAsset(u) {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('/menu/')) return u;
  if (u.startsWith('/')) return '/menu' + u;
  return u;
}
async function api(url, options = {}) {
  const isForm = options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };
  if (!isForm) headers['Content-Type'] = 'application/json';
  const res = await fetch((url.startsWith('/api') ? API_BASE + url : url), {
    credentials: 'include',
    ...options,
    headers
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '请求失败');
  return data;
}

function money(n) {
  return `¥${Number(n || 0).toFixed(2)}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const els = {
  loginCard: document.getElementById('loginCard'),
  dash: document.getElementById('dash'),
  password: document.getElementById('password'),
  loginBtn: document.getElementById('loginBtn'),
  loginError: document.getElementById('loginError'),
  logoutBtn: document.getElementById('logoutBtn'),
  sessionInfo: document.getElementById('sessionInfo'),
  lockBtn: document.getElementById('lockBtn'),
  unlockBtn: document.getElementById('unlockBtn'),
  newSessionBtn: document.getElementById('newSessionBtn'),
  adminSummary: document.getElementById('adminSummary'),
  adminMenu: document.getElementById('adminMenu'),
  addForm: document.getElementById('addForm'),
  dishName: document.getElementById('dishName'),
  dishPrice: document.getElementById('dishPrice'),
  dishCategory: document.getElementById('dishCategory'),
  dishImage: document.getElementById('dishImage'),
  dishImagePreview: document.getElementById('dishImagePreview')
};

function showDash() {
  els.loginCard.classList.add('hidden');
  els.dash.classList.remove('hidden');
}

function showLogin() {
  els.loginCard.classList.remove('hidden');
  els.dash.classList.add('hidden');
}

function thumb(item) {
  if (item.image) {
    return `<img class="admin-thumb" src="${escapeHtml(menuAsset(item.image))}" alt="${escapeHtml(item.name)}" />`;
  }
  return `<div class="admin-thumb placeholder">暂无图片</div>`;
}

function renderDashboard(data) {
  const s = data.session;
  els.sessionInfo.textContent = s
    ? `${s.title} · ${s.status === 'open' ? '开放中' : '已锁定'} · 已提交 ${data.summary.orderCount} 人`
    : '暂无场次';

  const summary = data.summary;
  if (!summary.orderCount) {
    els.adminSummary.innerHTML = '<span class="muted">还没有人提交</span>';
  } else {
    const dishes = summary.byDish
      .map((d) => `<div class="summary-dish"><span>${escapeHtml(d.name)} × ${d.qty}</span><span>${money(d.subtotal)}</span></div>`)
      .join('');
    const people = summary.byPerson
      .map((p) => {
        const items = p.items.map((i) => `${escapeHtml(i.name)}×${i.qty}`).join('、');
        return `<div class="person-block"><strong>${escapeHtml(p.nickname)}</strong><div class="tiny">${items}${p.note ? ` · ${escapeHtml(p.note)}` : ''}</div><div class="tiny">${money(p.total)}</div></div>`;
      })
      .join('');
    els.adminSummary.innerHTML = `
      <div style="margin-bottom:10px"><strong>按菜合计</strong>（共 ${money(summary.grandTotal)}）</div>
      ${dishes}
      <div style="margin:14px 0 8px"><strong>按人明细</strong></div>
      ${people}
    `;
  }

  els.adminMenu.innerHTML = data.menu
    .map((item) => {
      const status = item.available ? '上架中' : '已下架';
      return `<div class="menu-admin-item">
        <div class="admin-dish">
          ${thumb(item)}
          <div>
            <div class="item-name">${escapeHtml(item.name)}</div>
            <div class="item-price">${escapeHtml(item.category)} · ${money(item.price)} · ${status}</div>
            <div class="admin-actions">
              <button class="btn" data-toggle="${item.id}" data-available="${item.available ? '0' : '1'}">${item.available ? '下架' : '上架'}</button>
              <label class="btn ghost file-btn">
                换图片 / 拍照
                <input type="file" accept="image/*" data-upload="${item.id}" class="file-input-overlay" />
              </label>
            </div>
          </div>
        </div>
      </div>`;
    })
    .join('');
}

async function refresh() {
  const data = await api('/api/admin/dashboard');
  showDash();
  renderDashboard(data);
}

els.dishImage.addEventListener('change', () => {
  const file = els.dishImage.files && els.dishImage.files[0];
  if (!file) {
    els.dishImagePreview.classList.add('hidden');
    els.dishImagePreview.innerHTML = '';
    return;
  }
  const url = URL.createObjectURL(file);
  els.dishImagePreview.innerHTML = `<img src="${url}" alt="预览" />`;
  els.dishImagePreview.classList.remove('hidden');
});

els.loginBtn.addEventListener('click', async () => {
  els.loginError.classList.add('hidden');
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: els.password.value })
    });
    await refresh();
  } catch (err) {
    els.loginError.textContent = err.message;
    els.loginError.classList.remove('hidden');
  }
});

els.logoutBtn.addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' });
  showLogin();
});

els.lockBtn.addEventListener('click', async () => {
  await api('/api/admin/session/lock', { method: 'POST', body: '{}' });
  await refresh();
});

els.unlockBtn.addEventListener('click', async () => {
  await api('/api/admin/session/unlock', { method: 'POST', body: '{}' });
  await refresh();
});

els.newSessionBtn.addEventListener('click', async () => {
  const title = prompt('新场次名称', '新场次点餐') || '新场次点餐';
  await api('/api/admin/session/new', {
    method: 'POST',
    body: JSON.stringify({ title })
  });
  await refresh();
});

els.addForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    let image = '';
    const file = els.dishImage.files && els.dishImage.files[0];
    if (file) {
      const form = new FormData();
      form.append('image', file);
      const uploaded = await api('/api/admin/upload', { method: 'POST', body: form });
      image = uploaded.url;
    }
    await api('/api/admin/menu', {
      method: 'POST',
      body: JSON.stringify({
        name: els.dishName.value.trim(),
        price: Number(els.dishPrice.value),
        category: els.dishCategory.value.trim() || '其他',
        image
      })
    });
    els.dishName.value = '';
    els.dishPrice.value = '';
    els.dishImage.value = '';
    els.dishImagePreview.classList.add('hidden');
    els.dishImagePreview.innerHTML = '';
    await refresh();
  } catch (err) {
    alert(err.message);
  }
});

els.adminMenu.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-toggle]');
  if (!btn) return;
  const id = btn.dataset.toggle;
  const available = btn.dataset.available === '1';
  await api(`/api/admin/menu/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ available })
  });
  await refresh();
});

els.adminMenu.addEventListener('change', async (e) => {
  const input = e.target.closest('input[data-upload]');
  if (!input || !input.files || !input.files[0]) return;
  const id = input.dataset.upload;
  try {
    const form = new FormData();
    form.append('image', input.files[0]);
    await api(`/api/admin/menu/${id}/image`, { method: 'POST', body: form });
    await refresh();
  } catch (err) {
    alert(err.message);
  } finally {
    input.value = '';
  }
});

api('/api/admin/me')
  .then((data) => (data.ok ? refresh() : showLogin()))
  .catch(() => showLogin());

setInterval(() => {
  if (!els.dash.classList.contains('hidden')) refresh().catch(() => {});
}, 3000);
