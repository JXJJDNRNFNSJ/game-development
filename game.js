// 简易游戏逻辑：囚笼火柴人（演示）
(() => {
  // Utilities
  const $ = id => document.getElementById(id);

  // Persistent storage keys
  const STORAGE = {
    coins: 'gd_coins',
    settings: 'gd_settings',
    shop: 'gd_shop',
    history: 'gd_history'
  };

  // Default state
  const state = {
    coins: parseInt(localStorage.getItem(STORAGE.coins) || '0', 10),
    settings: JSON.parse(localStorage.getItem(STORAGE.settings) || JSON.stringify({lang: 'zh', sound: true})),
    shop: JSON.parse(localStorage.getItem(STORAGE.shop) || JSON.stringify({skin: 'default', speedBoost:0, extraHealth:0})),
    history: JSON.parse(localStorage.getItem(STORAGE.history) || '[]'),
  };

  // Game constants
  const BASE_TRAP_INTERVAL = 2000; // ms (easy)
  const TRAP_DAMAGE = 5;
  const PLAYER_INIT_HEALTH = 10;

  // DOM refs
  const screens = {
    start: $('start-screen'),
    prepare: $('prepare-screen'),
    settings: $('settings-screen'),
    shop: $('shop-screen'),
    history: $('history-screen'),
    game: $('game-screen')
  };

  // HUD
  const hud = {
    coins: $('hud-coins'),
    health: $('hud-health'),
    difficulty: $('hud-difficulty'),
    time: $('hud-time')
  };

  // Buttons
  $('btn-start').addEventListener('click', () => showScreen('prepare'));
  $('btn-settings').addEventListener('click', () => showScreen('settings'));
  $('btn-back-from-prepare').addEventListener('click', () => showScreen('start'));
  $('btn-back-from-settings').addEventListener('click', () => showScreen('start'));

  $('btn-shop').addEventListener('click', () => { renderShop(); showScreen('shop'); });
  $('btn-back-from-shop').addEventListener('click', () => showScreen('prepare'));

  $('btn-history').addEventListener('click', () => { renderHistory(); showScreen('history'); });
  $('btn-back-from-history').addEventListener('click', () => showScreen('prepare'));

  $('btn-enter').addEventListener('click', () => startGame());

  $('btn-exit-to-prepare').addEventListener('click', () => stopGameAndReturn());
  $('btn-save-and-back').addEventListener('click', () => { $('game-over').classList.add('hidden'); showScreen('prepare'); });

  $('lang-select').value = state.settings.lang;
  $('lang-select').addEventListener('change', (e) => { state.settings.lang = e.target.value; saveSettings(); applyLanguage(); });
  $('toggle-sound').addEventListener('click', () => { state.settings.sound = !state.settings.sound; saveSettings(); updateSoundButton(); });

  // Shop logic
  const SHOP_ITEMS = [
    { id: 'skin_red', name: '皮肤：红色', price: 5, apply: (s)=>{ s.shop.skin='red'; } },
    { id: 'speed_boost', name: '速度提升（永久 +0.5）', price: 10, apply: (s)=>{ s.shop.speedBoost = (s.shop.speedBoost||0)+0.5; } },
    { id: 'extra_health', name: '额外生命 +5', price: 15, apply: (s)=>{ s.shop.extraHealth = (s.shop.extraHealth||0)+5; } }
  ];

  function renderShop(){
    const container = $('shop-items');
    container.innerHTML = '';
    SHOP_ITEMS.forEach(it => {
      const el = document.createElement('div'); el.className='item';
      el.innerHTML = `<div>${it.name}</div><div><span>${it.price} 金币</span> <button data-id="${it.id}">购买</button></div>`;
      el.querySelector('button').addEventListener('click', () => buyItem(it));
      container.appendChild(el);
    });
  }

  function buyItem(item){
    if(state.coins >= item.price){
      state.coins -= item.price;
      item.apply(state);
      saveAll();
      updateCoinDisplays();
      alert('购买成功：' + item.name);
    } else {
      alert('金币不足');
    }
  }

  // History
  function pushHistory(record){
    state.history.unshift(record);
    if(state.history.length>10) state.history.length=10;
    localStorage.setItem(STORAGE.history, JSON.stringify(state.history));
  }

  function renderHistory(){
    const c = $('history-list');
    c.innerHTML = '';
    if(state.history.length===0){ c.textContent = '没有记录'; return; }
    state.history.forEach(r=>{
      const el = document.createElement('div'); el.className='record';
      el.textContent = `${r.time} - 难度 ${r.difficulty} - 时长 ${r.duration}s - 获得金币 ${r.coins}`;
      c.appendChild(el);
    });
  }

  // Screens
  function showScreen(name){
    Object.keys(screens).forEach(k => screens[k].classList.add('hidden'));
    if(screens[name]) screens[name].classList.remove('hidden');
    if(name==='prepare'){
      updateCoinDisplays();
      $('difficulty-select').value = currentDifficultyMultiplier || '1.0';
    }
  }

  function saveSettings(){ localStorage.setItem(STORAGE.settings, JSON.stringify(state.settings)); }
  function saveAll(){ localStorage.setItem(STORAGE.coins, String(state.coins)); localStorage.setItem(STORAGE.shop, JSON.stringify(state.shop)); }

  function updateCoinDisplays(){ $('coin-count').textContent = state.coins; hud.coins.textContent = state.coins; }
  function updateSoundButton(){ $('toggle-sound').textContent = state.settings.sound ? '开' : '关'; }
  function applyLanguage(){ /* Minimal: just toggles title/text */ const lang = state.settings.lang; if(lang==='en'){ $('title').textContent='Matchstick Prisoner'; $('btn-start').textContent='Start Game'; $('btn-settings').textContent='Settings'; } else { $('title').textContent='囚笼火柴人'; $('btn-start').textContent='开始游戏'; $('btn-settings').textContent='游戏设置'; } }

  updateSoundButton(); applyLanguage(); updateCoinDisplays();

  // Game core
  const canvas = $('game-canvas');
  const ctx = canvas.getContext('2d');
  let gameLoopId = null;
  let spawnTrapTimer = null;
  let startTime = 0;
  let elapsedSec = 0;
  let currentDifficultyMultiplier = 1.0;

  class Player {
    constructor(){
      this.w = 14; this.h = 36; // rectangle representing stickman body
      this.x = canvas.width/2; this.y = canvas.height - 80;
      this.vx = 0; this.vy = 0;
      this.speed = 3 + (state.shop.speedBoost||0);
      this.health = PLAYER_INIT_HEALTH + (state.shop.extraHealth||0);
      this.maxHealth = this.health;
      this.coins = 0;
      this.skin = state.shop.skin || 'default';
      this.onGround = false;
    }
    rect(){ return {x:this.x-this.w/2,y:this.y-this.h, w:this.w, h:this.h}; }
  }

  class Trap{ constructor(){ this.size=20; this.x = rand(20, canvas.width-20); this.y = rand(50, canvas.height-50); } rect(){ return {x:this.x-this.size/2,y:this.y-this.size/2,w:this.size,h:this.size}; } }
  class Fruit{ constructor(){ this.r=10; this.x = rand(30, canvas.width-30); this.y = rand(60, canvas.height-60); } }

  function rand(min,max){ return Math.floor(Math.random()*(max-min+1))+min; }

  let player = null; let traps = []; let fruit = null; let keys = {};

  window.addEventListener('keydown', (e)=>{ keys[e.key.toLowerCase()]=true; if(e.code==='Space') e.preventDefault(); });
  window.addEventListener('keyup', (e)=>{ keys[e.key.toLowerCase()]=false; });

  function startGame(){
    // prepare variables
    currentDifficultyMultiplier = parseFloat($('difficulty-select').value || '1.0');
    hud.difficulty.textContent = currentDifficultyMultiplier + 'x';
    player = new Player();
    traps = [];
    fruit = new Fruit();
    startTime = performance.now();
    elapsedSec = 0;
    hud.health.textContent = player.health;
    hud.coins.textContent = state.coins;
    showScreen('game');

    // spawn traps according to difficulty
    scheduleTrapSpawn();

    // start loop
    if(gameLoopId) cancelAnimationFrame(gameLoopId);
    gameLoopId = requestAnimationFrame(loop);
  }

  function stopGameAndReturn(){
    if(gameLoopId) cancelAnimationFrame(gameLoopId);
    if(spawnTrapTimer) clearInterval(spawnTrapTimer);
    showScreen('prepare');
  }

  function scheduleTrapSpawn(){
    if(spawnTrapTimer) clearInterval(spawnTrapTimer);
    const interval = Math.max(200, Math.round(BASE_TRAP_INTERVAL / currentDifficultyMultiplier));
    spawnTrapTimer = setInterval(()=>{
      traps.push(new Trap());
    }, interval);
  }

  function loop(ts){
    const now = performance.now();
    update((now - startTime)/1000);
    render();
    gameLoopId = requestAnimationFrame(loop);
  }

  function update(timeSeconds){
    // update elapsed
    elapsedSec = Math.floor((performance.now()-startTime)/1000);
    hud.time.textContent = elapsedSec + 's';

    // controls
    if(keys['a']) player.vx = -player.speed;
    else if(keys['d']) player.vx = player.speed;
    else player.vx = 0;

    if(keys[' '] && player.onGround){ player.vy = -9; player.onGround = false; }

    // physics
    player.vy += 0.5; // gravity
    player.x += player.vx;
    player.y += player.vy;

    // boundaries
    if(player.x < 10) player.x = 10;
    if(player.x > canvas.width-10) player.x = canvas.width-10;
    if(player.y > canvas.height-20){ player.y = canvas.height-20; player.vy=0; player.onGround=true; }

    // traps collisions
    for(let i=traps.length-1;i>=0;i--){
      const t = traps[i];
      if(rectIntersect(player.rect(), t.rect())){
        // hit
        player.health -= TRAP_DAMAGE;
        traps.splice(i,1);
        hud.health.textContent = player.health;
        if(player.health<=0){
          endGame();
          return;
        }
      }
    }

    // fruit pickup
    if(fruit){
      const dx = player.x - fruit.x; const dy = (player.y - player.h/2) - fruit.y; const dist = Math.hypot(dx,dy);
      if(dist < fruit.r + player.w/2){
        // pickup: 增加金币、提升速度一点
        state.coins += 1;
        player.speed = Math.min(8, player.speed + 0.1);
        updateCoinDisplays();
        // respawn fruit immediately
        fruit = new Fruit();
      }
    }
  }

  function endGame(){
    if(gameLoopId) cancelAnimationFrame(gameLoopId);
    if(spawnTrapTimer) clearInterval(spawnTrapTimer);
    // push record
    const rec = { time: new Date().toLocaleString(), difficulty: currentDifficultyMultiplier, duration: elapsedSec, coins: state.coins };
    pushHistory(rec);
    // show modal
    $('game-over-stats').textContent = `难度 ${rec.difficulty} - 时长 ${rec.duration}s - 当前金币 ${rec.coins}`;
    $('game-over').classList.remove('hidden');
    saveAll();
  }

  function rectIntersect(a,b){ return !(a.x+a.w < b.x || a.x > b.x+b.w || a.y+a.h < b.y || a.y > b.y+b.h); }

  function render(){
    ctx.clearRect(0,0,canvas.width,canvas.height);
    // background grid
    ctx.fillStyle = '#08131d'; ctx.fillRect(0,0,canvas.width,canvas.height);

    // fruit
    if(fruit){ ctx.fillStyle = '#37b24d'; ctx.beginPath(); ctx.arc(fruit.x, fruit.y, fruit.r, 0, Math.PI*2); ctx.fill(); }

    // traps
    traps.forEach(t => { ctx.fillStyle = '#e03131'; ctx.fillRect(t.x-t.size/2, t.y-t.size/2, t.size, t.size); });

    // player (matchstick-ish)
    // body
    ctx.strokeStyle = player.skin==='red' ? '#ff6b6b' : '#ffffff'; ctx.lineWidth=3;
    // head
    ctx.beginPath(); ctx.arc(player.x, player.y-player.h+8, 6, 0, Math.PI*2); ctx.stroke();
    // body line
    ctx.beginPath(); ctx.moveTo(player.x, player.y-player.h+14); ctx.lineTo(player.x, player.y-12); ctx.stroke();
    // arms
    ctx.beginPath(); ctx.moveTo(player.x-10, player.y-28); ctx.lineTo(player.x+10, player.y-28); ctx.stroke();
    // legs
    ctx.beginPath(); ctx.moveTo(player.x, player.y-12); ctx.lineTo(player.x-8, player.y); ctx.moveTo(player.x, player.y-12); ctx.lineTo(player.x+8, player.y); ctx.stroke();

    // small HUD overlay on canvas
    ctx.fillStyle = 'rgba(255,255,255,0.02)'; ctx.fillRect(6,6,220,36);
    ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'; ctx.fillText(`金币: ${state.coins}`, 12, 26);
  }

  // helpers
  function stopAllIntervals(){ if(spawnTrapTimer) clearInterval(spawnTrapTimer); }

  // init
  showScreen('start');

})();
