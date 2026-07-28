const API_BASE = '/menu';

function menuAsset(u) {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('/menu/')) return u;
  if (u.startsWith('/')) return '/menu' + u;
  return u;
}
const CLIENT_KEY = 'food_order_client_id';
const NICK_KEY = 'food_order_nickname';
const CART_KEY = 'food_order_cart';

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getClientId() {
  let id = localStorage.getItem(CLIENT_KEY);
  if (!id) {
    id = uuid();
    localStorage.setItem(CLIENT_KEY, id);
  }
  return id;
}

function loadLocalCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveLocalCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}

const state = {
  clientId: getClientId(),
  nickname: localStorage.getItem(NICK_KEY) || '',
  menu: [],
  cart: loadLocalCart(),
  session: null,
  summary: null,
  myOrder: null,
  joined: false,
  hydratedFromOrder: false
};

const els = {
  joinCard: document.getElementById('joinCard'),
  orderMain: document.getElementById('orderMain'),
  cartBar: document.getElementById('cartBar'),
  nickname: document.getElementById('nickname'),
  joinBtn: document.getElementById('joinBtn'),
  menuList: document.getElementById('menuList'),
  summaryBox: document.getElementById('summaryBox'),
  sessionMeta: document.getElementById('sessionMeta'),
  lockHint: document.getElementById('lockHint'),
  cartText: document.getElementById('cartText'),
  cartSubText: document.getElementById('cartSubText'),
  cartBadge: document.getElementById('cartBadge'),
  openCartBtn: document.getElementById('openCartBtn'),
  openCartPrimaryBtn: document.getElementById('openCartPrimaryBtn'),
  cartDrawer: document.getElementById('cartDrawer'),
  cartMask: document.getElementById('cartMask'),
  closeCartBtn: document.getElementById('closeCartBtn'),
  cartList: document.getElementById('cartList'),
  othersCartList: document.getElementById('othersCartList'),
  cartTotal: document.getElementById('cartTotal'),
  othersCartTotal: document.getElementById('othersCartTotal'),
  orderNote: document.getElementById('orderNote'),
  confirmBtn: document.getElementById('confirmBtn'),
  confirmModal: document.getElementById('confirmModal'),
  confirmMask: document.getElementById('confirmMask'),
  confirmList: document.getElementById('confirmList'),
  confirmNote: document.getElementById('confirmNote'),
  confirmTotal: document.getElementById('confirmTotal'),
  cancelConfirmBtn: document.getElementById('cancelConfirmBtn'),
  submitBtn: document.getElementById('submitBtn')
};

els.nickname.value = state.nickname;

