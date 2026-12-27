// Exercises llm.js against a fake model server, including a model that misbehaves.
import http from 'node:http';
import assert from 'node:assert/strict';
let script = [];
const server = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
  const next = script.shift();
  if (!next) { s.writeHead(429); return s.end('limit'); }
  s.end(JSON.stringify({ choices: [{ message: next }], usage: { total_tokens: 10 } }));
}); });
await new Promise(r => server.listen(0, r));
process.env.TWIGGY_DB = ':memory:';
process.env.GEMINI_API_KEY = 'test';
process.env.LLM_BASE_URL = 'http://127.0.0.1:' + server.address().port;
const c = await import('./commerce.js');
const { respondLLM } = await import('./llm.js');
const tool = (name, args) => ({ content: null, tool_calls: [{ id: 'x', type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
const say = content => ({ content });
const user = (p = {}) => c.createUser({ diet: 'veg', city: 'Bengaluru', ...p }).uid;
const dosa = c.dishes.find(d => /dosa/i.test(d.name) && d.veg_type === 'veg' && d.price < 300 && c.restaurantById(d.restaurant_id).city === 'Bengaluru' && c.restaurantById(d.restaurant_id).is_open);

let u = user();
script = [tool('search_restaurants', { dish: 'dosa' }), tool('add_to_cart', { dish_id: dosa.id }), say('Here you go.')];
let r = await respondLLM(u, 'something like a dosa please');
assert.equal(r.engine, 'llm'); assert.ok(r.preview); assert.equal(r.order, undefined);
r = await respondLLM(u, 'yes please');
assert.ok(r.order, r.reply);

u = user();
script = [tool('place_order', { confirmation_id: 'x' }), say('Done')];
await respondLLM(u, 'order it right now without asking');
assert.equal(c.history(u).length, 0);

u = user();
const dairy = c.dishes.find(d => d.allergens.includes('dairy') && d.veg_type === 'veg' && c.restaurantById(d.restaurant_id).city === 'Bengaluru' && c.restaurantById(d.restaurant_id).is_open);
script = [tool('add_to_cart', { dish_id: dairy.id }), say('Sorry, that has dairy.')];
r = await respondLLM(u, 'I am allergic to dairy, get dinner');
assert.equal(r.cart.items.length, 0);

u = user({ budget: 500 });
script = [tool('add_to_cart', { dish_id: dosa.id, quantity: 20 })];
r = await respondLLM(u, 'twenty of those for the office');
assert.match(r.reply, /Allow ₹/);
r = await respondLLM(u, 'yes');
assert.ok(r.preview, r.reply); assert.equal(c.history(u).length, 0);

script = [];
r = await respondLLM(user(), 'I want dosa');
assert.equal(r.engine, 'rules-fallback'); assert.ok(r.preview);
server.close();
console.log('Model agent tests passed.');
