import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as c from './commerce.js';
import { definitions, callTool } from './tools.js';
import { respondLLM } from './llm.js';

const root = dirname(fileURLToPath(import.meta.url));
const json = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
async function body(req) {
  let b = ''; for await (const chunk of req) { b += chunk; if (b.length > 100000) throw new Error('Request too large.'); }
  try { return b ? JSON.parse(b) : {}; } catch { throw new Error('Invalid JSON.'); }
}
function rawToken(req) { return (req.headers.authorization || '').replace(/^Bearer\s+/i, ''); }
function user(req) { return c.authenticate(rawToken(req)); }
function rpc(res, msg, uid) {
  const reply = result => json(res, 200, { jsonrpc: '2.0', id: msg.id, result });
  const error = (code, message) => json(res, 200, { jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(-32600, 'Invalid request');
  if (msg.id === undefined) { res.writeHead(202); return res.end(); }
  switch (msg.method) {
    case 'initialize': {
      const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
      const version = versions.includes(msg.params?.protocolVersion) ? msg.params.protocolVersion : versions[1];
      return reply({ protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'twiggy-genie', version: '1.0.0' } });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: definitions });
    case 'tools/call': {
      try {
        const result = callTool(uid, msg.params?.name, msg.params?.arguments || {});
        return reply({ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result });
      } catch (e) { return reply({ isError: true, content: [{ type: 'text', text: e.message }] }); }
    }
    default: return error(-32601, 'Method not found');
  }
}
function groupPageHtml(g) {
  const safeId = esc(g.group_id);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Twiggy Group Order · ${safeId}</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/theme.css"></head><body><main><section class="cart-card" style="max-width:640px;margin:24px auto"><h2>Group Order · ${safeId}</h2><p class="muted">${esc(g.restaurant_name || 'Pick a restaurant')} ${g.city ? '· ' + esc(g.city) : ''}</p><div id="items"></div><form id="joinForm" style="margin-top:14px"><label>Your name</label><input id="member" placeholder="Alex" required><label>Dish</label><select id="dish"></select><label>Quantity</label><input id="qty" type="number" min="1" max="20" value="1" required><button class="primary full" style="margin-top:12px">Add to group order</button></form><p id="msg" class="muted" style="margin-top:10px"></p></section></main><script>
const gid=${JSON.stringify(g.group_id)};
const el=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(){
 const r=await fetch('/api/group/'+gid);const d=await r.json();if(!r.ok){el('#msg').textContent=d.error;return;}
 el('#items').innerHTML=d.items.length?d.items.map(i=>'<div class="row cart-item"><span><b>'+esc(i.name)+'</b> · '+i.quantity+' × '+esc(i.dish_name)+'</span><b>₹'+(i.price*i.quantity)+'</b></div>').join('')+'<div class="row total"><span>Total</span><span>₹'+d.total+'</span></div>':'<p class="muted">No items yet. Add yours below.</p>';
 el('#dish').innerHTML=d.dishes.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+' · ₹'+x.price+' ('+esc(x.veg_type)+')</option>').join('');
}
el('#joinForm').onsubmit=async e=>{e.preventDefault();const r=await fetch('/api/group/'+gid+'/items',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:el('#member').value,dish_id:el('#dish').value,quantity:Number(el('#qty').value)})});const d=await r.json();el('#msg').textContent=r.ok?'Added to group order!':d.error;if(r.ok)load();};
load();
</script></body></html>`;
}
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost'), path = url.pathname;
    if (path === '/mcp') {
      const uid = user(req);
      if (req.method !== 'POST') return json(res, 405, { error: 'Use POST for this stateless MCP endpoint.' }, { Allow: 'POST' });
      const msg = await body(req);
      if (Array.isArray(msg)) return json(res, 400, { error: 'Send one JSON-RPC message per request.' });
      return rpc(res, msg, uid);
    }
    if (path.startsWith('/api/')) {
      if (req.method === 'POST' && ['/api/eval/token', '/api/auth/register', '/api/auth/login'].includes(path)) {
        const b = await body(req);
        const result = path === '/api/eval/token' ? c.createUser(b) : path.endsWith('register') ? c.createUser(b.profile || {}, b.email, b.password) : c.login(b.email, b.password);
        return json(res, 200, { token: result.token, profile: result.profile });
      }
      if (req.method === 'POST' && path === '/api/auth/logout') {
        return json(res, 200, c.logout(rawToken(req)));
      }
      // Public share-link endpoints for group orders
      const gGet = path.match(/^\/api\/group\/(GRP-[A-F0-9]+)$/i);
      if (gGet && req.method === 'GET') return json(res, 200, c.getGroup(gGet[1].toUpperCase()));
      const gAdd = path.match(/^\/api\/group\/(GRP-[A-F0-9]+)\/items$/i);
      if (gAdd && req.method === 'POST') {
        const b = await body(req);
        return json(res, 200, c.addGroupItem(gAdd[1].toUpperCase(), b.name, b.dish_id, Number(b.quantity ?? 1)));
      }
      const uid = user(req);
      if (path === '/api/profile' && req.method === 'GET') return json(res, 200, c.getProfile(uid));
      if (path === '/api/profile' && req.method === 'PUT') return json(res, 200, c.updateProfile(uid, await body(req)));
      if (path === '/api/cart' && req.method === 'GET') return json(res, 200, c.viewCart(uid));
      if (path === '/api/cart' && req.method === 'DELETE') return json(res, 200, c.clearCart(uid));
      if (path === '/api/orders' && req.method === 'GET') return json(res, 200, { orders: c.history(uid) });
      if (path === '/api/suggestions' && req.method === 'GET') {
        const p = c.getProfile(uid);
        const tod = c.timeOfDay();
        const past = c.history(uid).filter(o => o.status !== 'CANCELLED');
        return json(res, 200, { ...tod, city: p.city, has_history: past.length > 0 });
      }
      if (path === '/api/group' && req.method === 'POST') {
        const b = await body(req);
        return json(res, 200, c.createGroup(uid, b.restaurant_id || null));
      }
      const gLoad = path.match(/^\/api\/group\/(GRP-[A-F0-9]+)\/load$/i);
      if (gLoad && req.method === 'POST') return json(res, 200, c.loadGroup(uid, gLoad[1].toUpperCase()));
      // G3: Live order tracking pushed over SSE
      if (path === '/api/orders/stream' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        const send = e => { if (!res.writableEnded) res.write('data: ' + JSON.stringify(e) + '\n\n'); };
        const last = new Map();
        const tick = () => {
          const os = c.history(uid);
          for (const o of os) {
            const prev = last.get(o.order_id);
            if (prev === undefined) {
              last.set(o.order_id, o.status);
              if (!['DELIVERED', 'CANCELLED'].includes(o.status)) send({ type: 'order_status', order_id: o.order_id, status: o.status, initial: true });
            } else if (prev !== o.status) {
              last.set(o.order_id, o.status);
              send({ type: 'order_status', order_id: o.order_id, status: o.status, initial: false });
            }
          }
          if (res.writableEnded) clearInterval(timer);
        };
        tick();
        const timer = setInterval(tick, 3000);
        const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);
        req.on('close', () => { clearInterval(timer); clearInterval(ping); if (!res.writableEnded) res.end(); });
        return;
      }
      if (path === '/api/chat' && req.method === 'POST') {
        const b = await body(req);
        if (typeof b.message !== 'string') return json(res, 400, { error: 'Message required.' });
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        const send = e => res.write('data: ' + JSON.stringify(e) + '\n\n');
        try {
          const result = await respondLLM(uid, b.message, e => {
            if (e.type === 'tool_start') send(e);
            else send({ type: 'tool_end', name: e.name });
          });
          for (const chunk of result.reply.match(/.{1,32}(?:\s|$)|.{1,32}/gs) || []) send({ type: 'text', text: chunk });
          send({ type: 'done', ...result });
        } catch (e) { send({ type: 'error', message: e.message }); }
        return res.end();
      }
      if (path.startsWith('/api/tools/') && req.method === 'POST') {
        return json(res, 200, callTool(uid, decodeURIComponent(path.slice(11)), await body(req)));
      }
      return json(res, 404, { error: 'Not found.' });
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed.' });
    const gPage = path.match(/^\/group\/(GRP-[A-F0-9]+)$/i);
    if (gPage) {
      const g = c.getGroup(gPage[1].toUpperCase());
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(groupPageHtml(g));
    }
    if (/^\/food\/[a-f0-9]{12}\.(jpg|png|webp)$/.test(path)) {
      const contentType = path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      try { res.writeHead(200, { 'Content-Type': contentType }); return res.end(readFileSync(join(root, 'public', path.slice(1)))); }
      catch { return res.end(); }
    }
    const files = { '/': 'index.html', '/app.js': 'app.js', '/food-photos.js': 'food-photos.js', '/style.css': 'style.css', '/theme.css': 'theme.css', '/mark.svg': 'mark.svg', '/twiggy-logo.png': 'twiggy-logo.png' };
    if (!files[path]) return json(res, 404, { error: 'Not found.' });
    const filename = files[path];
    res.writeHead(200, { 'Content-Type': types[extname(filename)] });
    res.end(readFileSync(join(root, 'public', filename)));
  } catch (e) {
    if (res.headersSent) return res.end();
    json(res, e.message === 'Please sign in.' ? 401 : 400, { error: e.message });
  }
});
const port = Number(process.env.PORT || 3000);
server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('Twiggy Genie listening on http://localhost:' + port));
