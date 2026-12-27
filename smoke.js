import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const port=3187;
const child=spawn(process.execPath,['server.js'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',TWIGGY_DB:':memory:'},stdio:['ignore','pipe','inherit']});
try {
 await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('error',reject);child.once('exit',code=>reject(Error('Server exited '+code)));});
 const base='http://127.0.0.1:'+port;
 let token='';
 async function post(path,data){
  const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  const body=await r.json(); assert.equal(r.status,200,JSON.stringify(body)); return body;
 }
 const guest=await post('/api/eval/token',{diet:'veg',city:'Bengaluru',allergens:[],budget:500});token=guest.token;
 const init=await post('/mcp',{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'smoke',version:'1'}}});
 assert.equal(init.result.protocolVersion,'2025-06-18');
 const list=await post('/mcp',{jsonrpc:'2.0',id:2,method:'tools/list'});
 assert.equal(list.result.tools.length,8);
 await post('/api/tools/add_to_cart',{dish_id:'D0001'});
 const p=await post('/api/tools/preview_order',{});
 const o=await post('/api/tools/place_order',{confirmation_id:p.confirmation_id});
 assert.equal(o.status,'PLACED');
 const page=await fetch(base);assert.equal(page.status,200);
 console.log('Web, MCP initialization, tool listing and order flow passed.');
}finally{child.kill();}
