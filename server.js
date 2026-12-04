// Damka yerel sunucu: public klasörünü sunar. "node server.js --ac" tarayıcıyı da açar.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const portArg = process.argv.indexOf('--port');
const PORT = Number(portArg > 0 ? process.argv[portArg + 1] : process.env.PORT) || 5180;
const ROOT = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Bulunamadı'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  Damka hazır: ${url}\n  Kapatmak için bu pencereyi kapat.\n`);
  if (process.argv.includes('--ac')) exec(`start "" ${url}`);
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`\n  ${PORT} portu kullanımda; Damka zaten açık olabilir. Tarayıcıda http://localhost:${PORT} adresini aç.\n`);
    if (process.argv.includes('--ac')) exec(`start "" http://localhost:${PORT}`);
  } else throw e;
});
