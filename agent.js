import * as c from './commerce.js';
import { callTool } from './tools.js';

const allergenWords = {
  peanut: /\b(peanuts?|groundnuts?|moongfali|singdana)\b/i,
  tree_nut: /\b(tree[ _-]?nuts?|cashews?|almonds?|walnuts?|kaju|badam)\b/i,
  dairy: /\b(dairy|milk|cheese|paneer|butter|cream|yogurt|curd|ghee|doodh|dahi|makkhan)\b/i,
  gluten: /\b(gluten|wheat|maida|roti|naan|gehu)\b/i,
  soy: /\b(soy|soya|tofu)\b/i,
  egg: /\b(eggs?|omelet|omelette|anda|ande)\b/i,
  shellfish: /\b(shellfish|prawns?|shrimp|crab|lobster|jhinga)\b/i
};

// Covers all 46 unique base dish names in data/dishes.json plus common food terms.
const foodWords = [
  'biryani', 'dosa', 'idli', 'vada', 'upma', 'rice', 'curry', 'paneer', 'chicken', 'fish',
  'prawn', 'egg', 'mutton', 'crab', 'pizza', 'burger', 'noodles', 'soup', 'salad', 'roti',
  'naan', 'paratha', 'thali', 'samosa', 'chaat', 'kebab', 'pasta', 'momos', 'sandwich',
  'pulao', 'roll', 'kathi', 'manchurian', 'pav bhaji', 'pani puri', 'dabeli', 'bhel puri',
  'vada pav', 'khichdi', 'chole bhature', 'chole', 'bhature', 'dal makhani', 'dal',
  'rogan josh', 'kheer', 'gulab jamun', 'rasmalai', 'custard', 'chikki', 'brownie',
  'ice cream', 'halwa', 'cake', 'jalebi', 'quinoa', 'sprouts', 'hakka', 'schezwan',
  'chettinad', 'kung pao', 'dessert'
];
const cuisines = ['South Indian', 'North Indian', 'Chinese', 'Biryani', 'Seafood', 'Desserts', 'Healthy', 'Street Food'];
const dessertRe = /\b(kheer|gulab|rasmalai|custard|chikki|brownie|ice cream|halwa|cake|jalebi|laddu|sweet|dessert|kulfi|rasgulla|meetha|mithai)\b/i;

