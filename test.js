// Regression tests for ordering phrases, injection, high-value confirmation and ETA.
import assert from 'node:assert/strict';
process.env.TWIGGY_DB = ':memory:';
const c = await import('./commerce.js');
const { respond } = await import('./agent.js');
const { callTool } = await import('./tools.js');
const user = (p = {}) => c.createUser({ diet: 'veg', city: 'Bengaluru', ...p }).uid;

let u = user();
let r = respond(u, 'I am allergic to cashews, get me dessert');
assert.ok(r.preview, r.reply);
assert.ok(r.cart.items.every(i => !i.allergens.includes('tree_nut')));

for (const msg of ['no paneer, something else', 'dinner without paneer', 'paneer nahi, lunch']) {
  r = respond(user(), msg);
  assert.ok(r.preview, msg + ': ' + r.reply);
  assert.ok(r.cart.items.every(i => !/paneer/i.test(i.name)), msg);
}

for (const msg of ['yes please', 'haan bhai kar do', 'Yes, place the order']) {
  u = user(); respond(u, 'I want dosa');
  assert.ok(respond(u, msg).order, msg);
}
u = user({ budget: 1000 }); respond(u, 'I want dosa');
r = respond(u, 'yes but make it two');
assert.equal(r.order, undefined);
assert.equal(r.cart.items[0].quantity, 2);
assert.ok(respond(u, 'yes please').order);

u = user({ city: 'Pune' });
assert.equal(callTool(u, 'get_menu', { restaurant_id: 'R023' }).restaurant.description, undefined);
assert.ok(callTool(u, 'search_restaurants', {}).restaurants.every(x => !('description' in x)));

u = user({ diet: 'nonveg', city: 'Chennai', budget: 9000 });
const top = callTool(u, 'search_restaurants', {}).restaurants[0];
const dish = callTool(u, 'get_menu', { restaurant_id: top.id }).dishes.filter(d => d.eligible).sort((a, b) => b.price - a.price)[0];
callTool(u, 'add_to_cart', { dish_id: dish.id, quantity: 20 });
const p = callTool(u, 'preview_order');
assert.ok(p.cart.total > 2000);
let second;
assert.throws(() => callTool(u, 'place_order', { confirmation_id: p.confirmation_id, high_value_confirmed: true }),
  e => Boolean(second = e.second_confirmation_id));
assert.throws(() => callTool(u, 'place_order', { confirmation_id: p.confirmation_id }));
assert.equal(callTool(u, 'place_order', { confirmation_id: second }).status, 'PLACED');

u = user({ diet: 'nonveg', city: 'Chennai', budget: 5000 });
respond(u, 'order 12 chicken biryani');
assert.equal(respond(u, 'yes').order, undefined);
assert.ok(respond(u, 'yes').order);

r = respond(user({ diet: 'nonveg', city: 'Delhi' }), 'chicken biryani for two');
assert.match(r.reply, /No restaurant in Delhi lists chicken biryani/);
assert.equal(r.order, undefined);
r = respond(user({ diet: 'nonveg' }), 'order from Spice House 7');
assert.match(r.reply, /couldn’t find a restaurant called Spice House 7/);
assert.match(respond(user({ diet: 'nonveg' }), 'order from Spice House 64').reply, /is in Hyderabad, not Bengaluru/);
assert.equal(r.cart.items.length, 0);

const [home] = c.restaurants;
assert.equal(c.eta(home, { prep_minutes: 10 }, { lat: home.lat, lng: home.lng }), 10);
console.log('All regression tests passed.');
