import * as c from './commerce.js';
const str={type:'string'}, num={type:'number'}, int={type:'integer'}, bool={type:'boolean'};
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const list=items=>({type:'array',items});
const dishProps={id:str,restaurant_id:str,name:str,veg_type:str,jain_friendly:bool,spice_level:int,allergens:list(str),price:num,prep_minutes:int,rating:num,eligible:bool,eta:int,quantity:int};
const restaurantProps={id:str,name:str,city:str,cuisine:str,description:str,lat:num,lng:num,rating:num,open_hours:str,is_open:bool,price_band:int,eligible_dishes:int,min_price:num,eta:int,matching_dishes:list(obj({id:str,name:str,price:num,spice_level:int,eta:int}))};
const cartSchema=obj({items:list(obj(dishProps)),restaurant_id:{type:['string','null']},total:num,revision:int});
export const definitions=[
 {name:'search_restaurants',description:'Find restaurants in the user city. Pass dish to get matching dishes with their IDs. Filters apply to eligible dishes. ETA includes preparation and travel.',inputSchema:obj({city:str,cuisine:str,name:str,dish:str,veg:bool,max_price:num,min_rating:num,max_eta:int,include_closed:bool}),outputSchema:obj({restaurants:list(obj(restaurantProps))})},
 {name:'get_menu',description:'Read a restaurant menu and item eligibility.',inputSchema:obj({restaurant_id:str},['restaurant_id']),outputSchema:obj({restaurant:obj(restaurantProps),dishes:list(obj(dishProps))})},
 {name:'add_to_cart',description:'Add an eligible dish. Set replace to update quantity; quantity zero removes it.',inputSchema:obj({dish_id:str,quantity:{type:'integer',minimum:0,maximum:50},replace:bool},['dish_id']),outputSchema:cartSchema},
 {name:'view_cart',description:'Read the current cart.',inputSchema:obj({}),outputSchema:cartSchema},
 {name:'preview_order',description:'Preview the current cart. Show the total and items to the user and obtain confirmation before placing.',inputSchema:obj({}),outputSchema:obj({confirmation_id:str,expires:num,cart:cartSchema,requires_high_value_confirmation:bool})},
 {name:'place_order',description:'Place a previously previewed order after the user explicitly confirms. For totals above ₹2,000 the first call is rejected and returns a second confirmation ID; ask the user again before using it.',inputSchema:obj({confirmation_id:str,high_value_confirmed:bool},['confirmation_id']),outputSchema:orderSchema()},
 {name:'track_order',description:'Get the current status of an order.',inputSchema:obj({order_id:str},['order_id']),outputSchema:orderSchema()},
 {name:'cancel_order',description:'Cancel an order if it has not started preparing.',inputSchema:obj({order_id:str},['order_id']),outputSchema:orderSchema()}
];
function orderSchema(){return obj({order_id:str,created:num,status:str,cart:cartSchema});}
function validate(schema,args){
 if(!args || typeof args!=='object' || Array.isArray(args)) c.fail('Expected an argument object.');
 for(const key of schema.required || []) if(args[key]===undefined) c.fail('Missing '+key);
 for(const [key,value] of Object.entries(args)){
  const s=schema.properties[key]; if(!s) c.fail('Unknown argument: '+key);
  if(s.type==='integer' ? !Number.isInteger(value) : typeof value!==s.type) c.fail('Invalid '+key);
  if(s.minimum!==undefined && value<s.minimum || s.maximum!==undefined && value>s.maximum) c.fail('Invalid '+key);
 }
}
export function callTool(uid,name,args={}){
 const def=definitions.find(d=>d.name===name); if(!def) c.fail('Unknown tool.');
 validate(def.inputSchema,args);
 switch(name){
  case 'search_restaurants': return {restaurants:c.search(uid,args)};
  case 'get_menu': return c.menu(uid,args.restaurant_id);
  case 'add_to_cart': return c.addCart(uid,args.dish_id,args.quantity??1,args.replace??false);
  case 'view_cart': return c.viewCart(uid);
  case 'preview_order': return c.preview(uid);
  case 'place_order': return c.place(uid,args.confirmation_id);
  case 'track_order': return c.track(uid,args.order_id);
  case 'cancel_order': return c.cancel(uid,args.order_id);
 }
}