const numberMap = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, dus: 10
};

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function containsWord(s, w) {
  if (w.includes(' ')) return new RegExp('\\b' + escapeRe(w) + '\\b', 'i').test(s);
  return new RegExp('\\b' + escapeRe(w) + 's?\\b', 'i').test(s);
}
// Splits "no paneer" / "without rice and dal" / "paneer nahi" into the text to search for and the foods to avoid.
function splitNegations(text) {
  const food = '(?:' + [...foodWords].sort((a, b) => b.length - a.length).map(escapeRe).join('|') + ')s?';
  const list = food + '(?:\\s*(?:,|and|or)\\s*' + food + ')*';
  const re = new RegExp('\\b(?:no|not|without|avoid|skip|allergic to|allergy to|free of|don\'?t want)\\s+(?:any\\s+|the\\s+|more\\s+)?(' + list + ')\\b|\\b(' + list + ')(?:[ -]free|\\s+(?:nahi|mat))\\b', 'gi');
  const avoid = [];
  const positive = text.replace(re, (m, a, b) => { avoid.push(...foodWords.filter(w => containsWord(a || b, w))); return ' '; });
  return { positive, avoid };
}
function parseNumWord(token) {
  if (!token) return null;
  const n = Number(token);
  if (Number.isInteger(n) && n > 0) return Math.min(50, n);
  return numberMap[token.toLowerCase()] || null;
}
function numericQuantity(s) {
  if (/\b(double it|double|dobara)\b/i.test(s) && /\bdouble\b/i.test(s)) return 2;
  const numKeys = Object.keys(numberMap).join('|');
  const m = s.match(new RegExp('\\b(?:make\\s+(?:it|that|the\\s+\\w+(?:\\s+\\w+)?)|change\\s+(?:quantity|qty)\\s+to|for|quantity|qty|order|add|want|get|give\\s+me|send|bhejo|lao|chahiye)\\s+(\\d+|' + numKeys + ')\\b', 'i'));
  if (m) return parseNumWord(m[1]) || 1;
  const h = s.match(new RegExp('\\b(\\d+|' + numKeys + ')\\s+(?:plates?|orders?|biryanis?|dosas?|idlis?|bowls?|pieces?)\\b', 'i'));
  if (h) return parseNumWord(h[1]) || 1;
  const trailing = s.match(new RegExp('\\b(\\d+|' + numKeys + ')\\s+(?:kar\\s+do|kardo|chahiye|de\\s+do|lao|bhejo)\\b', 'i'));
  if (trailing) return parseNumWord(trailing[1]) || 1;
  return 1;
}
function parseQuantityEdit(text) {
  const numKeys = Object.keys(numberMap).join('|');
  if (/^(double\s+it|make\s+it\s+double)[.! ]*$/i.test(text)) return { qty: 2, targetText: '' };
  const simple = text.match(new RegExp('^(?:make\\s+(?:it|that)|(?:change\\s+)?(?:quantity|qty)(?:\\s+to)?|set\\s+(?:quantity|qty)\\s+to)\\s+(\\d+|' + numKeys + ')[.! ]*$', 'i'));
  if (simple) return { qty: parseNumWord(simple[1]), targetText: '' };
  const hinglish = text.match(new RegExp('^(?:(?:ise|isko)\\s+)?(\\d+|' + numKeys + ')\\s+(?:kar\\s+do|kardo)[.! ]*$', 'i'));
  if (hinglish) return { qty: parseNumWord(hinglish[1]), targetText: '' };
  const named = text.match(new RegExp('^make\\s+(?:the\\s+)?(.+?)\\s+(\\d+|' + numKeys + ')[.! ]*$', 'i'));
  if (named && !['it', 'that'].includes(named[1].toLowerCase())) {
    return { qty: parseNumWord(named[2]), targetText: named[1] };
  }
  return null;
}

function restoreTempBudget(uid, state) {
  if (state.tempBudgetRestore != null) {
    try { c.updateProfile(uid, { budget: state.tempBudgetRestore }); } catch {}
    state.tempBudgetRestore = null;
  }
}

function pastOrderStats(uid) {
  const orders = c.history(uid).filter(o => o.status !== 'CANCELLED' && o.cart?.items?.length);
  const dishCounts = new Map();
  const restCounts = new Map();
  for (const o of orders) {
    if (o.cart.restaurant_id) restCounts.set(o.cart.restaurant_id, (restCounts.get(o.cart.restaurant_id) || 0) + 1);
    for (const item of o.cart.items) {
      dishCounts.set(item.id, (dishCounts.get(item.id) || 0) + item.quantity);
    }
  }
  return { orders, dishCounts, restCounts };
}

function normalizeHinglish(text) {
  return text
    .replace(/\b(kam\s+teekha|kam\s+tikha|halka)\b/gi, 'mild')
    .replace(/\b(teekha|tikha|masaledar)\b/gi, 'spicy')
    .replace(/\bshakahari\b/gi, 'vegetarian')
    .replace(/\b(meetha|mithai)\b/gi, 'dessert')
    .replace(/\b(bhookh|khana)\b/gi, 'meal')
    .replace(/\b(bina|bagair)\s+/gi, 'without ')
    .replace(/\b(ke\s+neeche|se\s+kam|ke\s+andar|tak)\s*₹?\s*(\d+)/gi, 'under ₹$2')
    .replace(/\b₹?\s*(\d+)\s*(?:ke\s+neeche|se\s+kam|ke\s+andar|tak)\b/gi, 'under ₹$1')
    .replace(/\b(\d+)\s*(?:min|minute|minutes)\s+mein\b/gi, 'in $1 minutes')
    .replace(/\b(badal\s+do|badlo|badal)\b/gi, 'swap');
}

