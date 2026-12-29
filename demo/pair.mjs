// Two services for a trial: the "new" one carries the mistakes that a move from Node to Blood really made.
import http from 'node:http';
const page = (path) => `<h1>${decodeURIComponent(path)}</h1>`;
const serve = (port, answer) => http.createServer((q, s) => answer(q, s)).listen(port, '127.0.0.1');
let ticks = 0;
const old = (q, s) => {
  if (q.url === '/clock') return s.end(String(ticks++));
  if (q.url === '/noisy') s.setHeader('x-request-id', String(ticks++));
  s.setHeader('content-type', 'text/html; charset=utf-8');
  return s.end(page(q.url));
};
serve(Number(process.argv[2]), old);
serve(Number(process.argv[3]), (q, s) => {
  if (q.url.includes('%20')) { s.statusCode = 404; return s.end('not found'); }    // names with a space
  if (q.url === '/json') { s.setHeader('content-type', 'text/html'); return s.end(page(q.url)); } // lost charset
  if (q.url === '/cut') { s.setHeader('content-type', 'text/html; charset=utf-8'); return s.end(page(q.url).slice(0, 8)); }
  if (q.url === '/noisy') { s.statusCode = 404; s.setHeader('x-request-id', String(ticks++)); return s.end(); } // hidden by a header that always changes
  if (q.url === '/trap') return q.socket.destroy();                                 // the process that died
  return old(q, s);
});
