const http = require('http'), fs = require('fs'), crypto = require('crypto');
const games = new Map();
const C = [[300,220],[1000,220],[1700,220],[300,660],[1000,660],[1700,660],[300,1100],[1000,1100],[1700,1100]];
const NAMES = ['Hall of Mirrors','Big Top','Ferris Wheel','Ghost Train','Carousel Plaza','Snack Shack','Dunk Tank','Arcade','Generator'];
const EDGES = [[0,1],[1,2],[1,4],[4,7],[3,4],[0,3],[3,6],[6,7],[7,8],[5,8],[2,5]];
const SIZE = [[380,280],[520,340],[420,360],[440,260],[460,320],[320,300],[360,260],[460,280],[320,260]];
const ROOMS = C.map(([x,y],i) => [x-SIZE[i][0]/2, y-SIZE[i][1]/2, ...SIZE[i]]);
const HALLS = EDGES.map(([a,b]) => [C[a][0]-45, C[a][1]-45, C[b][0]-C[a][0]+90, C[b][1]-C[a][1]+90]);
const STATIONS = C.map(([x,y]) => [x+110,y-70]);
const PASS = {0:8,8:0,2:6,6:2,3:5,5:3};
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
  const p = {id:++g.seq, key:crypto.randomUUID(), name, bot, alive:true, pos:[...C[4]], dx:0, dy:0, chores:[], path:[]};
  g.players.push(p);
  return p;
}

function reset(p) {
  Object.assign(p, {pos:[C[4][0]+Math.random()*80-40, C[4][1]+Math.random()*60-30], dx:0, dy:0, busy:0, path:[], goal:null, vote:null, spoke:false});
}

function start(g) {
  if (g.players.length < 4) return say(g,'Need at least 4 players. Add bots.');
  const order = [...g.players].sort(() => Math.random()-.5);
  const traitors = order.length >= 7 ? 2 : 1;
  order.forEach((p,i) => {
    reset(p);
    Object.assign(p, {role: i<traitors ? 'snuffer' : 'keeper', alive:true, known:false, bell:1, suspect:null, saw:false, cd:Date.now()+15000, mask:0, maskUntil:0, maskCd:0, sticky:0, step:0, job:null,
      chores: i<traitors ? [] : [0,1,2,3,5,6,7,8].sort(() => Math.random()-.5).slice(0,4)});
  });
  Object.assign(g, {phase:'play', bodies:[], log:[], dark:0, darkCd:0, prints:[], ride:0, rideCd:Date.now()+30000});
  say(g,'Closing time. Finish your jobs.');
}

function check(g) {
  const a = living(g), s = a.filter(p => p.role==='snuffer').length;
  let win;
  if (!s) win = 'Carnies win. Every Gremlin is gone.';
  else if (s >= a.length-s) win = 'Gremlins win. The funfair is theirs.';
  else if (g.players.every(p => p.role!=='keeper' || !p.chores.length)) win = 'Carnies win. The funfair is locked up.';
  if (win) { g.phase = 'over'; say(g,win); }
}

function snuff(g,k) {
  if (k.role!=='snuffer' || !k.alive || Date.now() < k.cd) return;
  const v = living(g).find(p => p.role==='keeper' && dist(p.pos,k.pos) < 80);
  if (!v) return;
  v.alive = false; v.busy = 0; v.path = []; v.goal = null;
  k.cd = Date.now()+22000; k.sticky = Date.now()+7000;
  g.bodies.push({id:v.id, pos:[...v.pos], at:Date.now()});
  for (const w of living(g)) if (w!==k && dist(w.pos,k.pos) < 300) { w.suspect = k.maskUntil > Date.now() ? k.mask : k.id; w.saw = true; }
  check(g);
}

function council(g,by,body) {
  g.phase = 'council'; g.ends = Date.now()+45000; g.log = []; g.accused = null; g.dark = 0; g.ride = 0; g.prints = [];
  say(g, body ? `${by.name} found a dizzy carny. Council!` : `${by.name} rang the bell. Council!`);
  if (body && by.bot && !by.suspect) {
    const near = living(g).find(p => p!==by && dist(p.pos,body.pos) < 200);
    if (near) by.suspect = near.id;
  }
  for (const p of g.players) {
    reset(p);
    if (!p.alive) p.known = true;
    p.talk = Date.now()+3000+Math.random()*10000; p.maskUntil = p.sticky = 0;
  }
  g.bodies = [];
}

