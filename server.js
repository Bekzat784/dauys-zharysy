// Дауыс жарысы. Іске қосу: node server.js
const http = require('http'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const KEY = process.env.HOST_KEY || crypto.randomBytes(3).toString('hex');
const LIMIT = 30, SPEED = 4.5; // раунд ұзақтығы (с), ең қатты дауыстың жылдамдығы (%/с)
let players = new Map(), screens = new Set(), state = 'lobby', start = 0, winner = null;

const snapshot = () => ({ state, winner, left: state === 'run' ? Math.max(0, LIMIT - (Date.now() - start) / 1000) : LIMIT,
  players: [...players.values()].map(p => [p.name, +p.x.toFixed(1), p.hue]) });
const leader = () => [...players.values()].sort((a, b) => b.x - a.x)[0];

setInterval(() => {
  if (state === 'run' && Date.now() - start >= LIMIT * 1000) { state = 'end'; winner = leader()?.name || null; }
  const msg = `data: ${JSON.stringify(snapshot())}\n\n`;
  screens.forEach(r => r.write(msg));
}, 200);

function body(req, done) {
  let s = '';
  req.on('data', d => { s += d; if (s.length > 1000) req.destroy(); });
  req.on('end', () => { try { done(JSON.parse(s) || {}); } catch { done({}); } });
}
const send = (res, data, type = 'application/json', code = 200) => {
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' });
  res.end(typeof data === 'string' ? data : JSON.stringify(data));
};

const STYLE = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@500;900&display=swap" rel="stylesheet">
<style>*{box-sizing:border-box}body{margin:0;background:#1b1145;color:#fff;font-family:Rubik,sans-serif;text-align:center}
h1{color:#ffc93c;margin:12px}input,button{font:inherit;font-size:22px;padding:14px;border:0;border-radius:10px;margin:6px}
button{background:#ff3d81;color:#fff;font-weight:900}</style>`;

const PHONE = `<!doctype html>${STYLE}<title>Дауыс жарысы</title>
<h1>Дауыс жарысы</h1>
<div id="join"><input id="name" maxlength="16" placeholder="Атыңыз"><br><button id="go">Қатысу</button></div>
<p id="info" style="font-size:24px"></p>
<div id="meter" hidden style="height:45vh;width:120px;margin:auto;background:#0d0826;display:flex;align-items:flex-end;border-radius:16px;overflow:hidden"><div id="fill" style="width:100%;height:0;background:#ff3d81"></div></div>
<script>
const $ = i => document.getElementById(i);
const post = (u, d) => fetch(u, {method:'POST', body:JSON.stringify(d)}).then(r => r.json());
$('go').onclick = async () => {
  const name = $('name').value.trim();
  if (!name) return $('info').textContent = 'Атыңызды жазыңыз';
  let an, ac;
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)(); ac.resume();
    const s = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    an = ac.createAnalyser(); ac.createMediaStreamSource(s).connect(an);
  } catch { return $('info').textContent = 'Микрофонға рұқсат беріп, қайта басыңыз. Сілтемені Safari не Chrome-да ашыңыз.'; }
  let r = await post('/join', {name});
  if (!r.id) return $('info').textContent = 'Орын толды';
  $('join').hidden = true; $('meter').hidden = false;
  navigator.wakeLock?.request('screen').catch(() => {});
  const buf = new Float32Array(an.fftSize); let peak = 0;
  setInterval(() => {
    an.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
    const level = Math.min(1, Math.max(0, (rms - 0.03) / 0.3));
    peak = Math.max(peak, level); $('fill').style.height = level * 100 + '%';
  }, 50);
  (async function loop() {
    try {
      const s = await post('/level', {id:r.id, level:peak}); peak = 0;
      if (s.gone) r = await post('/join', {name});
      else $('info').textContent = s.state === 'run' ? 'Айқайлаңыз! ' + Math.round(s.x) + '%'
        : s.state === 'end' ? 'Сіз ' + s.place + '-орын алдыңыз' : 'Дайын тұрыңыз, ' + name;
    } catch { $('info').textContent = 'Байланыс үзілді, қайта қосылуда'; }
    setTimeout(loop, 300);
  })();
};
</script>`;

const SCREEN = `<!doctype html>${STYLE}<title>Дауыс жарысы: экран</title>
<style>canvas{position:fixed;inset:80px 0 0;width:100vw;height:calc(100vh - 80px)}header{display:flex;justify-content:space-between;align-items:center;padding:0 20px;height:80px}
#qr{position:fixed;right:30px;bottom:30px;background:#fff;padding:14px}</style>
<header><h1>Дауыс жарысы</h1><b id="msg" style="font-size:30px"></b><div><button id="btn">Бастау</button><button id="reset">Тазалау</button></div></header>
<canvas id="c"></canvas><div id="qr"></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>
const $ = i => document.getElementById(i), key = new URLSearchParams(location.search).get('key');
new QRCode($('qr'), {text:location.origin, width:260, height:260});
$('btn').onclick = () => fetch('/start?key=' + key, {method:'POST'});
$('reset').onclick = () => confirm('Қатысушыларды өшіру керек пе?') && fetch('/reset?key=' + key, {method:'POST'});
const c = $('c'), g = c.getContext('2d');
new EventSource('/events').onmessage = e => {
  const s = JSON.parse(e.data), W = c.width = c.clientWidth, H = c.height = c.clientHeight;
  $('qr').hidden = s.state !== 'lobby';
  $('msg').textContent = s.state === 'run' ? 'Телефонға айқайлаңыз! ' + Math.ceil(s.left) + ' с'
    : s.state === 'end' ? 'Жеңімпаз: ' + (s.winner || 'жоқ') : 'QR-ды сканерлеңіз. Қосылды: ' + s.players.length;
  const h = Math.min(40, H / Math.max(1, s.players.length)), end = W - 40;
  for (let y = 0; y < H; y += 12) { g.fillStyle = y % 24 ? '#fff' : '#555'; g.fillRect(end, y, 12, 12); }
  s.players.forEach(([name, x, hue], i) => {
    const w = 8 + x / 100 * (end - 8);
    g.fillStyle = 'hsl(' + hue + ',95%,58%)'; g.fillRect(0, i * h, w, Math.max(1, h - 2));
    if (h >= 9) { g.fillStyle = '#fff'; g.font = '500 ' + Math.min(22, h - 1) + 'px Rubik'; g.textBaseline = 'top'; g.fillText(name, w + 6, i * h); }
  });
};
</script>`;

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), path = url.pathname;
  if (path === '/') return send(res, PHONE, 'text/html');
  if (path === '/screen') return url.searchParams.get('key') === KEY ? send(res, SCREEN, 'text/html') : send(res, 'Кілт қате', 'text/plain', 403);
  if (path === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    screens.add(res); return req.on('close', () => screens.delete(res));
  }
  if (req.method !== 'POST') return send(res, 'Табылмады', 'text/plain', 404);
  if (path === '/start' || path === '/reset') {
    if (url.searchParams.get('key') !== KEY) return send(res, {}, undefined, 403);
    if (path === '/reset') { players.clear(); state = 'lobby'; }
    else if (state !== 'run') { players.forEach(p => p.x = 0); state = 'run'; start = Date.now(); }
    winner = null; return send(res, {});
  }
  body(req, d => {
    if (path === '/join') {
      const name = String(d.name || '').trim().slice(0, 16);
      if (!name || players.size >= 500) return send(res, {});
      const id = crypto.randomUUID();
      players.set(id, { name, x: 0, hue: players.size * 47 % 360, t: Date.now() });
      return send(res, { id });
    }
    const p = players.get(d.id);
    if (!p) return send(res, { gone: true });
    const now = Date.now(), dt = Math.min(0.6, (now - p.t) / 1000); p.t = now;
    if (state === 'run') {
      p.x = Math.min(100, p.x + Math.min(1, Math.max(0, +d.level || 0)) * SPEED * dt);
      if (p.x >= 100) { state = 'end'; winner = p.name; }
    }
    send(res, { state, x: p.x, place: 1 + [...players.values()].filter(q => q.x > p.x).length });
  });
}).listen(PORT, () => console.log(`Экран: /screen?key=${KEY}   (порт ${PORT})`));
