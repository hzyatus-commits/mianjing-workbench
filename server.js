#!/usr/bin/env node
/**
 * 留学面经工作台 · 部门共享版（零依赖服务器）
 *
 * 用法：
 *   node server.js
 *
 * 环境变量（可选）：
 *   PORT            端口，默认 3000
 *   HOST            监听地址，默认 0.0.0.0（局域网可访问）
 *   ACCESS_USER     开启访问密码时的用户名，默认 team
 *   ACCESS_PASSWORD 设置后开启 HTTP Basic 认证（留空则不开启）
 *
 * 数据存储：data/entries.json（自动创建，首次运行会写入 3 条示例数据）
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ACCESS_USER = process.env.ACCESS_USER || 'team';
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || '';

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'entries.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// ---------------- 数据 ----------------
let store = { revision: 0, entries: [] };

function sampleData() {
  const now = Date.now();
  return [
    {
      id: 'sample-hku-fin', region: '香港', school: '香港大学', program: '金融学硕士',
      degree: '硕士', faculty: '商学院', format: '线上视频面试', round: '一面', lang: '英文',
      duration: '20分钟', interviewer: 'Program Director',
      questions: '为什么选择我们的金融硕士项目？\n谈谈你对当前金融市场的看法。\n你未来五年的职业规划是什么？',
      bg: '985 本科金融学，GPA 3.7/4.0，雅思 7.5，GMAT 720，两段券商实习。',
      tips: '提前熟悉项目课程设置；技术面会问到估值模型；准备好 Why HKU 的个性化回答。',
      result: '录取', date: '2026-11-18', source: '学员分享', tags: '港大,金融,线上面试',
      createdAt: now - 300000, updatedAt: now - 300000
    },
    {
      id: 'sample-nus-cs', region: '新加坡', school: '新加坡国立大学', program: '计算机科学硕士',
      degree: '硕士', faculty: '计算机学院', format: '线上视频面试', round: '一面', lang: '英文',
      duration: '30分钟', interviewer: '两名教授',
      questions: '介绍一个你最有代表性的项目。\n如何优化算法的时间复杂度？\n你对研究方向的兴趣是什么？',
      bg: '211 本科计算机，GPA 3.5/4.0，雅思 7.0，GRE 325，一段算法岗实习。',
      tips: 'NUS 偏好有科研或项目经历的学生；准备好数据结构与算法的现场推导。',
      result: '录取', date: '2026-11-25', source: '内部', tags: 'NUS,计算机,技术面',
      createdAt: now - 200000, updatedAt: now - 200000
    },
    {
      id: 'sample-um-mba', region: '澳门', school: '澳门大学', program: '工商管理硕士',
      degree: '硕士', faculty: '工商管理学院', format: '现场面试', round: '终面', lang: '中英混合',
      duration: '40分钟', interviewer: '招生委员会三人',
      questions: '请做自我介绍。\n你为什么选择在澳门深造？\n分享一次你在团队中处理冲突的经历。',
      bg: '双非本科，GPA 3.3/4.0，雅思 6.5，五年工作经验，现任市场经理。',
      tips: 'MBA 注重领导力与管理经验；准备好行为面试的 STAR 案例。',
      result: '等待', date: '2026-12-01', source: '网络', tags: '澳门大学,MBA,行为面试',
      createdAt: now - 100000, updatedAt: now - 100000
    }
  ];
}

function loadStore() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.entries)) {
        store = parsed;
        if (typeof store.revision !== 'number') store.revision = Date.now();
        return;
      }
    }
  } catch (e) {
    console.error('读取数据失败，将初始化示例数据：', e.message);
  }
  store = { revision: 1, entries: sampleData() };
  writeStoreSync();
}

function writeStoreSync() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) {
      fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
    }
  } catch (e) {
    console.error('写入数据失败：', e.message);
  }
}

function uid() {
  return Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

// ---------------- SSE（实时推送） ----------------
const clients = new Set();

function broadcast() {
  const payload = 'data: ' + JSON.stringify({ type: 'change', revision: store.revision }) + '\n\n';
  for (const res of clients) {
    try { res.write(payload); } catch (e) { clients.delete(res); }
  }
}

// ---------------- HTTP 工具 ----------------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, cb) {
  let size = 0, done = false;
  const chunks = [];
  req.on('data', function (c) {
    size += c.length;
    if (size > 2 * 1024 * 1024) { if (!done) { done = true; cb(new Error('body too large')); } req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', function () {
    if (done) return;
    done = true;
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) return cb(null, {});
    try { cb(null, JSON.parse(raw)); } catch (e) { cb(new Error('invalid json')); }
  });
  req.on('error', function () { if (!done) { done = true; cb(new Error('read error')); } });
}

function isAuthed(req) {
  if (!ACCESS_PASSWORD) return true;
  const expect = 'Basic ' + Buffer.from(ACCESS_USER + ':' + ACCESS_PASSWORD).toString('base64');
  return req.headers['authorization'] === expect;
}

function serveStatic(req, res, pathname) {
  const filePath = pathname === '/' ? '/index.html' : pathname;
  const full = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!full.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(full, function (err, buf) {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300'
    });
    res.end(buf);
  });
}

function normalize(raw) {
  raw = raw || {};
  const s = function (v) { return v == null ? '' : String(v).trim(); };
  return {
    id: s(raw.id),
    region: s(raw.region), school: s(raw.school), program: s(raw.program),
    degree: s(raw.degree), faculty: s(raw.faculty), format: s(raw.format),
    round: s(raw.round), lang: s(raw.lang), duration: s(raw.duration),
    interviewer: s(raw.interviewer), questions: s(raw.questions), bg: s(raw.bg),
    tips: s(raw.tips), result: s(raw.result), date: s(raw.date),
    source: s(raw.source), tags: s(raw.tags), editor: s(raw.editor),
    createdAt: raw.createdAt || null, updatedAt: raw.updatedAt || null
  };
}

// ---------------- 路由 ----------------
const server = http.createServer(function (req, res) {
  const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = decodeURIComponent(u.pathname);
  const method = req.method;

  if (ACCESS_PASSWORD && !isAuthed(req)) {
    res.writeHead(401, {
      'WWW-Authenticate': 'Basic realm="mianjing"',
      'Content-Type': 'text/plain; charset=utf-8'
    });
    res.end('需要登录（用户名 ' + ACCESS_USER + '）');
    return;
  }

  // 实时推送
  if (p === '/api/events' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(': connected\n\n');
    clients.add(res);
    const ping = setInterval(function () { try { res.write(': ping\n\n'); } catch (e) {} }, 25000);
    req.on('close', function () { clearInterval(ping); clients.delete(res); });
    return;
  }

  // 列表
  if (p === '/api/entries' && method === 'GET') {
    return sendJson(res, 200, { ok: true, revision: store.revision, entries: store.entries });
  }
  // 清空全部
  if (p === '/api/entries' && method === 'DELETE') {
    store.entries = [];
    store.revision++;
    writeStoreSync();
    broadcast();
    return sendJson(res, 200, { ok: true, revision: store.revision });
  }
  // 新增
  if (p === '/api/entries' && method === 'POST') {
    return readBody(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: '请求体格式错误' });
      const e = normalize(body);
      if (!e.region || !e.school || !e.program) return sendJson(res, 400, { ok: false, error: '地区、院校、专业名称为必填' });
      e.id = uid();
      e.createdAt = Date.now();
      e.updatedAt = Date.now();
      store.entries.push(e);
      store.revision++;
      writeStoreSync();
      broadcast();
      sendJson(res, 200, { ok: true, entry: e, revision: store.revision });
    });
  }
  // 批量导入
  if (p === '/api/entries/import' && method === 'POST') {
    return readBody(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: '请求体格式错误' });
      const arr = Array.isArray(body) ? body : (Array.isArray(body.entries) ? body.entries : null);
      if (!arr) return sendJson(res, 400, { ok: false, error: '需要 JSON 数组' });
      const seen = new Set(store.entries.map(function (e) { return e.id; }));
      let added = 0;
      for (const raw of arr) {
        const e = normalize(raw);
        if (!e.id) e.id = uid();
        if (seen.has(e.id)) continue;
        e.createdAt = e.createdAt || Date.now();
        e.updatedAt = e.updatedAt || Date.now();
        store.entries.push(e);
        seen.add(e.id);
        added++;
      }
      store.revision++;
      writeStoreSync();
      broadcast();
      sendJson(res, 200, { ok: true, added: added, revision: store.revision });
    });
  }

  // 按 id 更新 / 删除
  const m = p.match(/^\/api\/entries\/([^/]+)$/);
  if (m) {
    const id = m[1];
    const idx = store.entries.findIndex(function (e) { return e.id === id; });
    if (idx < 0) return sendJson(res, 404, { ok: false, error: '条目不存在' });
    if (method === 'PUT') {
      return readBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: '请求体格式错误' });
        const e = normalize(body);
        if (!e.region || !e.school || !e.program) return sendJson(res, 400, { ok: false, error: '地区、院校、专业名称为必填' });
        e.id = id;
        e.createdAt = store.entries[idx].createdAt;
        e.updatedAt = Date.now();
        store.entries[idx] = e;
        store.revision++;
        writeStoreSync();
        broadcast();
        sendJson(res, 200, { ok: true, entry: e, revision: store.revision });
      });
    }
    if (method === 'DELETE') {
      store.entries.splice(idx, 1);
      store.revision++;
      writeStoreSync();
      broadcast();
      return sendJson(res, 200, { ok: true, revision: store.revision });
    }
    return sendJson(res, 405, { ok: false, error: '方法不支持' });
  }

  if (method === 'GET') return serveStatic(req, res, p);
  return sendJson(res, 404, { ok: false, error: 'Not Found' });
});

loadStore();
server.listen(PORT, HOST, function () {
  console.log('==============================================');
  console.log(' 留学面经工作台 · 部门共享版 已启动');
  console.log(' 访问地址：http://' + (HOST === '0.0.0.0' ? '<服务器IP或localhost>' : HOST) + ':' + PORT);
  if (ACCESS_PASSWORD) console.log(' 已开启访问密码（用户名：' + ACCESS_USER + '）');
  else console.log(' 未开启访问密码（如需设置：环境变量 ACCESS_PASSWORD）');
  console.log(' 数据文件：' + DATA_FILE);
  console.log(' 按 Ctrl+C 停止');
  console.log('==============================================');
});