function botTalk(g,p) {
  p.spoke = true;
  if (p.role==='snuffer') p.suspect = rand(living(g).filter(q => q.role==='keeper')).id;
  const s = living(g).find(q => q.id===p.suspect && q!==p);
  if (s) { g.accused = s.id; say(g, `${p.name}: ${p.saw && p.role==='keeper' ? `I saw ${s.name} bonk someone!` : `I don't trust ${s.name}.`}`); }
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
    say(g, `${out.name} was banished. They were ${out.role==='snuffer' ? 'a Gremlin' : 'a Carny'}.`);
  } else say(g,'No one was banished.');
  for (const p of g.players) { reset(p); p.suspect = null; p.saw = false; p.cd = Date.now()+15000; }
  check(g);
}

function use(g,p) {
  if (p.alive && p.bell && dist(p.pos,C[4]) < 60) { p.bell = 0; return council(g,p); }
  if (g.ride && p.alive && dist(p.pos,STATIONS[2]) < 80) { g.ride = 0; g.rideCd = Date.now()+50000; return say(g,`${p.name} stopped the runaway wheel!`); }
  const r = p.chores.find(r => dist(STATIONS[r],p.pos) < 60);
  if (r != null) { p.job = r; p.jobAt = Date.now(); p.res?.write(`data: {"job":${r}}\n\n`); }
}

function move(p,dx,dy) {
  if (walk(p.pos[0]+dx, p.pos[1])) p.pos[0] += dx;
  if (walk(p.pos[0], p.pos[1]+dy)) p.pos[1] += dy;
}

function botStep(g,p) {
  const now = Date.now();
  if (p.alive && p.role==='keeper') {
    const b = g.bodies.find(b => now-b.at > 1500 && dist(b.pos,p.pos) < 130);
    if (b) return council(g,p,b);
  }
  if (p.alive && p.role==='snuffer' && now > p.cd) {
    const v = living(g).find(q => q.role==='keeper' && dist(q.pos,p.pos) < 80);
    if (v && !living(g).some(q => q!==v && q.role==='keeper' && dist(q.pos,v.pos) < 250)) snuff(g,p);
  }
  if (g.ride && p.alive && p.role==='keeper') {
    if (dist(p.pos,STATIONS[2]) < 60) return use(g,p);
    if (!p.rush) { p.rush = true; p.busy = 0; p.goal = 2; p.path = [...route(roomAt(p.pos),2), STATIONS[2]]; }
  } else p.rush = false;
  if (p.alive && p.role==='snuffer') { if (Math.random()<.005) power(g,p,'ride'); if (Math.random()<.02) power(g,p,'mask'); }
  if (p.busy) return;
  if (p.path.length) {
    const t = p.path[0], d = dist(t,p.pos), step = Math.min(18,d);
    if (d < 3) p.path.shift();
    else move(p, (t[0]-p.pos[0])/d*step, (t[1]-p.pos[1])/d*step);
  } else if (p.goal != null) { p.goal = null; p.busy = now+3000; }
  else if (p.alive || p.chores.length) {
    p.goal = p.chores.length ? p.chores[0] : rand([0,1,2,3,5,6,7,8]);
    p.path = [...route(roomAt(p.pos),p.goal), STATIONS[p.goal]];
  }
}

function power(g,p,type) {
  const now = Date.now();
  if (g.phase!=='play' || p.role!=='snuffer' || !p.alive) return;
  if (type==='ride' && !g.ride && now > g.rideCd) { g.ride = now+45000; say(g,'RUNAWAY FERRIS WHEEL! Stop it within 45 seconds!'); }
  if (type==='mask' && now > p.maskCd) { p.mask = rand(living(g).filter(q => q.role==='keeper')).id; p.maskUntil = now+15000; p.maskCd = now+40000; }
}

function tick(g) {
  const now = Date.now();
  if (g.phase==='play') {
    g.prints = g.prints.filter(f => now-f.at < 8000);
    for (const p of g.players) if (p.sticky > now && ++p.step%2===0) g.prints.push({pos:[...p.pos], at:now});
    if (g.ride && now > g.ride) { g.phase = 'over'; say(g,'The wheel flew off. Gremlins win!'); }
  }
  if (g.phase==='play') for (const p of g.players) {
    if (g.phase!=='play') break;
    if (p.bot) botStep(g,p);
    else if (p.dx || p.dy) { p.busy = 0; const m = Math.hypot(p.dx,p.dy); move(p, p.dx/m*22, p.dy/m*22); }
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
  const sight = g.dark > Date.now() && me.role==='keeper' ? 150 : 380;
  const see = pos => ghost || dist(pos,me.pos) < sight;
  return {
    code:g.code, phase:g.phase, you:me.id, host:g.players.find(p => !p.bot)?.id, log:g.log, sight: ghost ? 2000 : sight,
    t: Math.max(0, Math.ceil((g.ends-Date.now())/1000)) || 0,
    left: g.players.reduce((n,p) => n+p.chores.length, 0),
    me: {pos:me.pos, role:me.role, alive:me.alive, chores:me.chores, busy:!!me.busy, cd:Math.max(0,Math.ceil((me.cd-Date.now())/1000))||0},
    bodies: g.bodies?.filter(b => see(b.pos)) || [], prints: g.prints?.filter(f => see(f.pos)).map(f => f.pos) || [], ride: g.ride ? Math.ceil((g.ride-Date.now())/1000) : 0,
    players: g.players.map(p => { const d = play && p!==me && p.maskUntil > Date.now() && g.players.find(q => q.id===p.mask) || p; return {
      id:p.id, look:d.id, name:d.name, voted:!!p.vote,
      alive: play && me.alive ? !p.known : p.alive,
      snuffer: (g.phase==='over' || me.role==='snuffer') && p.role==='snuffer',
      pos: p===me || (see(p.pos) && (p.alive || !me.alive)) ? p.pos : null
    }; })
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
  if (m.type==='ride' || m.type==='mask') power(g,p,m.type);
  if (m.type==='done' && p.job!=null && Date.now()-p.jobAt > 1500 && dist(STATIONS[p.job],p.pos) < 80) { p.chores = p.chores.filter(r => r!==p.job); p.job = null; check(g); }
  if (m.type==='snuff') snuff(g,p);
  if (m.type==='report' && p.alive) { const b = g.bodies.find(b => dist(b.pos,p.pos) < 100); if (b) council(g,p,b); }
  if (p.role==='snuffer' && p.alive) {
    const r = roomAt(p.pos);
    if (m.type==='passage' && r in PASS && dist(p.pos,C[r]) < 150) p.pos = [...C[PASS[r]]];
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
}).listen(process.env.PORT || 3000, () => console.log('Midnight Midway running'));