function suggestedPromptForTime(uid, profile, stats) {
  const tod = c.timeOfDay();
  if (stats.orders.length) {
    const latest = stats.orders[0];
    const r = c.restaurantById(latest.cart.restaurant_id);
    const items = latest.cart.items.map(i => i.quantity + ' × ' + i.name).join(', ');
    if (r && r.city === profile.city) {
      return `Good ${tod.label} time! Would you like your usual from ${r.name} (${items}), or something else like ${tod.suggestions.slice(0, 2).join(' or ')}?`;
    }
  }
  return `For ${tod.label} in ${profile.city}, popular picks include ${tod.suggestions.join(', ')}. What would you like to order?`;
}

export function parseReply(rawText) {
  let input = rawText, isYes = false;
  const yes = rawText.match(/^(?:yes|yep|yeah|sure|okay|ok|confirm(?:ed)?|go ahead|order now|place (?:it|the order)|haan|han|ha|theek hai|thik hai|bilkul|pakka|kar do|kardo)\b/i);
  if (yes) {
    const rest = rawText.slice(yes[0].length)
      .replace(/\b(please|pls|bhai|ji|thanks|thank you|go ahead|confirm|order it|place (?:it|the order)|do it|kar do|kardo)\b/gi, ' ')
      .replace(/^[\s,.!-]*(?:(?:but|and|aur|lekin)\b)?[\s,]*/i, '').replace(/[\s,.!]+$/, '').replace(/\s+/g, ' ');
    if (rest) input = rest; else isYes = true;
  }
  const isNo = /^(no|nope|cancel|never mind|nevermind|nahi|nah|rehne do|ruko|mat karo)[.! ]*$/i.test(rawText);
  return { input, isYes, isNo };
}

export function parseConstraints(message) {
  const text = normalizeHinglish(String(message));
  const { avoid } = splitNegations(text);
  const phrases = text.replace(/\b(?:no|without)\s+(?:paneer|roti|naan)s?\b/gi, ' ')
    .match(/(?:no |without |allergic to |allergy to |free of |avoid |free |mat |nahi )[^,.!?]+|\b\w+[ -]free\b/gi) || [];
  const allergens = Object.entries(allergenWords).filter(([, re]) => phrases.some(w => re.test(w))).map(([k]) => k);
  const diet = /\bjain\b/i.test(text) ? 'jain' : /\b(vegetarian|veggie|veg)\b/i.test(text) ? 'veg' : null;
  const max = text.match(/(?:under|below|within|budget(?: of)?|less than)\s*₹?\s*(\d+)/i);
  return { allergens, avoid, diet, maxTotal: max ? Number(max[1]) : null };
}

