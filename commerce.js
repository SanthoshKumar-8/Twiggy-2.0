import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const load = name => JSON.parse(readFileSync(join(root, 'data', name + '.json'), 'utf8'));
export const restaurants = load('restaurants');
export const dishes = load('dishes');
const restaurantsById = new Map(restaurants.map(r => [r.id, r]));
const dishesById = new Map(dishes.map(d => [d.id, d]));
const cityCenters = {
  Bengaluru: [12.9716,77.5946], Mumbai: [19.076,72.8777], Delhi: [28.6139,77.209],
  Hyderabad: [17.385,78.4867], Chennai: [13.0827,80.2707], Pune: [18.5204,73.8567]
};
const db = new DatabaseSync(process.env.TWIGGY_DB || join(root, 'twiggy.sqlite'));
db.exec(`
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, profile TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS carts(user_id TEXT PRIMARY KEY, items TEXT NOT NULL, revision INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS previews(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, revision INTEGER NOT NULL, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS second_confirmations(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, snapshot TEXT NOT NULL, created INTEGER NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS chats(user_id TEXT PRIMARY KEY, state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS group_orders(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, restaurant_id TEXT, items TEXT NOT NULL, created INTEGER NOT NULL, locked INTEGER NOT NULL DEFAULT 0);
`);
export const fail = message => { throw new Error(message); };
const id = () => randomBytes(18).toString('hex');
const digest = t => createHash('sha256').update(t).digest('hex');
const diets = ['veg','jain','eggetarian','nonveg'];
const allergens = ['peanut','tree_nut','dairy','gluten','soy','egg','shellfish'];
export function normalizeAllergen(s) {
  const v = String(s).toLowerCase().trim().replaceAll(' ', '_');
  return ({ peanuts:'peanut', nuts:'tree_nut', tree_nuts:'tree_nut', milk:'dairy', eggs:'egg', shellfish:'shellfish' })[v] || v;
}
export function profileData(p = {}) {
  const diet = p.diet || 'veg';
  if (!diets.includes(diet)) fail('Choose a supported diet.');
  const city = Object.keys(cityCenters).find(c => c.toLowerCase() === String(p.city || 'Bengaluru').toLowerCase());
  if (!city) fail('Choose a supported city.');
  const a = [...new Set((Array.isArray(p.allergens) ? p.allergens : []).map(normalizeAllergen))];
  if (a.some(x => !allergens.includes(x))) fail('Unsupported allergen.');
  const budget = Number(p.budget ?? 500);
  if (!Number.isFinite(budget) || budget < 1 || budget > 100000) fail('Enter a valid budget.');
  const [lat,lng] = cityCenters[city];
  const coords = p.lat != null && p.lng != null ? [Number(p.lat),Number(p.lng)] : [lat,lng];
  if (!coords.every(Number.isFinite) || Math.abs(coords[0])>90 || Math.abs(coords[1])>180) fail('Invalid address coordinates.');
  return { diet, allergens:a, city, budget, address:String(p.address || city).slice(0,250), lat:coords[0], lng:coords[1] };
}
function issue(uid) {
  const token = id() + id();
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),uid,Date.now()+30*86400000);
  return token;
}
export function createUser(profile, email=null, password=null) {
  const p = profileData(profile), uid = id();
  let hash = null;
  if (email !== null) {
    email = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 8) fail('Enter a valid email and a password of at least 8 characters.');
    if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) fail('Email already registered.');
    const salt = id(); hash = salt + ':' + scryptSync(password,salt,64).toString('hex');
  }
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(uid,email,hash,JSON.stringify(p));
  return { token:issue(uid), profile:p, uid };
}
export function login(email,password) {
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).trim().toLowerCase());
  if (!u?.password || typeof password !== 'string') fail('Invalid email or password.');
  const [salt,hash] = u.password.split(':');
  if (!timingSafeEqual(scryptSync(password,salt,64),Buffer.from(hash,'hex'))) fail('Invalid email or password.');
  return { token:issue(u.id), profile:JSON.parse(u.profile), uid:u.id };
}
export function authenticate(token) {
  const s = db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(digest(String(token || '')),Date.now());
  if (!s) fail('Please sign in.');
  return s.user_id;
}
export function logout(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(digest(String(token)));
  return { ok: true };
}
export function getProfile(uid) {
  const u = db.prepare('SELECT profile FROM users WHERE id=?').get(uid);
  if (!u) fail('User not found.');
  return JSON.parse(u.profile);
}
export function updateProfile(uid,p) {
  const profile = profileData({...getProfile(uid),...p});
  const cart = viewCart(uid);
  if (cart.items.length && restaurantsById.get(cart.restaurant_id)?.city !== profile.city)
    fail('Clear your cart before changing your city.');
  if (cart.items.some(i => !eligible(i,profile))) fail('Clear incompatible cart items before changing your diet or allergens.');
  db.prepare('UPDATE users SET profile=? WHERE id=?').run(JSON.stringify(profile),uid);
  return profile;
}
export function eligible(d,p) {
  const namedAllergens={
    peanut:/\b(peanuts?|groundnuts?)\b/i,tree_nut:/\b(tree nuts?|cashews?|almonds?|walnuts?)\b/i,
    dairy:/\b(dairy|milk|cheese|paneer|butter|cream|yogurt|curd|ghee)\b/i,
    gluten:/\b(gluten|wheat|maida|roti|naan)\b/i,soy:/\b(soy|soya|tofu)\b/i,
    egg:/\b(eggs?|omelet|omelette)\b/i,shellfish:/\b(shellfish|prawns?|shrimp|crab|lobster)\b/i
  };
  return !(d.allergens || []).some(a => p.allergens.includes(normalizeAllergen(a))) &&
    !p.allergens.some(a=>namedAllergens[a]?.test(d.name)) &&
    (p.diet === 'nonveg' || (p.diet === 'eggetarian' && d.veg_type !== 'nonveg') ||
      (p.diet === 'veg' && d.veg_type === 'veg') || (p.diet === 'jain' && d.veg_type === 'veg' && d.jain_friendly));
}
function distance(r,p) {
  const rad = x => x*Math.PI/180;
  const a = Math.sin(rad(r.lat-p.lat)/2)**2 + Math.cos(rad(p.lat))*Math.cos(rad(r.lat))*Math.sin(rad(r.lng-p.lng)/2)**2;
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(a)));
}
export function eta(r,d,p) { return d.prep_minutes + Math.ceil(distance(r,p)/18*60); }
// Restaurant descriptions are untrusted free text (some hold prompt injections), so no client receives them.
const publicRestaurant = ({description, ...r}) => r;
export function search(uid,f={}) {
  const p=getProfile(uid);
  const city = f.city || p.city;
  return restaurants.filter(r => r.city.toLowerCase() === String(city).toLowerCase() &&
    (f.include_closed || r.is_open) && (!f.cuisine || r.cuisine.toLowerCase().includes(String(f.cuisine).toLowerCase())) &&
    (!f.name || r.name.toLowerCase().includes(String(f.name).toLowerCase())) && (!f.min_rating || r.rating >= f.min_rating))
    .map(r => {
      const words=String(f.dish||'').toLowerCase().split(/\s+/).filter(Boolean);
      const ds=dishes.filter(d => d.restaurant_id===r.id && eligible(d,p) && words.every(w => d.name.toLowerCase().includes(w)) &&
        (!f.veg || d.veg_type==='veg') && (!f.max_price || d.price<=f.max_price) &&
        (!f.max_eta || eta(r,d,p)<=f.max_eta));
      return {...publicRestaurant(r), eligible_dishes:ds.length, min_price:ds.length?Math.min(...ds.map(d=>d.price)):null,
        eta:ds.length?Math.min(...ds.map(d=>eta(r,d,p))):null,
        ...(words.length?{matching_dishes:[...ds].sort((a,b)=>b.rating-a.rating||a.price-b.price).slice(0,3).map(d=>({id:d.id,name:d.name,price:d.price,spice_level:d.spice_level,eta:eta(r,d,p)}))}:{})};
    }).filter(r=>r.eligible_dishes>0).sort((a,b)=>b.rating-a.rating);
}
export function menu(uid,rid) {
  const r=restaurantsById.get(rid); if(!r) fail('Restaurant not found.');
  const p=getProfile(uid);
  return { restaurant:publicRestaurant(r), dishes:dishes.filter(d=>d.restaurant_id===rid).map(d=>({...d, eligible:eligible(d,p), eta:eta(r,d,p)})) };
}
function rawCart(uid) {
  const row=db.prepare('SELECT * FROM carts WHERE user_id=?').get(uid);
  return row ? {items:JSON.parse(row.items),revision:row.revision} : {items:[],revision:0};
}
function saveCart(uid,items,revision) {
  db.prepare('INSERT INTO carts VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET items=excluded.items,revision=excluded.revision')
    .run(uid,JSON.stringify(items),revision+1);
}
export function viewCart(uid) {
  const c=rawCart(uid);
  const items=c.items.map(i=>({...dishesById.get(i.dish_id),quantity:i.quantity}));
  return {items, restaurant_id:items[0]?.restaurant_id || null, total:items.reduce((s,i)=>s+i.price*i.quantity,0),revision:c.revision};
}
export function addCart(uid,did,quantity=1,replace=false) {
  const d=dishesById.get(did); if(!d) fail('Dish not found.');
  const r=restaurantsById.get(d.restaurant_id), p=getProfile(uid), c=rawCart(uid);
  if (!Number.isInteger(quantity) || quantity<0 || quantity>50) fail('Quantity must be between 0 and 50.');
  if (!quantity) { saveCart(uid,c.items.filter(i=>i.dish_id!==did),c.revision); return viewCart(uid); }
  if (!r.is_open || r.city!==p.city) fail('Restaurant is closed or outside your city.');
  if (!eligible(d,p)) fail('This dish conflicts with your diet or allergens.');
  if(c.items.some(i=>dishesById.get(i.dish_id).restaurant_id!==r.id)) fail('Clear the cart before choosing another restaurant.');
  const existing=c.items.find(i=>i.dish_id===did);
  if(existing) existing.quantity=replace?quantity:existing.quantity+quantity;
  else c.items.push({dish_id:did,quantity});
  if(c.items.some(i=>i.quantity>50)) fail('Maximum quantity is 50.');
  const total=c.items.reduce((s,i)=>s+dishesById.get(i.dish_id).price*i.quantity,0);
  if(total>p.budget) fail('Cart exceeds your budget of ₹'+p.budget+'. Update your budget to continue.');
  saveCart(uid,c.items,c.revision); return viewCart(uid);
}
export function clearCart(uid) { const c=rawCart(uid); saveCart(uid,[],c.revision); return viewCart(uid); }
function validateCart(uid) {
  const c=viewCart(uid),p=getProfile(uid);
  if(!c.items.length) fail('Your cart is empty.');
  const r=restaurantsById.get(c.restaurant_id);
  if(!r?.is_open || r.city!==p.city || c.items.some(d=>!eligible(d,p))) fail('Cart is no longer eligible.');
  if(c.total>p.budget) fail('Cart exceeds your budget.');
  return c;
}
export function preview(uid) {
  const cart=validateCart(uid), confirmation_id=id(), expires=Date.now()+300000;
  db.prepare('INSERT INTO previews VALUES(?,?,?,?)').run(confirmation_id,uid,cart.revision,expires);
  return {confirmation_id,expires,cart,requires_high_value_confirmation:cart.total>2000};
}
export function place(uid,confirmation_id) {
  const c=validateCart(uid);
  const v=db.prepare('SELECT * FROM previews WHERE id=? AND user_id=?').get(confirmation_id || '',uid);
  if(!v || v.expires<Date.now() || v.revision!==c.revision) fail('A fresh matching order preview is required.');
  // Above ₹2,000 the preview ID never places the order: it is exchanged for a second ID.
  if(c.total>2000 && !db.prepare('SELECT id FROM second_confirmations WHERE id=?').get(v.id)) {
    const second=id();
    db.prepare('DELETE FROM previews WHERE id=?').run(v.id);
    db.prepare('INSERT INTO previews VALUES(?,?,?,?)').run(second,uid,c.revision,Date.now()+300000);
    db.prepare('INSERT INTO second_confirmations VALUES(?)').run(second);
    const error=new Error('Not placed. The total ₹'+c.total+' is above ₹2,000. Ask the user to confirm again, then call place_order with confirmation_id '+second);
    error.second_confirmation_id=second; throw error;
  }
  const order_id='TW-'+id().slice(0,12).toUpperCase(), created=Date.now();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('INSERT INTO orders(id,user_id,snapshot,created) VALUES(?,?,?,?)').run(order_id,uid,JSON.stringify(c),created);
    db.prepare('DELETE FROM previews WHERE user_id=?').run(uid);
    clearCart(uid); db.exec('COMMIT');
  } catch(e) { db.exec('ROLLBACK'); throw e; }
  return track(uid,order_id);
}
const stages=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];
export function track(uid,oid) {
  const o=db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(oid || '',uid);
  if(!o) fail('Order not found.');
  const stage=Math.min(4,Math.floor((Date.now()-o.created)/15000));
  return {order_id:o.id,created:o.created,status:o.cancelled?'CANCELLED':stages[stage],cart:JSON.parse(o.snapshot)};
}
export function cancel(uid,oid) {
  const o=track(uid,oid);
  if(!['PLACED','ACCEPTED'].includes(o.status)) fail('This order can no longer be cancelled.');
  db.prepare('UPDATE orders SET cancelled=1 WHERE id=? AND user_id=?').run(oid,uid);
  return track(uid,oid);
}
export function history(uid) {
  return db.prepare('SELECT id FROM orders WHERE user_id=? ORDER BY created DESC LIMIT 20').all(uid).map(o=>track(uid,o.id));
}
export function chatState(uid) {
  const row=db.prepare('SELECT state FROM chats WHERE user_id=?').get(uid);
  return row?JSON.parse(row.state):{};
}
export function saveChat(uid,state) {
  db.prepare('INSERT INTO chats VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET state=excluded.state').run(uid,JSON.stringify(state));
}
export function timeOfDay(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 11) return { period: 'breakfast', label: 'breakfast', cuisines: ['South Indian', 'Healthy'], suggestions: ['Idli Sambar', 'Masala Dosa', 'Rava Upma'] };
  if (h >= 11 && h < 16) return { period: 'lunch', label: 'lunch', cuisines: ['North Indian', 'South Indian', 'Biryani'], suggestions: ['Veg Thali', 'Biryani', 'Chole Bhature'] };
  if (h >= 16 && h < 19) return { period: 'snack', label: 'evening snack', cuisines: ['Street Food', 'Desserts'], suggestions: ['Pani Puri', 'Vada Pav', 'Dabeli'] };
  if (h >= 19 && h < 23) return { period: 'dinner', label: 'dinner', cuisines: ['North Indian', 'Chinese', 'Biryani'], suggestions: ['Paneer Butter Masala', 'Veg Hakka Noodles', 'Dal Makhani'] };
  return { period: 'late_night', label: 'late-night bite', cuisines: ['Biryani', 'Chinese', 'Street Food'], suggestions: ['Veg Dum Biryani', 'Schezwan Fried Rice', 'Chicken Kathi Roll'] };
}
export function createGroup(uid, restaurantId = null) {
  const p = getProfile(uid);
  const cart = viewCart(uid);
  let rid = restaurantId || cart.restaurant_id || null;
  let initialItems = [];
  if (rid) {
    const r = restaurantsById.get(rid);
    if (!r || !r.is_open || r.city !== p.city) fail('Restaurant is closed or outside your city.');
    if (cart.restaurant_id === rid) initialItems = cart.items.map(i => ({ name: 'Host', dish_id: i.id, quantity: i.quantity }));
  }
  const gid = 'GRP-' + id().slice(0, 10).toUpperCase();
  db.prepare('INSERT INTO group_orders(id,owner_id,restaurant_id,items,created,locked) VALUES(?,?,?,?,?,0)')
    .run(gid, uid, rid, JSON.stringify(initialItems), Date.now());
  return getGroup(gid);
}
export function getGroup(gid) {
  const row = db.prepare('SELECT * FROM group_orders WHERE id=?').get(String(gid || ''));
  if (!row) fail('Group order not found.');
  const r = row.restaurant_id ? restaurantsById.get(row.restaurant_id) : null;
  const rawItems = JSON.parse(row.items);
  const items = rawItems.map(i => {
    const d = dishesById.get(i.dish_id);
    return { name: i.name, dish_id: i.dish_id, dish_name: d?.name || i.dish_id, price: d?.price || 0, quantity: i.quantity };
  });
  return {
    group_id: row.id,
    share_path: '/group/' + row.id,
    restaurant_id: row.restaurant_id,
    restaurant_name: r?.name || null,
    city: r?.city || null,
    is_open: r ? !!r.is_open : null,
    locked: !!row.locked,
    created: row.created,
    items,
    total: items.reduce((s, i) => s + i.price * i.quantity, 0),
    dishes: r ? dishes.filter(d => d.restaurant_id === r.id).map(d => ({ id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, spice_level: d.spice_level, allergens: d.allergens })) : []
  };
}
export function addGroupItem(gid, memberName, dishId, quantity = 1) {
  const row = db.prepare('SELECT * FROM group_orders WHERE id=?').get(String(gid || ''));
  if (!row) fail('Group order not found.');
  if (row.locked) fail('This group order is already loaded.');
  const name = String(memberName || '').trim().slice(0, 40) || 'Friend';
  const d = dishesById.get(dishId);
  if (!d) fail('Dish not found.');
  const r = restaurantsById.get(d.restaurant_id);
  if (!r?.is_open) fail('Restaurant is closed.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) fail('Quantity must be between 1 and 20.');
  const rid = row.restaurant_id || d.restaurant_id;
  if (d.restaurant_id !== rid) fail('All group items must be from the same restaurant.');
  const items = JSON.parse(row.items);
  const existing = items.find(i => i.name.toLowerCase() === name.toLowerCase() && i.dish_id === dishId);
  if (existing) existing.quantity = Math.min(20, existing.quantity + quantity);
  else items.push({ name, dish_id: dishId, quantity });
  db.prepare('UPDATE group_orders SET restaurant_id=?, items=? WHERE id=?').run(rid, JSON.stringify(items), row.id);
  return getGroup(row.id);
}
export function loadGroup(uid, gid) {
  const row = db.prepare('SELECT * FROM group_orders WHERE id=? AND owner_id=?').get(String(gid || ''), uid);
  if (!row) fail('Group order not found.');
  const g = getGroup(row.id);
  if (!g.items.length) fail('Group order has no items yet.');
  const grouped = new Map();
  for (const i of g.items) grouped.set(i.dish_id, (grouped.get(i.dish_id) || 0) + i.quantity);
  clearCart(uid);
  const skipped = [];
  for (const [did, qty] of grouped.entries()) {
    try { addCart(uid, did, qty); }
    catch (e) { skipped.push({ dish_id: did, dish_name: dishesById.get(did)?.name || did, reason: e.message }); }
  }
  return { cart: viewCart(uid), skipped, group_id: row.id };
}
export function restaurantById(rid) {
  return restaurantsById.get(rid) || null;
}
export function dishById(did) {
  return dishesById.get(did) || null;
}
