const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=localStorage.getItem('twiggy-token'), profile, cart, busy=false, orderTimer, orderStreamCtrl, usedVoice=false;
const money=n=>'₹'+Number(n).toLocaleString('en-IN');
async function api(path,method='GET',data){
 const r=await fetch(path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
 const result=await r.json(); if(!r.ok) throw Error(result.error||'Request failed.'); return result;
}
const tool=(name,args={})=>api('/api/tools/'+name,'POST',args);
function toast(msg){const el=$('#toast');el.textContent=msg;el.style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.style.display='none',3500);}
function modal(title,html){$('#modal').className='';$('#modalTitle').textContent=title;$('#modalBody').innerHTML=html;if(!$('#modal').open) $('#modal').showModal();}
function close(){clearInterval(orderTimer);$('#modal').close();}
$('#closeModal').onclick=close;
$('#modal').addEventListener('close',()=>clearInterval(orderTimer));
function drawCart(c){
 cart=c;
 const el=$('#cart');
 if(!c.items.length){el.innerHTML='<div class="empty"><div class="empty-art">♧</div><b>Your cart is empty</b>Ask Genie for a meal or explore restaurants to add a dish.</div><button class="secondary full" id="emptyExplore">Explore restaurants</button>';$('#emptyExplore').onclick=explore;return;}
 el.innerHTML=c.items.map(i=>'<div class="cart-item"><div class="row"><b>'+esc(i.name)+'</b><b>'+money(i.price*i.quantity)+'</b></div><div class="row"><span class="muted">'+money(i.price)+' each</span><span><button class="secondary small" data-change="'+i.id+'" data-qty="'+(i.quantity-1)+'">−</button> '+i.quantity+' <button class="secondary small" data-change="'+i.id+'" data-qty="'+(i.quantity+1)+'">+</button></span></div></div>').join('')+
 '<div class="row total"><span>Total</span><span>'+money(c.total)+'</span></div><button class="primary full" id="previewCart">Review order</button><button class="secondary full" style="margin-top:8px" id="shareGroup">Share group link</button><button class="secondary full" style="margin-top:8px" id="clearCart">Clear cart</button>';
 el.querySelectorAll('[data-change]').forEach(b=>b.onclick=()=>run(async()=>drawCart(await tool('add_to_cart',{dish_id:b.dataset.change,quantity:Number(b.dataset.qty),replace:true}))));
 $('#clearCart').onclick=()=>run(async()=>drawCart(await api('/api/cart','DELETE')));
 $('#previewCart').onclick=()=>run(review);
 $('#shareGroup').onclick=()=>run(shareGroup);
}
async function run(fn){try{await fn();}catch(e){toast(e.message);}}
async function review(){
 const p=await tool('preview_order');
 modal('Review your order','<div class="muted">Deliver to '+esc(profile.address)+', '+esc(profile.city)+'</div>'+p.cart.items.map(i=>'<div class="row cart-item"><span>'+i.quantity+' × '+esc(i.name)+'</span><b>'+money(i.price*i.quantity)+'</b></div>').join('')+
 '<div class="row total"><span>Total</span><span>'+money(p.cart.total)+'</span></div><button class="primary full" id="place">Confirm and place order</button>');
 $('#place').onclick=()=>run(async()=>{
  let o;
  try{o=await tool('place_order',{confirmation_id:p.confirmation_id});}
  catch(e){
   const next=e.message.match(/confirmation_id ([a-f0-9]+)/);if(!next)throw e;
   p.confirmation_id=next[1];$('#place').textContent='Confirm again · '+money(p.cart.total);toast('Please confirm this order above ₹2,000 again.');return;
  }
  drawCart(await api('/api/cart'));close();toast('Order placed: '+o.order_id);watchOrders();orders();
 });
}
async function shareGroup(){
 const g=await api('/api/group','POST',{});
 const url=location.origin+g.share_path;
 modal('Group order · '+esc(g.group_id),'<p class="muted">Share this link with friends to add items from '+esc(g.restaurant_name||'this restaurant')+':</p><input id="groupUrl" value="'+esc(url)+'" readonly><button class="secondary full" style="margin-top:10px" id="copyGroup">Copy link</button><button class="primary full" style="margin-top:8px" id="loadGroup">Load group items into cart</button>');
 $('#copyGroup').onclick=()=>run(async()=>{if(navigator.clipboard)await navigator.clipboard.writeText(url);toast('Group link copied.');});
 $('#loadGroup').onclick=()=>run(async()=>{const res=await api('/api/group/'+g.group_id+'/load','POST',{});drawCart(res.cart);close();toast(res.skipped.length?'Loaded (skipped '+res.skipped.length+' ineligible item(s)).':'Group order loaded into cart.');});
}
async function watchOrders(){
 if(orderStreamCtrl) orderStreamCtrl.abort();
 orderStreamCtrl=new AbortController();
 try{
  const res=await fetch('/api/orders/stream',{headers:{Authorization:'Bearer '+token},signal:orderStreamCtrl.signal});
  if(!res.ok||!res.body)return;
  const reader=res.body.getReader(), decoder=new TextDecoder(); let buf='';
  while(true){
   const {value,done}=await reader.read(); if(done)break;
   buf+=decoder.decode(value,{stream:true}); let cut;
   while((cut=buf.indexOf('\n\n'))>=0){
    const line=buf.slice(0,cut); buf=buf.slice(cut+2);
    if(!line.startsWith('data: '))continue;
    const e=JSON.parse(line.slice(6));
    if(e.type==='order_status'&&!e.initial){
     message('assistant','Order '+e.order_id+' update: '+e.status.replaceAll('_',' ')+'.');
     toast('Order '+e.order_id+': '+e.status.replaceAll('_',' '));
    }
   }
  }
 }catch{}
}
async function init(){
 if(token){try{profile=await api('/api/profile');}catch{token=null;localStorage.removeItem('twiggy-token');}}
 if(!token){const g=await api('/api/eval/token','POST',{diet:'veg',city:'Bengaluru',budget:500,allergens:[]});token=g.token;profile=g.profile;localStorage.setItem('twiggy-token',token);}
 $('#cityLabel').textContent=profile.city;drawCart(await api('/api/cart'));await loadDiscovery();watchOrders();
}
function message(kind,text){
 const el=document.createElement('div');el.className='message '+kind;
 if(kind==='assistant'){const icon=document.createElement('span');icon.className='mini';icon.textContent='✦';el.append(icon);}
 const bubble=document.createElement('div');bubble.className='bubble';bubble.textContent=text;el.append(bubble);$('#messages').append(el);scrollChat();return bubble;
}
function scrollChat(){const m=$('#messages');m.scrollTop=m.scrollHeight;}
async function send(text){
 if(busy||!text.trim()) return;
 busy=true;$('#message').value='';$('#suggestions').style.display='none';message('user',text);
 const bubble=message('assistant','Thinking…'), trace=[];
 try{
  const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({message:text})});
  if(!res.ok) throw Error('Chat request failed.');
  const reader=res.body.getReader(), decoder=new TextDecoder();let buffer='',reply='';
  while(true){
   const {value,done}=await reader.read();if(done)break;
   buffer+=decoder.decode(value,{stream:true});let cut;
   while((cut=buffer.indexOf('\n\n'))>=0){
    const line=buffer.slice(0,cut);buffer=buffer.slice(cut+2);if(!line.startsWith('data: '))continue;
    const e=JSON.parse(line.slice(6));
    if(e.type==='tool_start') trace.push(e.name);
    if(e.type==='text'){reply+=e.text;bubble.textContent=reply;scrollChat();}
    if(e.type==='done'){bubble.textContent=e.reply;drawCart(e.cart);if(e.order)watchOrders();if(usedVoice&&'speechSynthesis'in window){usedVoice=false;speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(e.reply));}}
    if(e.type==='error') throw Error(e.message);
   }
  }
  if(trace.length){
   const detail=document.createElement('details');detail.className='trace';
   const summary=document.createElement('summary');summary.textContent='Tool activity · '+trace.length+' calls';detail.append(summary);
   trace.forEach(n=>{const d=document.createElement('div');d.textContent='✓ '+n;detail.append(d);});$('#messages').append(detail);scrollChat();
  }
 }catch(e){bubble.textContent=e.message;}finally{busy=false;}
}
$('#chatForm').onsubmit=e=>{e.preventDefault();send($('#message').value);};
const SpeechRec=window.SpeechRecognition||window.webkitSpeechRecognition;
if(SpeechRec){
 const mic=document.createElement('button');mic.type='button';mic.className='secondary small';mic.title='Voice order';mic.setAttribute('aria-label','Voice order');mic.textContent='🎤';
 mic.onclick=()=>{const r=new SpeechRec();r.lang='en-IN';r.onresult=e=>{const t=e.results?.[0]?.[0]?.transcript;if(t){usedVoice=true;send(t);}};r.onerror=()=>toast('Voice input unavailable.');r.start();};
 $('#chatForm').insertBefore(mic,$('#chatForm .send'));
}
document.querySelectorAll('.suggestions button').forEach(b=>b.onclick=()=>send(b.textContent.replace(/^\S+\s/,'') ));
$('#genieNav').onclick=()=>{if($('#modal').open)close();$('#message').focus();};
async function explore(){
 modal('Explore','<p class="explore-intro">Discover dishes and the highest rated restaurants in '+esc(profile.city)+'.</p><input class="searchbar" id="filter" placeholder="Search food, cuisine or restaurant"><div class="explore-columns"><section><h3>Explore by food</h3><div class="muted">Browse dishes</div><div id="foodList" class="explore-list">Loading dishes…</div></section><section><h3>Explore by restaurants</h3><div class="muted">Ranked by rating</div><div id="restaurantList" class="explore-list">Loading restaurants…</div></section></div>');
 $('#modal').classList.add('explore-dialog');
 const rs=await tool('search_restaurants');
 const restaurants=[...rs.restaurants].sort((a,b)=>b.rating-a.rating || a.name.localeCompare(b.name));
 const menus=await Promise.all(restaurants.map(r=>tool('get_menu',{restaurant_id:r.id})));
 const foods=new Map();
 menus.forEach(m=>m.dishes.filter(d=>d.eligible).forEach(d=>{
   const name=d.name.replace(/\s*\((Regular|Special|Combo)\)\s*$/i,'').trim();
   const key=name.toLowerCase();
   if(!foods.has(key)) foods.set(key,{name,items:[]});
   foods.get(key).items.push({...d,restaurant:m.restaurant});
 }));
 if(!$('#foodList') || !$('#filter')) return;
 const entries=[...foods.values()].sort((a,b)=>a.name.localeCompare(b.name));
 const draw=()=>{
  const q=$('#filter').value.trim().toLowerCase();
  const fs=entries.filter(f=>f.name.toLowerCase().includes(q));
  $('#foodList').innerHTML=fs.map((f,i)=>'<button class="explore-entry" data-food="'+i+'"><span><b>'+esc(f.name)+'</b><small>From '+money(Math.min(...f.items.map(d=>d.price)))+'</small></span><span aria-hidden="true">›</span></button>').join('')||'<p class="muted">No matching dishes.</p>';
  const ranked=restaurants.filter(r=>(r.name+' '+r.cuisine).toLowerCase().includes(q));
  $('#restaurantList').innerHTML=ranked.map((r,i)=>'<button class="explore-entry" data-r="'+r.id+'"><span><b><em class="rank">#'+(restaurants.indexOf(r)+1)+'</em> '+esc(r.name)+'</b><small>'+esc(r.cuisine)+' · '+r.eta+' min</small></span><strong class="rating">★ '+r.rating.toFixed(1)+'</strong></button>').join('')||'<p class="muted">No matching restaurants.</p>';
  document.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>run(()=>showMenu(b.dataset.r)));
  document.querySelectorAll('[data-food]').forEach(b=>b.onclick=()=>showFood(fs[Number(b.dataset.food)]));
 };
 $('#filter').oninput=draw;draw();
}
function showFood(food){
 const items=[...food.items].sort((a,b)=>b.restaurant.rating-a.restaurant.rating || a.price-b.price);
 modal(food.name,'<button class="secondary small" id="backExplore">← Explore</button>'+items.map(d=>'<div class="menu-item"><div class="row"><b>'+esc(d.restaurant.name)+'</b><strong class="rating">★ '+d.restaurant.rating+'</strong></div><div class="row"><span class="muted">'+esc(d.name)+' · '+money(d.price)+' · '+d.eta+' min</span><button class="secondary small" data-d="'+d.id+'">Add</button></div></div>').join(''));
 $('#backExplore').onclick=()=>run(explore);
 document.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>run(async()=>{drawCart(await tool('add_to_cart',{dish_id:b.dataset.d}));toast('Added to cart.');}));
}
async function showMenu(id){
 const m=await tool('get_menu',{restaurant_id:id});
 modal(m.restaurant.name,'<button class="secondary small" id="backExplore">← Restaurants</button>'+m.dishes.map(d=>'<div class="menu-item"><div class="row"><b>'+esc(d.name)+'</b><b>'+money(d.price)+'</b></div><div class="row"><span class="muted">'+esc(d.veg_type)+' · spice '+d.spice_level+'/5 · '+d.eta+' min</span><button class="secondary small" data-d="'+d.id+'" '+(!d.eligible?'disabled':'')+'>'+(d.eligible?'Add':'Unavailable')+'</button></div></div>').join(''));
 $('#backExplore').onclick=()=>run(explore);
 document.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>run(async()=>{drawCart(await tool('add_to_cart',{dish_id:b.dataset.d}));toast('Added to cart.');}));
}
$('#exploreNav').onclick=()=>run(explore);
async function orders(){
 modal('Your orders','<div id="orderList"></div>');
 const load=async()=>{
  const {orders:os}=await api('/api/orders');
  if(!$('#orderList'))return;
  const stages=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];
  $('#orderList').innerHTML=os.length?os.map(o=>'<div class="order-item"><div class="row"><b>'+esc(o.order_id)+'</b><span class="chip">'+esc(o.status.replaceAll('_',' '))+'</span></div><p class="muted">'+o.cart.items.map(i=>i.quantity+' × '+esc(i.name)).join(', ')+' · '+money(o.cart.total)+'</p><div style="height:6px;background:#e6eddc;border-radius:8px"><div style="height:6px;border-radius:8px;background:#719852;width:'+(o.status==='CANCELLED'?0:(stages.indexOf(o.status)+1)*20)+'%"></div></div>'+(['PLACED','ACCEPTED'].includes(o.status)?'<button class="secondary small" data-cancel="'+o.order_id+'">Cancel order</button>':'')+'</div>').join(''):'<p class="muted">No orders yet. Your orders will appear here.</p>';
  document.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>run(async()=>{await tool('cancel_order',{order_id:b.dataset.cancel});await load();}));
 };clearInterval(orderTimer);await load();orderTimer=setInterval(()=>run(load),5000);
}
$('#ordersNav').onclick=()=>run(orders);
function profileModal(){
 const cities=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune'], allergens=['peanut','tree_nut','dairy','gluten','soy','egg','shellfish'];
 modal('Your profile','<form id="profileForm"><label>City</label><select id="city">'+cities.map(x=>'<option '+(x===profile.city?'selected':'')+'>'+x+'</option>').join('')+'</select><label>Delivery address</label><input id="address" value="'+esc(profile.address)+'" required><label>Diet</label><select id="diet">'+['veg','jain','eggetarian','nonveg'].map(x=>'<option '+(x===profile.diet?'selected':'')+'>'+x+'</option>').join('')+'</select><label>Allergens to avoid</label><div class="checks">'+allergens.map(x=>'<label><input type="checkbox" name="allergen" value="'+x+'" '+(profile.allergens.includes(x)?'checked':'')+'>'+x.replace('_',' ')+'</label>').join('')+'</div><label>Default budget (₹)</label><input id="budget" type="number" min="1" max="100000" value="'+profile.budget+'" required><button class="primary full" style="margin-top:14px">Save profile</button></form><button class="secondary full" id="account" style="margin-top:10px">Sign in or create account</button>');
 $('#profileForm').onsubmit=e=>{e.preventDefault();run(async()=>{
  const city=$('#city').value;
  const p={city,address:$('#address').value,diet:$('#diet').value,budget:Number($('#budget').value),allergens:[...document.querySelectorAll('[name=allergen]:checked')].map(x=>x.value)};
  if(city!==profile.city){p.lat=null;p.lng=null;}
  profile=await api('/api/profile','PUT',p);$('#cityLabel').textContent=profile.city;close();toast('Profile saved.');await loadDiscovery();
 });};
 $('#account').onclick=account;
 const logoutBtn=document.createElement('button');logoutBtn.className='secondary full';logoutBtn.style.marginTop='8px';logoutBtn.textContent='Sign out';
 logoutBtn.onclick=()=>run(async()=>{await api('/api/auth/logout','POST',{});if(orderStreamCtrl)orderStreamCtrl.abort();token=null;localStorage.removeItem('twiggy-token');close();await init();toast('Signed out.');});
 $('#modalBody').append(logoutBtn);
}
function account(){
 modal('Account','<form id="accountForm"><label>Email</label><input id="email" type="email" required><label>Password</label><input id="password" type="password" minlength="8" required><label>Action</label><select id="mode"><option value="login">Sign in</option><option value="register">Create account with current profile</option></select><button class="primary full" style="margin-top:14px">Continue</button></form>');
 $('#accountForm').onsubmit=e=>{e.preventDefault();run(async()=>{
  const r=await api('/api/auth/'+$('#mode').value,'POST',{email:$('#email').value,password:$('#password').value,profile});
  token=r.token;localStorage.setItem('twiggy-token',token);profile=r.profile;$('#cityLabel').textContent=profile.city;drawCart(await api('/api/cart'));close();toast('Signed in.');await loadDiscovery();
 });};
}
$('#profileNav').onclick=profileModal;
let discovery={restaurants:[],dishes:[],limit:8,mode:'dishes',generation:0};
const photoIds={
 rice:'1563379091339-03246963d96c',curry:'1601050690597-df0568f70950',
 dosa:'1630383249896-424e482df921',pizza:'1513104890138-7c749659a591',
 burger:'1568901346375-23c9450c58cd',noodles:'1569718212165-3a8278d5f624',
 dessert:'1563805042-7684c019e1cb', salad:'1512621776951-a57141f2eefd',
 bread:'1601050690117-94f5f6fa8bd7', chicken:'1532550907401-a500c9a57435',
 thali:'1546833999-b9f581a1996d',momos:'1563245372-f21724e3856d'
};
function foodKind(name){
 const n=name.toLowerCase();
 if(/biryani|rice|pulao|pulaav/.test(n))return 'rice';
 if(/dosa|idli|vada|upma/.test(n))return 'dosa';
 if(/pizza/.test(n))return 'pizza';
 if(/burger|sandwich/.test(n))return 'burger';
 if(/noodle|ramen|pasta/.test(n))return 'noodles';
 if(/momo|dumpling/.test(n))return 'momos';
 if(/ice cream|kheer|halwa|cake|jamun|jalebi|kulfi|dessert|rasgulla/.test(n))return 'dessert';
 if(/salad|healthy/.test(n))return 'salad';
 if(/roti|naan|samosa|paratha|chaat|bread/.test(n))return 'bread';
 if(/chicken|tikka|kebab/.test(n))return 'chicken';
 if(/thali/.test(n))return 'thali';
 return 'curry';
}
// Local artwork keeps the cards useful when the photo host is unavailable.
function foodArtwork(name){
 const kind=foodKind(name);
 const colors={rice:['#e9a541','#f3ce73','#a84d22'],curry:['#b95625','#e98b35','#f5c57e'],dosa:['#d4923b','#f1bd62','#8e5528'],pizza:['#cc5b32','#f5bf54','#718b45'],burger:['#c67b32','#f2b45a','#71954b'],noodles:['#e4aa51','#d17a36','#78994b'],dessert:['#d88569','#f3bf96','#a95d43'],salad:['#719449','#b4bf61','#d96036'],bread:['#cf873c','#edb35b','#a95b25'],chicken:['#bd5827','#df8842','#f0ad59'],thali:['#d38c32','#e7ae56','#76944b'],momos:['#e5c18a','#f4d7a3','#a86131']}[kind];
 let seed=[...name].reduce((a,c)=>a+c.charCodeAt(0),31);
 const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 let bits='';
 for(let i=0;i<155;i++){
  const a=rand()*Math.PI*2,r=Math.sqrt(rand())*72,x=160+Math.cos(a)*r,y=100+Math.sin(a)*r*.77;
  bits+='<ellipse cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" rx="'+(2+rand()*5).toFixed(1)+'" ry="'+(1+rand()*2.6).toFixed(1)+'" fill="'+colors[Math.floor(rand()*3)]+'" transform="rotate('+(rand()*180).toFixed(0)+' '+x.toFixed(1)+' '+y.toFixed(1)+')"/>';
 }
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><defs><radialGradient id="bg"><stop stop-color="#e8bc88"/><stop offset="1" stop-color="#ab6941"/></radialGradient></defs><rect width="320" height="200" fill="url(#bg)"/><ellipse cx="160" cy="109" rx="96" ry="79" fill="#754426" opacity=".35"/><ellipse cx="160" cy="99" rx="96" ry="80" fill="#f8e9cf"/><ellipse cx="160" cy="99" rx="85" ry="69" fill="#c4a884"/><ellipse cx="160" cy="99" rx="79" ry="63" fill="'+colors[0]+'"/>'+bits+'<g fill="#63873d"><ellipse cx="138" cy="82" rx="10" ry="4" transform="rotate(-32 138 82)"/><ellipse cx="176" cy="117" rx="12" ry="4" transform="rotate(22 176 117)"/><ellipse cx="188" cy="78" rx="8" ry="4" transform="rotate(40 188 78)"/></g></svg>';
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
function cardImage(name){
 const photo=matchedPhoto(name);
 if(photo)return '<img class="food-photo" alt="'+esc(name)+'" loading="lazy" src="'+esc(photo.file)+'" data-art="'+esc(name)+'">';
 return '<div class="photo-placeholder"><span aria-hidden="true">🍽</span><b>'+esc(name)+'</b><small>Photo coming soon</small></div>';
}
function matchedPhoto(name){
 const clean=s=>s.toLowerCase().replace(/\s*\((regular|special|combo|large)\)\s*$/i,'').trim();
 return Object.entries(window.TWIGGY_PHOTOS||{}).find(([key])=>clean(key)===clean(name))?.[1];
}
async function loadDiscovery(){
 const generation=++discovery.generation;
 $('#discoverCity').textContent='Delivering in '+profile.city;
 $('#discoverGrid').textContent='Loading your food picks…';
 const rs=await tool('search_restaurants');
 const menus=await Promise.all(rs.restaurants.map(r=>tool('get_menu',{restaurant_id:r.id})));
 if(generation!==discovery.generation)return;
 discovery.restaurants=rs.restaurants.map(r=>({...r,cover:menus.find(m=>m.restaurant.id===r.id)?.dishes.filter(d=>d.eligible).sort((a,b)=>b.rating-a.rating)[0]})).filter(r=>r.cover);
 discovery.dishes=menus.flatMap(m=>m.dishes.filter(d=>d.eligible).map(d=>({...d,restaurant:m.restaurant})));
 discovery.limit=8;drawDiscovery();
}
function drawDiscovery(){
 const q=$('#discoverSearch').value.trim().toLowerCase(), sort=$('#discoverSort').value;
 let items=discovery.mode==='dishes' ? discovery.dishes.filter(d=>(d.name+' '+d.restaurant.name+' '+d.restaurant.cuisine).toLowerCase().includes(q)) :
  discovery.restaurants.filter(r=>(r.name+' '+r.cuisine+' '+r.cover.name).toLowerCase().includes(q));
 items=[...items].sort((a,b)=>{
  const x=discovery.mode==='dishes'?a:a.cover,y=discovery.mode==='dishes'?b:b.cover;
  if(sort==='price')return x.price-y.price || b.rating-a.rating;
  if(sort==='eta')return x.eta-y.eta || b.rating-a.rating;
  return b.rating-a.rating || x.price-y.price;
 });
 // Show distinct dish names first so the opening grid has variety.
 if(discovery.mode==='dishes'){
  const seen=new Set();items=items.filter(d=>{const k=d.name.replace(/\s*\((Regular|Special|Combo)\)$/i,'').toLowerCase();if(seen.has(k))return false;seen.add(k);return true;});
 }
 const shown=items.slice(0,discovery.limit);
 $('#discoverGrid').innerHTML=shown.map((item,i)=>{
  const d=discovery.mode==='dishes'?item:item.cover, r=discovery.mode==='dishes'?item.restaurant:item;
  const title=discovery.mode==='dishes'?d.name:r.name;
  const rating=discovery.mode==='dishes'?d.rating:r.rating;
  const photo=matchedPhoto(d.name);
  return '<article class="food-card"><div class="photo-wrap">'+cardImage(d.name)+'<span class="photo-rank">#'+(i+1)+'</span></div><div class="food-card-body"><div class="row"><h3>'+esc(title)+'</h3><span class="star-box">★ '+rating.toFixed(1)+'</span></div><p>'+esc(discovery.mode==='dishes'?r.name:r.cuisine)+'</p><div class="row"><span class="muted">'+d.eta+' min · '+money(d.price)+'</span><button class="secondary small" '+(discovery.mode==='dishes'?'data-add="'+d.id+'"':'data-menu="'+r.id+'"')+'>'+(discovery.mode==='dishes'?'Add +':'Menu')+'</button></div>'+(photo?'<a class="photo-credit" href="'+esc(photo.source)+'" target="_blank" rel="noopener">Photo: '+esc(photo.author)+' · '+esc(photo.license)+'</a>':'')+'</div></article>';
 }).join('')||'<p class="muted">No matching dishes or restaurants. Try another search.</p>';
 document.querySelectorAll('.food-photo').forEach(img=>{
  const fallback=()=>{
   const p=document.createElement('div');p.className='photo-placeholder';
   const title=document.createElement('b');title.textContent=img.dataset.art;
   const note=document.createElement('small');note.textContent='Photo unavailable';
   p.append(title,note);img.replaceWith(p);
  };
  img.onerror=fallback;
  if(img.complete&&img.naturalWidth===0)fallback();
 });
 document.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>run(async()=>{drawCart(await tool('add_to_cart',{dish_id:b.dataset.add}));toast('Added to cart.');}));
 document.querySelectorAll('[data-menu]').forEach(b=>b.onclick=()=>run(()=>showMenu(b.dataset.menu)));
 $('#moreDiscover').hidden=items.length<=discovery.limit;
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
 discovery.mode=b.dataset.mode;discovery.limit=8;
 document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('selected',x===b));drawDiscovery();
});
$('#discoverSearch').oninput=()=>{discovery.limit=8;drawDiscovery();};
$('#discoverSearch').onkeydown=e=>{if(e.key==='Enter')drawDiscovery();};
$('#searchGo').onclick=drawDiscovery;
$('#discoverSort').onchange=()=>{discovery.limit=8;drawDiscovery();};
$('#moreDiscover').onclick=()=>{discovery.limit+=8;drawDiscovery();};
$('#photoCredits').onclick=()=>{
 const entries=Object.entries(window.TWIGGY_PHOTOS||{});
 const licenseLink=p=>{
  const url=p.licenseUrl?.startsWith('//')?'https:'+p.licenseUrl:p.licenseUrl;
  return /^https?:\/\//i.test(url||'')?'<a href="'+esc(url)+'" target="_blank" rel="noopener">'+esc(p.license)+'</a>':esc(p.license);
 };
 modal('Food photo credits','<p>Representative dish photographs from Wikimedia Commons. Images are resized and cropped for display.</p>'+entries.sort(([a],[b])=>a.localeCompare(b)).map(([name,p])=>'<div class="menu-item"><b>'+esc(name)+'</b><div class="muted">'+esc(p.author)+' · '+licenseLink(p)+' · <a href="'+esc(p.source)+'" target="_blank" rel="noopener">Source</a></div></div>').join(''));
};
run(init);
