const RADIUS = 150, MAX_HEALTH = 100;
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") return new Response("Light Tag AR server online");
    if (url.pathname !== "/ws") return new Response("Not found", {status:404});
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket required",{status:426});
    const id = env.GAME_ROOM.idFromName("public-world");
    return env.GAME_ROOM.get(id).fetch(request);
  }
};
export class GameRoom {
  constructor(ctx, env) { this.ctx=ctx; this.env=env; this.players=new Map(); this.sockets=new Map(); this.cooldowns=new Map(); }
  async fetch() {
    const pair=new WebSocketPair(), client=pair[0], server=pair[1]; server.accept();
    const id=crypto.randomUUID();
    this.players.set(id,{id,name:"Player",lat:null,lon:null,health:MAX_HEALTH,score:0,lastSeen:Date.now()});
    this.sockets.set(id,server);
    server.send(JSON.stringify({type:"welcome",id}));
    server.addEventListener("message",e=>this.message(id,e.data));
    server.addEventListener("close",()=>this.remove(id));
    server.addEventListener("error",()=>this.remove(id));
    this.broadcast();
    return new Response(null,{status:101,webSocket:client});
  }
  remove(id){this.players.delete(id);this.sockets.delete(id);this.cooldowns.delete(id);this.broadcast();}
  distance(a,b){
    if(a.lat===null||b.lat===null||a.lon===null||b.lon===null)return Infinity;
    const r=Math.PI/180, d1=(b.lat-a.lat)*r, d2=(b.lon-a.lon)*r;
    const h=Math.sin(d1/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(d2/2)**2;
    return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
  }
  message(id,raw){
    let d; try{d=JSON.parse(raw)}catch{return}
    const p=this.players.get(id); if(!p)return;
    if(d.type==="update"){
      const lat=Number(d.lat),lon=Number(d.lon);
      if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;
      p.name=String(d.name||"Player").replace(/[<>]/g,"").slice(0,16);
      p.lat=lat;p.lon=lon;p.lastSeen=Date.now();this.broadcast();
    }
    if(d.type==="tag"){
      const t=this.players.get(String(d.target)),now=Date.now();
      if(!t||t.id===id||t.health<=0||now-(this.cooldowns.get(id)||0)<3000||this.distance(p,t)>RADIUS)return;
      this.cooldowns.set(id,now);t.health=Math.max(0,t.health-10);p.score+=10;this.broadcast();
    }
  }
  broadcast(){
    const now=Date.now();
    for(const [id,p] of this.players){
      if(now-p.lastSeen>60000){this.remove(id);continue;}
      const nearby=[];
      for(const q of this.players.values())if(q.id!==id&&this.distance(p,q)<=RADIUS)nearby.push({id:q.id,name:q.name,health:q.health,score:q.score});
      const s=this.sockets.get(id);
      if(s)try{s.send(JSON.stringify({type:"state",me:{health:p.health,score:p.score},players:nearby}))}catch{this.remove(id)}
    }
  }
}
