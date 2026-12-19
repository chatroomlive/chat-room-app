// سيرفر شات بسيط بدون أي مكتبات خارجية — Node 18+
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const msgs = [];          // آخر الرسائل في الذاكرة
const clients = new Set(); // المتصلين بـ SSE

function sseSend(res, data) {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function broadcast(msg) {
  msgs.push(msg);
  if (msgs.length > 200) msgs.shift();
  for (const res of clients) { try { sseSend(res, msg); } catch (e) {} }
}

const AI_BUSY = 'البوت مشغول شوية دلوقتي 🙏 جرب تسألني تاني بعد نص دقيقة.';

async function askAI(text) {
  const key = process.env.AI_KEY;
  try {
    if (key) {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' + key, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text }] }] })
      });
      const j = await r.json();
      const out = j?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (out) return out;
    }
    // بدون مفتاح: خدمة مجانية (حد أقصى رد كل 45 ثانية للشبكة الواحدة)
    const r = await fetch('https://text.pollinations.ai/' + encodeURIComponent(text) + '?model=openai');
    const t = (await r.text()).trim();
    if (!r.ok || /Free limit reached|get unlimited replies/i.test(t)) return AI_BUSY;
    return t.slice(0, 1500) || AI_BUSY;
  } catch (e) {
    return 'حصل خطأ وأنا بحاول أرد. جرب تاني.';
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    clients.add(res);
    res.write('retry: 2000\n\n');
    msgs.slice(-50).forEach(m => sseSend(res, m));
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 20000);
    req.on('close', () => { clearInterval(ping); clients.delete(res); });
    return;
  }

  if (url.pathname === '/api/online') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ online: clients.size }));
    return;
  }

  if (url.pathname === '/api/send' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20000) body = body.slice(0, 20000); });
    req.on('end', async () => {
      let d = {};
      try { d = JSON.parse(body || '{}'); } catch (e) {}
      const name = String(d.name || 'زائر').slice(0, 24);
      const text = String(d.text || '').slice(0, 1000).trim();
      if (!text) { res.writeHead(400); res.end('empty'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end('{"ok":true}');
      broadcast({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), name, text, ts: Date.now(), ai: false });
      if (/^@?ai\b/i.test(text)) {
        const reply = await askAI(text.replace(/^@?ai\b[:\s]*/i, ''));
        broadcast({ id: Date.now() + '-ai', name: 'AI', text: reply, ts: Date.now(), ai: true });
      }
    });
    return;
  }

  // ملفات ثابتة
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  const full = path.join(__dirname, 'public', path.normalize(file).replace(/^(\.\.[\/\\])+/, ''));
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    const ext = path.extname(full).toLowerCase();
    const type = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.css' ? 'text/css; charset=utf-8' : ext === '.js' ? 'application/javascript; charset=utf-8' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => console.log('الشات شغال على المنفذ ' + PORT));
