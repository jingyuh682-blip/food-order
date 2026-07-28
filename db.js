const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_MENU = [
  { name: '宫保鸡丁', price: 28, category: '热菜', image: '/uploads/defaults/gongbao.png' },
  { name: '鱼香肉丝', price: 26, category: '热菜', image: '/uploads/defaults/yuxiang.png' },
  { name: '番茄炒蛋', price: 18, category: '热菜', image: '/uploads/defaults/fanqie.png' },
  { name: '麻婆豆腐', price: 16, category: '热菜', image: '/uploads/defaults/mapo.png' },
  { name: '青椒土豆丝', price: 14, category: '热菜', image: '/uploads/defaults/qingjiao.png' },
  { name: '酸辣土豆丝', price: 14, category: '热菜', image: '/uploads/defaults/suanla.png' },
  { name: '米饭', price: 2, category: '主食', image: '/uploads/defaults/mifan.png' },
  { name: '蛋炒饭', price: 12, category: '主食', image: '/uploads/defaults/chaofan.png' },
  { name: '酸梅汤', price: 8, category: '饮料', image: '/uploads/defaults/suanmei.png' },
  { name: '可乐', price: 5, category: '饮料', image: '/uploads/defaults/kele.png' }
];

function emptyDb() {
  const now = new Date().toISOString();
  const sessionId = uuidv4();
  return {
    menu: DEFAULT_MENU.map((item) => ({
      id: uuidv4(),
      ...item,
      image: '',
      available: true,
      created_at: now
    })),
    sessions: [
      {
        id: sessionId,
        title: '当前点餐',
        status: 'open',
        created_at: now
      }
    ],
    current_session_id: sessionId,
    participants: [],
    orders: []
  };
}

function migrate(db) {
  let changed = false;
  for (const item of db.menu || []) {
    if (item.image == null) {
      item.image = '';
      changed = true;
    }
  }
  return changed;
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(emptyDb(), null, 2), 'utf8');
  }
}

function readDb() {
  ensureDb();
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (migrate(db)) writeDb(db);
  return db;
}

function writeDb(db) {
  ensureDb();
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function getCurrentSession(db) {
  return db.sessions.find((s) => s.id === db.current_session_id) || null;
}

module.exports = {
  readDb,
  writeDb,
  getCurrentSession,
  uuidv4,
  DATA_DIR
};