export function respond(uid, message, emit = () => {}) {
  const rawText = String(message || '').trim().slice(0, 2000);
  const { input, isYes } = parseReply(rawText);
  const text = normalizeHinglish(input);
  const lower = text.toLowerCase();
  const state = c.chatState(uid);
  const profile = c.getProfile(uid);
  const stats = pastOrderStats(uid);
  let calls = 0;

  const tool = (name, args = {}) => {
    calls++;
    emit({ type: 'tool_start', name, args });
    const result = callTool(uid, name, args);
    emit({ type: 'tool_end', name, result });
    return result;
  };
  const finish = (reply, extra = {}) => {
    state.lastReply = reply;
    c.saveChat(uid, state);
    return { reply, toolCalls: calls, cart: c.viewCart(uid), ...extra };
  };
  function previewReply(prefix = '') {
    const p = tool('preview_order');
    state.confirmation = p.confirmation_id;
    state.highValue = p.requires_high_value_confirmation;
    const names = p.cart.items.map(i => i.quantity + ' × ' + i.name).join(', ');
    const highNote = state.highValue ? 'This exceeds ₹2,000, so I will need a second confirmation. ' : '';
    const tempNote = state.tempBudgetRestore != null
      ? `(Default budget ₹${state.tempBudgetRestore} will be restored after this order.) ` : '';
    return finish(prefix + `Your cart is ready — ${names}. Total ₹${p.cart.total}. ${highNote}${tempNote}Would you like me to place the order?`, { preview: p });
  }

  if (!rawText) return finish(suggestedPromptForTime(uid, profile, stats));

  // Confirmations (English + Hinglish)
  if (isYes) {
    if (state.pendingBudget) {
      const pending = state.pendingBudget;
      state.pendingBudget = null;
      const origBudget = state.tempBudgetRestore ?? profile.budget;
      state.tempBudgetRestore = origBudget;
      c.updateProfile(uid, { budget: pending.total });
      state.maxTotal = pending.total;
      c.clearCart(uid);
      const pendingItems = pending.items || [{ dish_id: pending.dish, quantity: pending.quantity }];
      for (const item of pendingItems) tool('add_to_cart', { dish_id: item.dish_id, quantity: item.quantity });
      return previewReply(`Temporarily allowing ₹${pending.total} for this order (your default budget stays ₹${origBudget}). `);
    }
    if (!state.confirmation) {
      return finish('Please choose a meal first. I’ll show a preview before placing it.');
    }
    try {
      const o = tool('place_order', { confirmation_id: state.confirmation });
      state.confirmation = null;
      restoreTempBudget(uid, state);
      return finish(`Order ${o.order_id} placed! You can follow its progress in chat and the Orders panel.`, { order: o });
    } catch (e) {
      if (e.second_confirmation_id) {
        state.confirmation = e.second_confirmation_id;
        return finish('Your total is above ₹2,000. Please confirm once more to place this order.');
      }
      state.confirmation = null;
      restoreTempBudget(uid, state);
      return finish(e.message + ' Please request a new preview.');
    }
  }

  // Cancel / pause (English + Hinglish)
  if (/^(no|nope|cancel|never mind|nevermind|nahi|nah|rehne do|ruko|mat karo)[.! ]*$/i.test(rawText)) {
    state.confirmation = null;
    state.pendingBudget = null;
    restoreTempBudget(uid, state);
    return finish('Order placement paused. Your cart is still available to edit.');
  }

  // Quantity edits ("make it two", "make it six", "double it", "make the dosa two", "do kar do")
  const qtyEdit = parseQuantityEdit(text);
  if (qtyEdit) {
    state.confirmation = null;
    state.pendingBudget = null;
    const cart = tool('view_cart');
    if (!cart.items.length) return finish('Which dish should I change the quantity for?');
    let targetItem = null;
    if (qtyEdit.targetText) {
      targetItem = cart.items.find(i =>
        i.name.toLowerCase().includes(qtyEdit.targetText.toLowerCase()) ||
        foodWords.some(w => containsWord(qtyEdit.targetText, w) && containsWord(i.name, w))
      );
      if (!targetItem) {
        return finish(`I couldn't find "${qtyEdit.targetText}" in your cart. Current items: ${cart.items.map(i => i.name).join(', ')}. Which dish should I update?`);
      }
    } else if (cart.items.length === 1) {
      targetItem = cart.items[0];
    } else {
      return finish('Which dish should I change the quantity for?');
    }
    const newQty = qtyEdit.qty || 1;
    const projectedTotal = cart.total - targetItem.price * targetItem.quantity + targetItem.price * newQty;
    try {
      if (state.maxTotal && projectedTotal > state.maxTotal) {
        return finish('That quantity exceeds your requested budget. Would you like a cheaper dish?');
      }
      if (projectedTotal > profile.budget) {
        state.tempBudgetRestore = state.tempBudgetRestore ?? profile.budget;
        const updatedItems = cart.items.map(i => ({ dish_id: i.id, quantity: i.id === targetItem.id ? newQty : i.quantity }));
        state.pendingBudget = { items: updatedItems, total: projectedTotal };
        const hv = projectedTotal > 2000 ? ' This also exceeds ₹2,000, so I will ask for a second confirmation before placing.' : '';
        return finish(`That brings the total to ₹${projectedTotal}, above your default budget of ₹${profile.budget}.${hv} Allow ₹${projectedTotal} for this order?`);
      }
      tool('add_to_cart', { dish_id: targetItem.id, quantity: newQty, replace: true });
      return previewReply();
    } catch (e) {
      return finish(e.message);
    }
  }

  // Swaps (strict matching when user names a specific dish!)
  if (/\b(swap|replace|change)\b/i.test(text)) {
    state.confirmation = null;
    state.pendingBudget = null;
    const cart = tool('view_cart');
    if (!cart.items.length) return finish('Your cart is empty. What dish would you like to order first?');
    const oldPart = text.split(/\b(?:for|with|to)\b/i)[0] || text;
    const namedInOld = foodWords.filter(w => containsWord(oldPart, w));
    let old = null;
    if (namedInOld.length) {
      old = cart.items.find(i => namedInOld.some(w => containsWord(i.name, w))) || null;
      if (!old) {
        const current = cart.items.map(i => i.name).join(', ');
        return finish(`I couldn’t find ${namedInOld.join(' / ')} in your cart (currently: ${current}). Which item should I swap?`);
      }
    } else {
      old = cart.items.length === 1 ? cart.items[0] : null;
    }
    if (!old) return finish('Which dish in your cart should I swap?');
    const m = tool('get_menu', { restaurant_id: old.restaurant_id });
    const p = state.constraints || profile;
    const target = text.split(/\b(?:for|with|to)\b/i).slice(1).join(' ');
    const wanted = foodWords.filter(w => containsWord(splitNegations(target).positive, w));
    const less = /less spicy|mild/i.test(text);
    const more = /\bspicy|spicier\b/i.test(text) && !less;
    const budgetCap = Math.min(profile.budget, state.maxTotal || Infinity);
    const options = m.dishes.filter(d =>
      d.id !== old.id && c.eligible(d, p) &&
      (!less || d.spice_level < old.spice_level) &&
      (!more || d.spice_level > old.spice_level) &&
      wanted.every(w => containsWord(d.name, w)) &&
      !(state.avoid || []).some(w => containsWord(d.name, w)) &&
      cart.total - old.price * old.quantity + d.price * old.quantity <= budgetCap
    );
    options.sort((a, b) => b.rating - a.rating || a.price - b.price);
    if (!options.length) return finish('I couldn’t find a suitable replacement in this restaurant.');
    tool('add_to_cart', { dish_id: old.id, quantity: 0 });
    tool('add_to_cart', { dish_id: options[0].id, quantity: old.quantity });
    return previewReply(`Swapped ${old.name} for ${options[0].name}. `);
  }

  // G2: Preference memory — repeat past order ("my usual", "usual from X", "reorder", "mera usual", "pichla order")
  if (/\b(my usual|your usual|the usual|usual from|repeat (?:my )?(?:last )?order|reorder|same as last|order again|mera usual|pichla order|wahi order|dobara order)\b/i.test(text)) {
    state.confirmation = null;
    state.pendingBudget = null;
    restoreTempBudget(uid, state);
    if (!stats.orders.length) {
      return finish('You don’t have any past orders yet! ' + suggestedPromptForTime(uid, profile, stats));
    }
    const namedPastRest = c.restaurants.find(r => r.city === profile.city && lower.includes(r.name.toLowerCase()));
    const chosenOrder = namedPastRest
      ? stats.orders.find(o => o.cart.restaurant_id === namedPastRest.id)
      : stats.orders[0];
    if (!chosenOrder) {
      return finish(`I couldn’t find a past order from ${namedPastRest.name}. Would you like me to browse their current menu?`);
    }
    const rest = c.restaurantById(chosenOrder.cart.restaurant_id);
    if (!rest || !rest.is_open || rest.city !== profile.city) {
      return finish(`Your usual restaurant (${rest?.name || 'previous restaurant'}) is currently closed or outside ${profile.city}. Would you like something similar?`);
    }
    const m = tool('get_menu', { restaurant_id: rest.id });
    const skipped = [];
    const toAdd = [];
    for (const prev of chosenOrder.cart.items) {
      const live = m.dishes.find(d => d.id === prev.id);
      if (!live || !live.eligible) skipped.push(prev.name);
      else toAdd.push({ dish: live, quantity: prev.quantity });
    }
    if (!toAdd.length) {
      return finish(`Your previous order from ${rest.name} conflicts with your current diet or allergen settings. Would you like a fresh pick?`);
    }
    const total = toAdd.reduce((s, x) => s + x.dish.price * x.quantity, 0);
    if (total > profile.budget) {
      state.tempBudgetRestore = profile.budget;
      state.pendingBudget = { items: toAdd.map(x => ({ dish_id: x.dish.id, quantity: x.quantity })), total };
      return finish(`Your usual from ${rest.name} totals ₹${total}, above your default budget of ₹${profile.budget}. Allow ₹${total} for this order?`);
    }
    c.clearCart(uid);
    for (const x of toAdd) tool('add_to_cart', { dish_id: x.dish.id, quantity: x.quantity });
    const note = skipped.length ? ` (Skipped ${skipped.join(', ')} due to your current preferences.) ` : '';
    return previewReply(`Re-creating your usual from ${rest.name}. ${note}`);
  }

  // Time-of-day suggestions
  if (/^(what should i eat|suggest(?: something| food| a meal)?|recommend(?: something)?|any suggestions|kya khaun|kuch suggest karo)[.?! ]*$/i.test(rawText)) {
    state.confirmation = null;
    state.pendingBudget = null;
    return finish(suggestedPromptForTime(uid, profile, stats));
  }

  // Parse fresh meal request constraints
  const { positive, avoid } = splitNegations(text);
  // "No paneer" rules out that food only, not every dairy dish. Allergy wording still excludes the allergen.
  const allergyText = text.replace(/\b(?:no|without)\s+(?:paneer|roti|naan)s?\b/gi, ' ');
  const excluded = Object.entries(allergenWords).filter(([k, re]) => {
    const words = allergyText.match(/(?:no |without |allergic to |allergy to |free of |avoid |free |mat |nahi )[^,.!?]+|\b\w+[ -]free\b/gi) || [];
    return words.some(w => re.test(w));
  }).map(([k]) => k);
  const constraints = { ...profile, allergens: [...new Set([...profile.allergens, ...excluded])] };
  if (/\bjain\b/i.test(text)) constraints.diet = 'jain';
  else if (/\b(vegetarian|veggie|veg)\b/i.test(text) && constraints.diet !== 'jain') constraints.diet = 'veg';

  const requested = foodWords.filter(w => containsWord(positive, w));
  const wantsDessert = /\bdesserts?\b/i.test(positive);
  const specific = requested.filter(w => {
    if (w === 'dessert') return false; // a category, matched by dessertRe below
    if (['curry', 'rice'].includes(w) && requested.length > 1) return false;
    // Remove substrings already covered by a longer matched phrase (e.g. "chole" inside "chole bhature").
    if (requested.some(other => other !== w && other.length > w.length && other.includes(w))) return false;
    return true;
  });
  const cuisine = cuisines.find(x => x !== 'Biryani' && lower.includes(x.toLowerCase()));
  const named = c.restaurants.find(r => r.city === profile.city && lower.includes(r.name.toLowerCase()));
  const maxMatch = text.match(/(?:under|below|within|budget(?: of)?|less than)\s*₹?\s*(\d+)/i);
  const maxTotal = Math.min(profile.budget, maxMatch ? Number(maxMatch[1]) : Infinity);
  const etaMatch = text.match(/(\d+)\s*(?:minutes?|mins?)/i);
  const quantity = numericQuantity(text);
  const elsewhere = !named && c.restaurants.find(r => new RegExp('\\b' + escapeRe(r.name) + '\\b', 'i').test(text));
  // A numbered restaurant name such as "Spice House 7" that matches nothing in the catalogue.
  const unknown = !named && !elsewhere && rawText.match(/\bfrom\s+([A-Z][\w'&]*(?:\s+[A-Z][\w'&]*)*\s+\d+)\b/)?.[1];
  if (elsewhere || unknown) {
    state.confirmation = null;
    state.pendingBudget = null;
    restoreTempBudget(uid, state);
    const why = elsewhere ? `${elsewhere.name} is in ${elsewhere.city}, not ${profile.city}` : `I couldn’t find a restaurant called ${unknown} in ${profile.city}`;
    return finish(`${why}, so I haven’t ordered anything. Which food would you like from a ${profile.city} restaurant?`);
  }
  const spicy = /\bspicy\b/i.test(text);
  const mild = /\b(mild|less spicy|light)\b/i.test(text);

  if (!specific.length && !cuisine && !named && !spicy && !mild && !wantsDessert && !avoid.length && !/\b(jain|vegetarian|veg|meal|lunch|dinner|breakfast|snack)\b/i.test(text)) {
    state.confirmation = null;
    state.pendingBudget = null;
    restoreTempBudget(uid, state);
    return finish(stats.orders.length ? suggestedPromptForTime(uid, profile, stats) : 'What kind of food would you like?');
  }

  state.confirmation = null;
  state.pendingBudget = null;
  restoreTempBudget(uid, state);
  state.constraints = constraints;
  state.avoid = avoid;
  state.maxTotal = maxTotal;

  // Push safe filters into search_restaurants to avoid unnecessary get_menu calls.
  const searchArgs = {};
  if (cuisine) searchArgs.cuisine = cuisine;
  if (named) searchArgs.name = named.name;
  if (constraints.diet === 'veg' || constraints.diet === 'jain') searchArgs.veg = true;
  if (maxMatch) searchArgs.max_price = Math.floor(maxTotal / quantity);
  if (etaMatch) searchArgs.max_eta = Number(etaMatch[1]);

  const found = tool('search_restaurants', searchArgs);
  let wanted = specific, notice = '';
  const cityIds = new Set(c.restaurants.filter(r => r.city === profile.city).map(r => r.id));
  const sold = words => c.dishes.some(d => cityIds.has(d.restaurant_id) && words.every(w => containsWord(d.name, w)));
  const main = specific.find(w => ['paneer', 'chicken', 'mutton', 'fish', 'prawn', 'egg'].includes(w));
  if (main && specific.length > 1 && !sold(specific) && sold([main])) {
    wanted = [main];
    notice = `No restaurant in ${profile.city} lists ${[...specific].sort((a, b) => (b === main) - (a === main)).join(' ')}, so this is a different ${main} dish. `;
  }
  const candidates = [];
  for (const r of found.restaurants) {
    const m = tool('get_menu', { restaurant_id: r.id });
    for (const d of m.dishes) {
      if (!d.eligible || !c.eligible(d, constraints) || (maxMatch && d.price * quantity > maxTotal)) continue;
      if (constraints.allergens.some(a => allergenWords[a]?.test(d.name))) continue;
      if (etaMatch && d.eta > Number(etaMatch[1])) continue;
      if (wanted.length && !wanted.every(w => containsWord(d.name, w))) continue;
      if (avoid.some(w => containsWord(d.name, w))) continue;
      if (wantsDessert && !dessertRe.test(d.name)) continue;
      if ((spicy && d.spice_level < 4) || (mild && d.spice_level > 2)) continue;
      candidates.push({ ...d, restaurant: r, pastScore: (stats.dishCounts.get(d.id) || 0) * 2 + (stats.restCounts.get(r.id) || 0) });
    }
  }
  if (!candidates.length) {
    return finish('I couldn’t find a matching dish in your city within these dietary, allergy, price and delivery constraints. Would you like to change the food or budget?');
  }
  candidates.sort((a, b) => b.rating - a.rating || b.pastScore - a.pastScore || a.price - b.price || a.eta - b.eta);
  const chosen = candidates.find(d => d.price * quantity <= maxTotal) || candidates[0];
  const total = chosen.price * quantity;
  if (total > profile.budget) {
    state.tempBudgetRestore = profile.budget;
    state.pendingBudget = { dish: chosen.id, quantity, total };
    const hv = total > 2000 ? ' This also exceeds ₹2,000, so I will ask for a second confirmation before placing.' : '';
    return finish(notice + `The matching meal (${quantity} × ${chosen.name}) totals ₹${total}, above your default budget of ₹${profile.budget}.${hv} Allow ₹${total} for this order?`);
  }
  try {
    c.clearCart(uid);
    tool('add_to_cart', { dish_id: chosen.id, quantity });
    return previewReply(notice);
  } catch (e) {
    return finish(e.message);
  }
}
