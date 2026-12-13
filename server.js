const http = require('http'), fs = require('fs'), crypto = require('crypto');
const games = new Map();
const C = [[150,150],[450,150],[750,150],[150,450],[450,450],[750,450]];
const NAMES = ['Library','Great Hall','Chapel','Cellar','Kitchen','Armoury'];
const EDGES = [[0,1],[1,2],[3,4],[4,5],[0,3],[2,5]];
const ROOMS = C.map(([x,y]) => [x-100,y-85,200,170]);
const HALLS = EDGES.map(([a,b]) => [C[a][0]-25, C[a][1]-25, C[b][0]-C[a][0]+50, C[b][1]-C[a][1]+50]);
const STATIONS = C.map(([x,y]) => [x+60,y-50]);
const PASS = {0:5,5:0,2:3,3:2};
const BOTS = ['Ash','Bram','Cleo','Dunn','Edda','Finn','Greta','Hob','Ivy','Jory'];

const dist = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
const walk = (x,y) => [...ROOMS,...HALLS].some(([a,b,w,h]) => x>=a && x<=a+w && y>=b && y<=b+h);
const roomAt = p => C.reduce((m,c,i) => dist(p,c) < dist(p,C[m]) ? i : m, 0);
const rand = a => a[Math.floor(Math.random()*a.length)];
const clean = (s,n) => String(s||'').replace(/[<>&"']/g,'').trim().slice(0,n);
const living = g => g.players.filter(p => p.alive);
const say = (g,t) => { g.log.push(t); g.log = g.log.slice(-10); };

function route(a,b) {
  const q = [[a]], seen = new Set([a]);
  while (q.length) {
    const path = q.shift(), n = path[path.length-1];
    if (n === b) return path.map(i => C[i]);
    for (const e of EDGES) {
      const m = e[0]+e[1]-n;
      if (e.includes(n) && !seen.has(m)) { seen.add(m); q.push([...path,m]); }
    }
  }
  return [];
}

function add(g,name,bot) {
  const p = {id:++g.seq, key:crypto.randomUUID(), name, bot, alive:true, pos:[...C[1]], dx:0, dy:0, chores:[], path:[]};
  g.players.push(p);
  return p;
}

function reset(p) {
  Object.assign(p, {pos:[C[1][0]+Math.random()*80-40, C[1][1]+Math.random()*60-30], dx:0, dy:0, busy:0, path:[], goal:null, vote:null, spoke:false});
}

function start(g) {
  if (g.players.length < 4) return say(g,'Need at least 4 players. Add bots.');
  const order = [...g.players].sort(() => Math.random()-.5);
  const traitors = order.length >= 7 ? 2 : 1;
  order.forEach((p,i) => {
    reset(p);
    Object.assign(p, {role: i<traitors ? 'snuffer' : 'keeper', alive:true, known:false, bell:1, suspect:null, saw:false, cd:Date.now()+15000,
      chores: i<traitors ? [] : [0,1,2,3,4,5].sort(() => Math.random()-.5).slice(0,3)});
  });
  Object.assign(g, {phase:'play', bodies:[], log:[], dark:0, darkCd:0});
  say(g,'Night falls. Light your braziers.');
}

function check(g) {
  const a = living(g), s = a.filter(p => p.role==='snuffer').length;
  let win;
  if (!s) win = 'Keepers win. Every Snuffer is gone.';
  else if (s >= a.length-s) win = 'Snuffers win. The keep goes dark.';
  else if (g.players.every(p => p.role!=='keeper' || !p.chores.length)) win = 'Keepers win. All braziers are lit.';
  if (win) { g.phase = 'over'; say(g,win); }
}

function snuff(g,k) {
  if (k.role!=='snuffer' || !k.alive || Date.now() < k.cd) return;
  const v = living(g).find(p => p.role==='keeper' && dist(p.pos,k.pos) < 55);
  if (!v) return;
  v.alive = false; v.busy = 0; v.path = []; v.goal = null;
  k.cd = Date.now()+22000;
  g.bodies.push({id:v.id, pos:[...v.pos], at:Date.now()});
  for (const w of living(g)) if (w!==k && dist(w.pos,k.pos) < 180) { w.suspect = k.id; w.saw = true; }
  check(g);
}

function council(g,by,body) {
  g.phase = 'council'; g.ends = Date.now()+45000; g.log = []; g.accused = null; g.dark = 0;
  say(g, body ? `${by.name} found a cold lantern. Council!` : `${by.name} rang the bell. Council!`);
  if (body && by.bot && !by.suspect) {
    const near = living(g).find(p => p!==by && dist(p.pos,body.pos) < 200);
    if (near) by.suspect = near.id;
  }
  for (const p of g.players) {
    reset(p);
    if (!p.alive) p.known = true;
    p.talk = Date.now()+3000+Math.random()*10000;
  }
  g.bodies = [];
}

function botTalk(g,p) {
  p.spoke = true;
  if (p.role==='snuffer') p.suspect = rand(living(g).filter(q => q.role==='keeper')).id;
  const s = living(g).find(q => q.id===p.suspect && q!==p);
  if (s) { g.accused = s.id; say(g, `${p.name}: ${p.saw && p.role==='keeper' ? `I saw ${s.name} snuff someone!` : `I don't trust ${s.name}.`}`); }
  else say(g, `${p.name}: I saw nothing.`);
  p.vote = s ? s.id : (g.accused && g.accused!==p.id && Math.random()<.6 ? g.accused : 'skip');
}

function tally(g) {
  const a = living(g), n = {};
  for (const p of a) if (p.vote && p.vote!=='skip') n[p.vote] = (n[p.vote]||0)+1;
  const s = Object.entries(n).sort((x,y) => y[1]-x[1]);
  const skips = a.length - s.reduce((t,x) => t+x[1], 0);
  g.phase = 'play';
  if (s[0] && s[0][1] > (s[1]?.[1]||0) && s[0][1] > skips) {
    const out = a.find(p => p.id===+s[0][0]);
    out.alive = false; out.known = true;
    say(g, `${out.name} was banished. They were ${out.role==='snuffer' ? 'a Snuffer' : 'a Keeper'}.`);
  } else say(g,'No one was banished.');
  for (const p of g.players) { reset(p); p.suspect = null; p.saw = false; p.cd = Date.now()+15000; }
  check(g);
}

function use(g,p) {
  if (p.alive && p.bell && dist(p.pos,C[1]) < 40) { p.bell = 0; return council(g,p); }
  if (p.chores.some(r => dist(STATIONS[r],p.pos) < 40)) p.busy = Date.now()+3000;
}

function move(p,dx,dy) {
  if (walk(p.pos[0]+dx, p.pos[1])) p.pos[0] += dx;
  if (walk(p.pos[0], p.pos[1]+dy)) p.pos[1] += dy;
}

function botStep(g,p) {
  const now = Date.now();
  if (p.alive && p.role==='keeper') {
    const b = g.bodies.find(b => now-b.at > 1500 && dist(b.pos,p.pos) < 90);
    if (b) return council(g,p,b);
  }
  if (p.alive && p.role==='snuffer' && now > p.cd) {
    const v = living(g).find(q => q.role==='keeper' && dist(q.pos,p.pos) < 55);
    if (v && !living(g).some(q => q!==v && q.role==='keeper' && dist(q.pos,v.pos) < 150)) snuff(g,p);
  }
  if (p.busy) return;
  if (p.path.length) {
    const t = p.path[0], d = dist(t,p.pos), step = Math.min(11,d);
    if (d < 3) p.path.shift();
    else move(p, (t[0]-p.pos[0])/d*step, (t[1]-p.pos[1])/d*step);
  } else if (p.goal != null) { p.goal = null; p.busy = now+3000; }
  else if (p.alive || p.chores.length) {
    p.goal = p.chores.length ? p.chores[0] : rand([0,1,2,3,4,5]);
    p.path = [...route(roomAt(p.pos),p.goal), STATIONS[p.goal]];
  }
}

function tick(g) {
  const now = Date.now();
  if (g.phase==='play') for (const p of g.players) {
    if (g.phase!=='play') break;
    if (p.bot) botStep(g,p);
    else if (p.dx || p.dy) { p.busy = 0; const m = Math.hypot(p.dx,p.dy); move(p, p.dx/m*13, p.dy/m*13); }
    if (p.busy && now >= p.busy) {
      p.busy = 0;
      p.chores = p.chores.filter(r => dist(STATIONS[r],p.pos) >= 40);
      check(g);
    }
  }
  else if (g.phase==='council') {
    for (const p of living(g)) if (p.bot && !p.spoke && now > p.talk) botTalk(g,p);
    if (now > g.ends || living(g).every(p => p.vote)) tally(g);
  }
}

function view(g,me) {
  const play = g.phase==='play', ghost = !me.alive || !play;
  const sight = g.dark > Date.now() && me.role==='keeper' ? 80 : 190;
  const see = pos => ghost || dist(pos,me.pos) < sight;
  return {
    code:g.code, phase:g.phase, you:me.id, host:g.players.find(p => !p.bot)?.id, log:g.log, sight: ghost ? 2000 : sight,
    t: Math.max(0, Math.ceil((g.ends-Date.now())/1000)) || 0,
    left: g.players.reduce((n,p) => n+p.chores.length, 0),
    me: {pos:me.pos, role:me.role, alive:me.alive, chores:me.chores, busy:!!me.busy, cd:Math.max(0,Math.ceil((me.cd-Date.now())/1000))||0},
    bodies: g.bodies?.filter(b => see(b.pos)) || [],
    players: g.players.map(p => ({
      id:p.id, name:p.name, voted:!!p.vote,
      alive: play && me.alive ? !p.known : p.alive,
      snuffer: (g.phase==='over' || me.role==='snuffer') && p.role==='snuffer',
      pos: p===me || (see(p.pos) && (p.alive || !me.alive)) ? p.pos : null
    }))
  };
}

function act(g,p,m) {
  const host = g.players.find(q => !q.bot) === p, idle = g.phase==='lobby' || g.phase==='over';
  if (host && idle && m.type==='bot' && g.players.length < 10)
    add(g, BOTS.find(n => !g.players.some(q => q.name===n+' (bot)'))+' (bot)', true);
  if (host && idle && m.type==='start') start(g);
  if (m.type==='chat' && g.phase!=='play' && (p.alive || idle) && clean(m.text,120)) say(g, `${p.name}: ${clean(m.text,120)}`);
  if (g.phase==='council' && m.type==='vote' && p.alive && !p.vote)
    p.vote = living(g).some(q => q.id===m.id) ? m.id : 'skip';
  if (g.phase!=='play') return;
  if (m.type==='move') { p.dx = Math.sign(+m.dx||0); p.dy = Math.sign(+m.dy||0); }
  if (m.type==='use') use(g,p);
  if (m.type==='snuff') snuff(g,p);
  if (m.type==='report' && p.alive) { const b = g.bodies.find(b => dist(b.pos,p.pos) < 75); if (b) council(g,p,b); }
  if (p.role==='snuffer' && p.alive) {
    const r = roomAt(p.pos);
    if (m.type==='passage' && r in PASS && dist(p.pos,C[r]) < 110) p.pos = [...C[PASS[r]]];
    if (m.type==='blackout' && Date.now() > g.darkCd) { g.dark = Date.now()+15000; g.darkCd = Date.now()+45000; }
  }
}

setInterval(() => {
  for (const g of games.values()) {
    tick(g);
    for (const p of g.players) p.res?.write(`data: ${JSON.stringify(view(g,p))}\n\n`);
  }
}, 100);

http.createServer((req,res) => {
  const u = new URL(req.url,'http://x');
  if (u.pathname==='/events') {
    res.writeHead(200, {'content-type':'text/event-stream', 'cache-control':'no-cache'});
    const code = clean(u.searchParams.get('room'),4).toUpperCase() || crypto.randomBytes(2).toString('hex').toUpperCase();
    const g = games.get(code) || {code, seq:0, players:[], phase:'lobby', log:[], bodies:[]};
    const fail = e => res.end(`data: ${JSON.stringify({error:e})}\n\n`);
    if (g.phase!=='lobby' && g.phase!=='over') return fail('That game is already running. Try another code.');
    if (g.players.length >= 10) return fail('That room is full.');
    games.set(code,g);
    const p = add(g, clean(u.searchParams.get('name'),12) || 'Stranger', false);
    p.res = res;
    res.write(`data: ${JSON.stringify({hello:{key:p.key, code, C, NAMES, ROOMS, HALLS, STATIONS}})}\n\n`);
    req.on('close', () => {
      p.res = null;
      if (g.phase==='lobby') g.players = g.players.filter(q => q!==p);
      else { p.bot = true; p.spoke = false; p.talk = Date.now()+2000; p.path = []; p.goal = null; }
      if (!g.players.some(q => q.res)) games.delete(code);
    });
  } else if (req.method==='POST' && u.pathname==='/act') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 1000) req.destroy(); });
    req.on('end', () => {
      try {
        const m = JSON.parse(body), g = games.get(m.room), p = g?.players.find(q => q.key===m.key);
        if (p) act(g,p,m);
      } catch {}
      res.end();
    });
  } else {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8'});
    fs.createReadStream(__dirname+'/index.html').pipe(res);
  }
}).listen(process.env.PORT || 3000, () => console.log('Wickwatch running'));