async function api(url, options) {
  const res = await fetch((url.startsWith('/api') ? API_BASE + url : url), {
    headers: { 'Content-Type': 'application/json' },
    ...options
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

function thumbHtml(image, name) {
  if (image) {
    return `<img class="dish-thumb" src="${escapeHtml(menuAsset(image))}" alt="${escapeHtml(name)}" loading="lazy" />`;
  }
  return `<div class="dish-thumb placeholder">暂无图片</div>`;
}

function cartEntries() {
  return Object.entries(state.cart)
    .filter(([, qty]) => qty > 0)
    .map(([id, qty]) => {
      const item = state.menu.find((m) => m.id === id);
      return { id, qty, item };
    })
    .filter((e) => e.item);
}

function cartTotals() {
  const entries = cartEntries();
  const totalQty = entries.reduce((s, e) => s + e.qty, 0);
  const totalPrice = entries.reduce((s, e) => s + e.qty * (e.item?.price || 0), 0);
  return { entries, totalQty, totalPrice };
}

function setCartQty(id, qty) {
  const next = Math.max(0, Math.min(99, qty));
  if (next <= 0) delete state.cart[id];
  else state.cart[id] = next;
  saveLocalCart(state.cart);
  renderAll();
}

function openDrawer(el) {
  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
}

function closeDrawer(el) {
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
}

function renderCartBar() {
  const { totalQty, totalPrice } = cartTotals();
  const locked = state.session?.status !== 'open';
  const othersCount = (state.summary?.byPerson || []).length;
  if (!totalQty) {
    els.cartText.textContent = othersCount ? `购物车是空的 · ${othersCount} 人已提交` : '购物车是空的';
    els.cartSubText.textContent = othersCount ? '点开可看大家已点' : '可一次选择多道菜';
    els.cartBadge.classList.add('hidden');
  } else {
    els.cartText.textContent = `已选 ${totalQty} 份 · ${money(totalPrice)}`;
    els.cartSubText.textContent = othersCount ? `另有 ${othersCount} 人已提交，点开一起看` : '点击查看购物车明细';
    els.cartBadge.textContent = String(totalQty);
    els.cartBadge.classList.remove('hidden');
  }
  els.openCartPrimaryBtn.disabled = locked;
  els.confirmBtn.disabled = locked || !totalQty;
  els.submitBtn.disabled = locked || !totalQty;
}

function renderOthersInCart() {
  const people = state.summary?.byPerson || [];
  if (!els.othersCartList) return;
  if (!people.length) {
    els.othersCartList.innerHTML = '<div class="muted">还没有人提交，提交后会出现在这里</div>';
    if (els.othersCartTotal) els.othersCartTotal.textContent = money(0);
    return;
  }

  const myPid = state.myOrder?.participant_id;
  els.othersCartList.innerHTML = people
    .map((p) => {
      const isMe = myPid && p.participant_id === myPid;
      const items = (p.items || [])
        .map((item) => {
          return `<div class="cart-item">
            ${thumbHtml(item.image, item.name)}
            <div class="menu-meta">
              <div>
                <div class="item-name">${escapeHtml(item.name)}</div>
                <div class="tiny">${money(item.price)} · ×${item.qty}</div>
              </div>
              <div class="item-price">${money(item.price * item.qty)}</div>
            </div>
          </div>`;
        })
        .join('');
      return `<div class="person-cart-block">
        <div class="person-head">
          <strong>${escapeHtml(p.nickname)}${isMe ? '<span class="me-tag">我</span>' : ''}</strong>
          <span class="tiny">${money(p.total)}</span>
        </div>
        ${items}
        ${p.note ? `<div class="tiny">备注：${escapeHtml(p.note)}</div>` : ''}
      </div>`;
    })
    .join('');

  if (els.othersCartTotal) {
    els.othersCartTotal.textContent = money(state.summary?.grandTotal || 0);
  }
}

function renderCartDrawer() {
  const total = renderCartList(els.cartList, true);
  els.cartTotal.textContent = money(total);
  renderOthersInCart();
}

function renderMenu() {
  const locked = state.session?.status !== 'open';
  els.lockHint.classList.toggle('hidden', !locked);
  const groups = {};
  for (const item of state.menu) {
    groups[item.category] = groups[item.category] || [];
    groups[item.category].push(item);
  }
  els.menuList.innerHTML = Object.entries(groups)
    .map(([category, items]) => {
      const rows = items
        .map((item) => {
          const qty = state.cart[item.id] || 0;
          return `<article class="menu-item">
            ${thumbHtml(item.image, item.name)}
            <div class="menu-meta">
              <div>
                <div class="item-name">${escapeHtml(item.name)}</div>
                <div class="item-price">${money(item.price)}</div>
              </div>
              <div class="qty">
                <button data-action="dec" data-id="${item.id}" ${locked ? 'disabled' : ''}>−</button>
                <span>${qty}</span>
                <button data-action="inc" data-id="${item.id}" ${locked ? 'disabled' : ''}>+</button>
              </div>
            </div>
          </article>`;
        })
        .join('');
      return `<div class="category-title">${escapeHtml(category)}</div>${rows}`;
    })
    .join('');
}

function renderCartList(target, withControls) {
  const { entries, totalPrice } = cartTotals();
  if (!entries.length) {
    target.innerHTML = '<div class="muted">还没有选择菜品，去菜单里加点吧</div>';
    return totalPrice;
  }
  const locked = state.session?.status !== 'open';
  target.innerHTML = entries
    .map(({ id, qty, item }) => {
      const controls = withControls
        ? `<div class="qty">
            <button data-cart-action="dec" data-id="${id}" ${locked ? 'disabled' : ''}>−</button>
            <span>${qty}</span>
            <button data-cart-action="inc" data-id="${id}" ${locked ? 'disabled' : ''}>+</button>
          </div>`
        : `<div class="item-price">× ${qty}</div>`;
      return `<div class="cart-item">
        ${thumbHtml(item.image, item.name)}
        <div class="menu-meta">
          <div>
            <div class="item-name">${escapeHtml(item.name)}</div>
            <div class="tiny">${money(item.price)} · 小计 ${money(item.price * qty)}</div>
          </div>
          ${controls}
        </div>
      </div>`;
    })
    .join('');
  return totalPrice;
}

function renderCartDrawer() {
  const total = renderCartList(els.cartList, true);
  els.cartTotal.textContent = money(total);
}

function renderConfirm() {
  const total = renderCartList(els.confirmList, false);
  els.confirmTotal.textContent = money(total);
  const note = els.orderNote.value.trim();
  els.confirmNote.textContent = note ? `备注：${note}` : '无整单备注';
}

function renderSummary() {
  const summary = state.summary;
  if (!summary || !summary.orderCount) {
    els.summaryBox.innerHTML = '<span class="muted">暂无人提交</span>';
    return;
  }
  const dishes = summary.byDish
    .map((d) => `<div class="summary-dish"><span>${escapeHtml(d.name)} × ${d.qty}</span><span>${money(d.subtotal)}</span></div>`)
    .join('');
  const people = summary.byPerson
    .map((p) => {
      const items = p.items.map((i) => `${escapeHtml(i.name)}×${i.qty}`).join('、');
      return `<div class="person-block"><strong>${escapeHtml(p.nickname)}</strong><div class="tiny">${items}${p.note ? ` · ${escapeHtml(p.note)}` : ''}</div><div class="tiny">${money(p.total)}</div></div>`;
    })
    .join('');
  els.summaryBox.innerHTML = `
    <div style="margin-bottom:10px"><strong>按菜合计</strong>（共 ${money(summary.grandTotal)}）</div>
    ${dishes}
    <div style="margin:14px 0 8px"><strong>按人明细</strong></div>
    ${people}
  `;
}

function renderAll() {
  renderMenu();
  renderCartBar();
  if (!els.cartDrawer.classList.contains('hidden')) renderCartDrawer();
  if (!els.confirmModal.classList.contains('hidden')) renderConfirm();
  renderSummary();
}

function showOrderUi() {
  els.joinCard.classList.add('hidden');
  els.orderMain.classList.remove('hidden');
  els.cartBar.classList.remove('hidden');
  state.joined = true;
}

async function loadState(options = {}) {
  const { hydrateCart = false } = options;
  const data = await api(`/api/state?client_id=${encodeURIComponent(state.clientId)}`);
  state.session = data.session;
  state.menu = data.menu || [];
  state.summary = data.summary;
  state.myOrder = data.myOrder || null;

  if (data.session) {
    els.sessionMeta.textContent = `${data.session.title} · ${data.session.status === 'open' ? '开放点餐中' : '已锁定'}`;
  } else {
    els.sessionMeta.textContent = '暂无场次';
  }

  if (hydrateCart && !state.hydratedFromOrder && data.myOrder && data.myOrder.items) {
    const hasLocal = cartEntries().length > 0;
    if (!hasLocal) {
      state.cart = {};
      for (const it of data.myOrder.items) state.cart[it.menu_item_id] = it.qty;
      saveLocalCart(state.cart);
    }
    if (data.myOrder.note) els.orderNote.value = data.myOrder.note;
    if (data.myOrder.nickname) {
      state.nickname = data.myOrder.nickname;
      els.nickname.value = state.nickname;
    }
    state.hydratedFromOrder = true;
  }

  if (state.joined || data.myOrder) showOrderUi();
  renderAll();
}

els.menuList.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn || state.session?.status !== 'open') return;
  const id = btn.dataset.id;
  const current = state.cart[id] || 0;
  setCartQty(id, btn.dataset.action === 'inc' ? current + 1 : current - 1);
});

