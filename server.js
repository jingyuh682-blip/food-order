const express = require('express');
const path = require('path');
const fs = require('fs');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const multer = require('multer');
const { readDb, writeDb, getCurrentSession, uuidv4 } = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASS = process.env.ADMIN_PASS || 'order-admin-9863';
const TOKEN_SECRET = process.env.TOKEN_SECRET || crypto.randomBytes(16).toString('hex');
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.jpg';
    cb(null, `${Date.now()}-${uuidv4().slice(0, 8)}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
      return cb(new Error('只支持上传图片'));
    }
    cb(null, true);
  }
});

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

function signToken() {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const payload = `admin:${exp}`;
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('hex');
  if (sig !== expected) return false;
  const exp = Number(payload.split(':')[1]);
  return Number.isFinite(exp) && Date.now() < exp;
}

function requireAdmin(req, res, next) {
  const token = req.cookies.admin_token || req.headers['x-admin-token'];
  if (!verifyToken(token)) {
    return res.status(401).json({ error: '未登录后台，请先输入口令' });
  }
  next();
}

function publicSession(db) {
  const session = getCurrentSession(db);
  return session
    ? { id: session.id, title: session.title, status: session.status, created_at: session.created_at }
    : null;
}

function buildSummary(db, sessionId) {
  const orders = db.orders.filter((o) => o.session_id === sessionId && o.status === 'submitted');
  const byPerson = orders.map((o) => ({
    participant_id: o.participant_id,
    nickname: o.nickname,
    note: o.note || '',
    updated_at: o.updated_at,
    items: o.items.map((it) => {
      const menu = db.menu.find((m) => m.id === it.menu_item_id);
      return {
        menu_item_id: it.menu_item_id,
        name: menu ? menu.name : '已删除菜品',
        price: menu ? menu.price : 0,
        image: menu ? menu.image || '' : '',
        qty: it.qty,
        note: it.note || ''
      };
    }),
    total: o.items.reduce((sum, it) => {
      const menu = db.menu.find((m) => m.id === it.menu_item_id);
      return sum + (menu ? menu.price : 0) * it.qty;
    }, 0)
  }));

  const dishMap = {};
  for (const person of byPerson) {
    for (const item of person.items) {
      if (!dishMap[item.menu_item_id]) {
        dishMap[item.menu_item_id] = {
          menu_item_id: item.menu_item_id,
          name: item.name,
          price: item.price,
          image: item.image || '',
          qty: 0
        };
      }
      dishMap[item.menu_item_id].qty += item.qty;
    }
  }

  const byDish = Object.values(dishMap)
    .map((d) => ({ ...d, subtotal: d.price * d.qty }))
    .sort((a, b) => b.qty - a.qty);

  const grandTotal = byDish.reduce((s, d) => s + d.subtotal, 0);

  return { byPerson, byDish, grandTotal, orderCount: byPerson.length };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/state', (req, res) => {
  const db = readDb();
  const session = publicSession(db);
  const clientId = String(req.query.client_id || '');
  let myOrder = null;
  if (session && clientId) {
    const participant = db.participants.find(
      (p) => p.session_id === session.id && p.client_id === clientId
    );
    if (participant) {
      myOrder =
        db.orders.find((o) => o.session_id === session.id && o.participant_id === participant.id) ||
        null;
      if (myOrder) {
        myOrder = {
          ...myOrder,
          nickname: participant.nickname
        };
      }
    }
  }

  res.json({
    session,
    menu: db.menu
      .filter((m) => m.available)
      .map((m) => ({
        id: m.id,
        name: m.name,
        price: m.price,
        category: m.category,
        image: m.image || ''
      })),
    summary: session
      ? buildSummary(db, session.id)
      : { byPerson: [], byDish: [], grandTotal: 0, orderCount: 0 },
    myOrder
  });
});

app.post('/api/join', (req, res) => {
  const nickname = String(req.body.nickname || '').trim().slice(0, 20);
  const clientId = String(req.body.client_id || '').trim().slice(0, 64);
  if (!nickname || !clientId) {
    return res.status(400).json({ error: '请填写昵称' });
  }

  const db = readDb();
  const session = getCurrentSession(db);
  if (!session) return res.status(400).json({ error: '暂无点餐场次' });
  if (session.status !== 'open') return res.status(400).json({ error: '本场已锁定，无法加入' });

  let participant = db.participants.find(
    (p) => p.session_id === session.id && p.client_id === clientId
  );
  if (!participant) {
    participant = {
      id: uuidv4(),
      session_id: session.id,
      client_id: clientId,
      nickname,
      created_at: new Date().toISOString()
    };
    db.participants.push(participant);
  } else {
    participant.nickname = nickname;
  }
  writeDb(db);
  res.json({ participant_id: participant.id, nickname: participant.nickname, session_id: session.id });
});

app.post('/api/submit', (req, res) => {
  const clientId = String(req.body.client_id || '').trim();
  const nickname = String(req.body.nickname || '').trim().slice(0, 20);
  const note = String(req.body.note || '').trim().slice(0, 100);
  const items = Array.isArray(req.body.items) ? req.body.items : [];

  if (!clientId || !nickname) {
    return res.status(400).json({ error: '缺少身份信息' });
  }

  const cleaned = items
    .map((it) => ({
      menu_item_id: String(it.menu_item_id || ''),
      qty: Math.max(0, Math.min(99, Number(it.qty) || 0)),
      note: String(it.note || '').trim().slice(0, 50)
    }))
    .filter((it) => it.menu_item_id && it.qty > 0);

  if (!cleaned.length) {
    return res.status(400).json({ error: '请至少选择一道菜' });
  }

  const db = readDb();
  const session = getCurrentSession(db);
  if (!session) return res.status(400).json({ error: '暂无点餐场次' });
  if (session.status !== 'open') return res.status(400).json({ error: '本场已锁定，无法提交' });

  const menuIds = new Set(db.menu.filter((m) => m.available).map((m) => m.id));
  for (const it of cleaned) {
    if (!menuIds.has(it.menu_item_id)) {
      return res.status(400).json({ error: '菜单已更新，请刷新后重试' });
    }
  }

  let participant = db.participants.find(
    (p) => p.session_id === session.id && p.client_id === clientId
  );
  if (!participant) {
    participant = {
      id: uuidv4(),
      session_id: session.id,
      client_id: clientId,
      nickname,
      created_at: new Date().toISOString()
    };
    db.participants.push(participant);
  } else {
    participant.nickname = nickname;
  }

  const now = new Date().toISOString();
  let order = db.orders.find(
    (o) => o.session_id === session.id && o.participant_id === participant.id
  );
  if (!order) {
    order = {
      id: uuidv4(),
      session_id: session.id,
      participant_id: participant.id,
      nickname,
      status: 'submitted',
      note,
      items: cleaned,
      updated_at: now
    };
    db.orders.push(order);
  } else {
    order.nickname = nickname;
    order.status = 'submitted';
    order.note = note;
    order.items = cleaned;
    order.updated_at = now;
  }

  writeDb(db);
  res.json({
    ok: true,
    order,
    summary: buildSummary(db, session.id)
  });
});

app.post('/api/admin/login', (req, res) => {
  const password = String(req.body.password || '');
  if (password !== ADMIN_PASS) {
    return res.status(401).json({ error: '口令错误' });
  }
  const token = signToken();
  res.cookie('admin_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/menu',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  res.json({ ok: true, token });
});

app.post('/api/admin/logout', (_req, res) => {
  res.clearCookie('admin_token', { path: '/menu' });
  res.json({ ok: true });
});

app.get('/api/admin/me', (req, res) => {
  const token = req.cookies.admin_token || req.headers['x-admin-token'];
  res.json({ ok: verifyToken(token) });
});

app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
  const db = readDb();
  const session = publicSession(db);
  res.json({
    session,
    menu: db.menu,
    summary: session
      ? buildSummary(db, session.id)
      : { byPerson: [], byDish: [], grandTotal: 0, orderCount: 0 },
    sessions: db.sessions.slice().reverse()
  });
});

app.post('/api/admin/menu', requireAdmin, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 40);
  const category = String(req.body.category || '其他').trim().slice(0, 20) || '其他';
  const price = Number(req.body.price);
  const image = String(req.body.image || '').trim().slice(0, 300);
  if (!name || !Number.isFinite(price) || price < 0) {
    return res.status(400).json({ error: '请填写正确的菜名和价格' });
  }
  const db = readDb();
  const item = {
    id: uuidv4(),
    name,
    price: Math.round(price * 100) / 100,
    category,
    image,
    available: true,
    created_at: new Date().toISOString()
  };
  db.menu.push(item);
  writeDb(db);
  res.json({ ok: true, item });
});

app.patch('/api/admin/menu/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const item = db.menu.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: '菜品不存在' });

  if (req.body.name != null) item.name = String(req.body.name).trim().slice(0, 40) || item.name;
  if (req.body.category != null) {
    item.category = String(req.body.category).trim().slice(0, 20) || item.category;
  }
  if (req.body.price != null) {
    const price = Number(req.body.price);
    if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: '价格无效' });
    item.price = Math.round(price * 100) / 100;
  }
  if (req.body.available != null) item.available = Boolean(req.body.available);
  if (req.body.image != null) item.image = String(req.body.image).trim().slice(0, 300);

  writeDb(db);
  res.json({ ok: true, item });
});

app.post('/api/admin/menu/:id/image', requireAdmin, (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || '上传失败' });
    if (!req.file) return res.status(400).json({ error: '请选择图片' });

    const db = readDb();
    const item = db.menu.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: '菜品不存在' });

    item.image = `/uploads/${req.file.filename}`;
    writeDb(db);
    res.json({ ok: true, item });
  });
});

app.post('/api/admin/upload', requireAdmin, (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || '上传失败' });
    if (!req.file) return res.status(400).json({ error: '请选择图片' });
    res.json({ ok: true, url: `/uploads/${req.file.filename}` });
  });
});

app.delete('/api/admin/menu/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const item = db.menu.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: '菜品不存在' });
  item.available = false;
  writeDb(db);
  res.json({ ok: true });
});

app.post('/api/admin/session/new', requireAdmin, (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 40) || '新场次';
  const db = readDb();
  const current = getCurrentSession(db);
  if (current && current.status === 'open') current.status = 'locked';

  const session = {
    id: uuidv4(),
    title,
    status: 'open',
    created_at: new Date().toISOString()
  };
  db.sessions.push(session);
  db.current_session_id = session.id;
  writeDb(db);
  res.json({ ok: true, session });
});

app.post('/api/admin/session/lock', requireAdmin, (_req, res) => {
  const db = readDb();
  const session = getCurrentSession(db);
  if (!session) return res.status(400).json({ error: '没有当前场次' });
  session.status = 'locked';
  writeDb(db);
  res.json({ ok: true, session });
});

app.post('/api/admin/session/unlock', requireAdmin, (_req, res) => {
  const db = readDb();
  const session = getCurrentSession(db);
  if (!session) return res.status(400).json({ error: '没有当前场次' });
  session.status = 'open';
  writeDb(db);
  res.json({ ok: true, session });
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  if (req.path.startsWith('/admin')) {
    return res.sendFile(path.join(__dirname, 'public', 'admin.html'));
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Food order server listening on http://0.0.0.0:${PORT}`);
});