els.cartList.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-cart-action]');
  if (!btn || state.session?.status !== 'open') return;
  const id = btn.dataset.id;
  const current = state.cart[id] || 0;
  setCartQty(id, btn.dataset.cartAction === 'inc' ? current + 1 : current - 1);
});

function openCart() {
  renderCartDrawer();
  openDrawer(els.cartDrawer);
}

els.openCartBtn.addEventListener('click', openCart);
els.openCartPrimaryBtn.addEventListener('click', openCart);
els.closeCartBtn.addEventListener('click', () => closeDrawer(els.cartDrawer));
els.cartMask.addEventListener('click', () => closeDrawer(els.cartDrawer));

els.confirmBtn.addEventListener('click', () => {
  if (!cartEntries().length) return alert('请先选择菜品');
  renderConfirm();
  closeDrawer(els.cartDrawer);
  openDrawer(els.confirmModal);
});

els.cancelConfirmBtn.addEventListener('click', () => {
  closeDrawer(els.confirmModal);
  openCart();
});
els.confirmMask.addEventListener('click', () => closeDrawer(els.confirmModal));

els.joinBtn.addEventListener('click', async () => {
  const nickname = els.nickname.value.trim();
  if (!nickname) return alert('请填写昵称');
  try {
    els.joinBtn.disabled = true;
    await api('/api/join', {
      method: 'POST',
      body: JSON.stringify({ nickname, client_id: state.clientId })
    });
    state.nickname = nickname;
    localStorage.setItem(NICK_KEY, nickname);
    showOrderUi();
    await loadState({ hydrateCart: true });
  } catch (err) {
    alert(err.message);
  } finally {
    els.joinBtn.disabled = false;
  }
});

els.submitBtn.addEventListener('click', async () => {
  const nickname = (els.nickname.value.trim() || state.nickname || '').trim();
  if (!nickname) return alert('请先填写昵称');
  const items = cartEntries().map((e) => ({ menu_item_id: e.id, qty: e.qty }));
  if (!items.length) return alert('请至少选择一道菜');
  try {
    els.submitBtn.disabled = true;
    await api('/api/submit', {
      method: 'POST',
      body: JSON.stringify({
        client_id: state.clientId,
        nickname,
        note: els.orderNote.value.trim(),
        items
      })
    });
    localStorage.setItem(NICK_KEY, nickname);
    state.nickname = nickname;
    closeDrawer(els.confirmModal);
    alert('提交成功');
    await loadState();
  } catch (err) {
    alert(err.message);
  } finally {
    els.submitBtn.disabled = state.session?.status !== 'open' || !cartEntries().length;
  }
});

loadState({ hydrateCart: true }).catch((err) => {
  els.sessionMeta.textContent = err.message || '加载失败';
});

setInterval(() => {
  if (state.joined) loadState().catch(() => {});
}, 3000);
