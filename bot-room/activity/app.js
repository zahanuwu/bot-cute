let fpPauseLockUntil = 0;
const socket = io();
let currentChannelId = null;
let currentUser = { id: 'guest', name: 'Thành viên', avatar: 'https://discordapp.com' };
let ytPlayer = null, lastVideoId = null, lastStateStr = '';

function proxImg(u) {
  if (!u || u.includes('discordapp.com')) return u || 'https://discordapp.com';
  return `/api/img?url=${encodeURIComponent(u)}`;
}
function switchTab(tab) {
  document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(el => el.classList.remove('active'));
  document.getElementById('tab-' + tab)?.classList.add('active');
  document.querySelector(`.nav-btn[data-tab="${tab}"]`)?.classList.add('active');
}
function openFullPlayer() { document.getElementById('fullPlayer')?.classList.add('open'); }
function closeFullPlayer() { document.getElementById('fullPlayer')?.classList.remove('open'); }
function renderTrackList(boxId, list, isSearch) {
  const box = document.getElementById(boxId);
  if (!box) return;
  if (!list || !list.length) { box.innerHTML = `<div class="empty-note">${isSearch ? 'Không tìm thấy bài phù hợp' : 'Danh sách trống'}</div>`; return; }
  box.innerHTML = list.map((t, i) => `
    <div class="track-item">
      <img src="${proxImg(t.artworkUrl || t.thumbnail)}" />
      <div class="track-meta"><div class="track-title">${t.title || 'Không rõ'}</div><div class="track-author">${t.author || 'YouTube'}</div></div>
      ${isSearch ? `<button class="btn-icon btn-accent" onclick='playTrack(${JSON.stringify(t.uri || t.title)})'>+</button>` : `<button class="btn-icon" onclick="sendControl('remove', { index: ${i} })">✕</button>`}
    </div>`).join('');
}
function updateUI(s) { window._roomState = s; window._roomStateAt = Date.now();
  if (!s) return;
  const st = JSON.stringify(s); if (st === lastStateStr) return; lastStateStr = st;
  const members = s.listeners || [];
  document.getElementById('roomCountText').textContent = `${members.length} thành viên`;
  document.getElementById('listenerBadge').textContent = `${members.length} listening`;
  document.getElementById('membersRow').innerHTML = members.map(m => `<div class="member-chip"><img src="${m.avatar || 'https://discordapp.com'}" /><span>${m.name || 'User'}</span></div>`).join('');
  const cur = s.current;
  const fallbackAv = s.guildIcon || `https://cdn.${"discordapp.com"}/embed/avatars/0.png`; const cover = cur ? proxImg(cur?.artworkUrl || cur?.thumbnail) : fallbackAv;
  ['heroCover', 'miniCover'].forEach(id => { const el = document.getElementById(id); if (el) el.src = cover; });
  document.getElementById('heroTitle').textContent = cur ? cur.title : 'Chưa có bài hát nào';
  document.getElementById('heroSub').textContent = cur ? (cur.author || 'Đang phát trong phòng') : 'Chọn tab Search để tìm nhạc hoặc dán link YouTube';
  document.getElementById('miniTitle').textContent = cur ? cur.title : 'Chưa phát nhạc';
  document.getElementById('miniAuthor').textContent = cur ? (cur.author || 'Đang phát') : 'Bấm Search để chọn bài';
  document.getElementById('fpTitle').textContent = cur ? cur.title : 'Chưa có bài hát';
  document.getElementById('fpAuthor').textContent = cur ? (cur.author || '—') : '—';
  const q = s.upNext || [];
  document.getElementById('queueCountText').textContent = `${q.length} bài`;
  renderTrackList('homeQueueList', q.slice(0, 5), false); renderTrackList('queueList', q, false);
  const likes = s.playlists?.likedSongs || [];
  document.getElementById('likedCount').textContent = `${likes.length} bài`;
  renderTrackList('likedList', likes, false);
  const ytBox = document.getElementById('ytPlayer');
  const wrap = document.querySelector('#fullPlayer .video-wrap') || (ytBox && ytBox.parentElement);
  let ttVid = document.getElementById('ttVideoPlayer');
  const rawStr = `${cur?.uri || ''} ${cur?.identifier || ''} ${cur?.pluginInfo?.videoUrl || ''}`;
  const mFile = rawStr.match(/(\/api\/tiktok-file\/tt_[a-zA-Z0-9_-]+\.mp4)/);
  const isTT = !!(cur && (cur.isTikTok || mFile || /tiktok|tikwm/i.test(rawStr)));

  if (isTT && cur) {
    if (wrap) {
      wrap.querySelectorAll('iframe, #ytPlayer').forEach(el => { el.style.display = 'none'; });
    }
    if (ytPlayer?.pauseVideo) try { ytPlayer.pauseVideo(); } catch (e) {}
    if (!ttVid && wrap) {
      ttVid = document.createElement('video');
      ttVid.id = 'ttVideoPlayer';
      ttVid.setAttribute('playsinline', '');
      ttVid.setAttribute('webkit-playsinline', '');
      ttVid.muted = true;
      ttVid.autoplay = true;
      ttVid.loop = false;
      ttVid.preload = 'auto';
      ttVid.style.cssText = 'position:relative;z-index:20;width:100%;height:100%;max-height:60vh;object-fit:contain;background:#000;border-radius:14px;display:block;';
      wrap.appendChild(ttVid);
    }
    if (ttVid) {
      ttVid.controls = false;
      ttVid.removeAttribute('controls');
      ttVid.style.display = 'block';
      const streamSrc = mFile ? mFile[1] : `/api/tiktok-stream?url=${encodeURIComponent(cur.uri || '')}`;
      if (lastVideoId !== streamSrc) {
        lastVideoId = streamSrc;
        ttVid.src = streamSrc;
        ttVid.load();
        ttVid.play().catch(() => {});
      }
    }
  } else {
    if (ttVid) { try { ttVid.pause(); } catch (e) {} ttVid.style.display = 'none'; }
    if (wrap) {
      wrap.querySelectorAll('iframe, #ytPlayer').forEach(el => { el.style.display = 'block'; });
    }
    const vAll=document.querySelectorAll("video");vAll.forEach(v=>{v.muted=true;v.volume=0;v.loop=false;if(s.paused)v.pause();else if(v.src&&!v.ended&&v.paused&&!window._manualPauseLock)v.play().catch(()=>{});});const ic=s.paused?"\u25b6":"\u23f8";["fpPauseBtn","miniPauseBtn"].forEach(id=>{const b=document.getElementById(id);if(b)b.textContent=ic;});
if (cur?.identifier && cur.identifier !== lastVideoId && ytPlayer?.loadVideoById) {
      lastVideoId = cur.identifier;
      ytPlayer.loadVideoById(cur.identifier);
      ytPlayer.mute();
    }
  }
}
async function syncRoom() {
  if (!currentChannelId) return;
  try { const r = await fetch(`/api/state/${encodeURIComponent(currentChannelId)}?userId=${encodeURIComponent(currentUser.id)}`); if (r.ok) updateUI(await r.json()); } catch (e) {}
}
async function doSearch() {
  const q = document.getElementById('searchInput')?.value.trim(); if (!q) return;
  document.getElementById('searchResults').innerHTML = '<div class="empty-note">Đang tìm kiếm...</div>';
  try { const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`); const d = await r.json(); renderTrackList('searchResults', d.tracks || [], true); } catch (e) {}
}
function quickPlay(q) { playTrack(q); } function playPreset(q) { playTrack(q); }
async function playTrack(uri) { await sendControl('playTrack', { uri }); switchTab('home'); }
async function sendControl(action, payload = {}) {
  await fetch('/api/control', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channelId: currentChannelId, userId: currentUser.id, action, payload }) });
  setTimeout(syncRoom, 400);
}
window.onYouTubeIframeAPIReady = () => { ytPlayer = new YT.Player('ytPlayer', { height: '100%', width: '100%', playerVars: { autoplay: 1, controls: 1, playsinline: 1, mute: 1 } }); };
socket.on('refreshState', syncRoom);
socket.on('syncPlayer', (t) => { lastStateStr = ''; updateUI(Object.assign({}, window._roomState || {}, { current: t })); });
(async () => {
  const p = new URLSearchParams(window.location.search);
  currentChannelId = p.get('channel_id') || p.get('channelId');
  try {
    const cfg = await (await fetch('/api/config')).json();
    const SDKClass = window.DiscordSDK?.DiscordSDK || window.DiscordSDK;
    if (cfg.clientId && SDKClass) {
      const sdk = new SDKClass(cfg.clientId);
      await sdk.ready();
      window._sdk = sdk; if (sdk.channelId) currentChannelId = sdk.channelId;
    }
  } catch (e) { console.error(e); }
  if (currentChannelId) { socket.emit('joinRoom', currentChannelId); await syncRoom(); }
  setInterval(syncRoom, 3000);
})();


document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('pointerup', () => switchTab(btn.dataset.tab));
});
document.addEventListener('pointerup', (e) => {
  const el = e.target.closest('[onclick]');
  if (el && el.getAttribute('onclick')) {
    try { new Function(el.getAttribute('onclick')).call(el); } catch (err) {}
  }
});










let cachedGuildIcon = null, iconFetched = false, authStarted = false;
const CDN_BASE = String.fromCharCode(104,116,116,112,115,58,47,47,99,100,110,46,100,105,115,99,111,114,100,97,112,112,46,99,111,109);

try {
  const saved = JSON.parse(localStorage.getItem('bot_room_me') || 'null');
  if (saved && saved.name && saved.name !== 'Thành viên') currentUser = saved;
} catch (e) {}

setInterval(async () => {
  try {
    if (!iconFetched && currentChannelId) {
      iconFetched = true;
      fetch(`/api/guild-icon?channelId=${encodeURIComponent(currentChannelId)}`)
        .then(r => r.json())
        .then(d => { if (d && d.url) cachedGuildIcon = proxImg(d.url); else iconFetched = false; })
        .catch(() => { iconFetched = false; });
    }

    if (!authStarted && window._sdk && window._sdk.commands) {
      authStarted = true;
      try {
        const cfg = await (await fetch('/api/config')).json();
        const { code } = await window._sdk.commands.authorize({
          client_id: cfg.clientId,
          response_type: 'code',
          state: '',
          prompt: 'none',
          scope: ['identify']
        });
        const tok = await (await fetch('/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code })
        })).json();
        if (tok && tok.access_token) {
          const auth = await window._sdk.commands.authenticate({ access_token: tok.access_token });
          const u = auth && auth.user;
          if (u && u.id) {
            const av = u.avatar ? `${CDN_BASE}/avatars/${u.id}/${u.avatar}.png?size=256` : `${CDN_BASE}/embed/avatars/0.png`;
            currentUser = { id: u.id, name: u.global_name || u.username || 'Thành viên', avatar: av };
            localStorage.setItem('bot_room_me', JSON.stringify(currentUser));
          }
        }
      } catch (e) {}
    }

    const members = [];
    document.querySelectorAll('#membersRow .member-chip').forEach(chip => {
      const im = chip.querySelector('img');
      const sp = chip.querySelector('span');
      const name = sp ? sp.textContent.trim() : '';
      const avatar = im ? im.src : '';
      if (name && avatar) members.push({ name, avatar });
    });

    if ((!currentUser || currentUser.name === 'Thành viên') && members.length === 1) {
      currentUser = { id: members[0].name, name: members[0].name, avatar: members[0].avatar };
      localStorage.setItem('bot_room_me', JSON.stringify(currentUser));
    }

    const pImg = document.getElementById('profileAvatar');
    const pName = document.getElementById('profileName');
    if (currentUser && currentUser.name && currentUser.name !== 'Thành viên') {
      if (currentUser.avatar && pImg && pImg.src !== currentUser.avatar) pImg.src = currentUser.avatar;
      if (pName && pName.textContent !== currentUser.name) pName.textContent = currentUser.name;
    }

    if (pName && members.length > 0) {
      let picker = document.getElementById('meQuickPicker');
      if (!picker) {
        picker = document.createElement('div');
        picker.id = 'meQuickPicker';
        picker.style.cssText = 'display:flex;gap:14px;justify-content:center;margin-top:16px;flex-wrap:wrap;';
        pName.parentElement.appendChild(picker);
      }
      const key = members.map(m => m.name + m.avatar).join('|');
      if (picker.dataset.key !== key) {
        picker.dataset.key = key;
        picker.innerHTML = '';
        members.forEach(m => {
          const btn = document.createElement('div');
          btn.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:6px;cursor:pointer;padding:8px 12px;border-radius:14px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);';
          btn.innerHTML = `<img src="${m.avatar}" style="width:44px;height:44px;border-radius:50%;object-fit:cover;border:2px solid #d4af37;"><span style="font-size:12px;color:#fff;font-weight:600;">${m.name}</span>`;
          btn.addEventListener('pointerup', () => {
            currentUser = { id: m.name, name: m.name, avatar: m.avatar };
            localStorage.setItem('bot_room_me', JSON.stringify(currentUser));
            if (pImg) pImg.src = m.avatar;
            if (pName) pName.textContent = m.name;
          });
          picker.appendChild(btn);
        });
      }
    }

    const curTitle = document.getElementById('miniTitle') ? document.getElementById('miniTitle').textContent : '';
    if (cachedGuildIcon && (!curTitle || curTitle === 'Chưa phát nhạc')) {
      ['heroCover', 'miniCover'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.src !== cachedGuildIcon) el.src = cachedGuildIcon;
      });
    }

    const btn = document.getElementById('miniPauseBtn');
    if (btn && btn.dataset.hooked !== '1') {
      btn.dataset.hooked = '1';
      btn.addEventListener('click', () => {
        btn.textContent = btn.textContent.includes('⏸') ? '▶️' : '⏸️';
      });
    }
  } catch (e) {}
}, 800);

(function initSingleClickFP() {
  const wireOnce = () => {
    const fp = document.getElementById('fullPlayer');
    if (!fp || fp.dataset.singleClickReady === '1') return;
    const btns = Array.from(fp.querySelectorAll('button'));
    if (btns.length < 6) return;
    fp.dataset.singleClickReady = '1';
    const vw = fp.querySelector('.video-wrap');
    if (vw) vw.style.pointerEvents = 'none';

    const acts = [
      () => { if (typeof closeFullPlayer === 'function') closeFullPlayer(); },
      () => { if (typeof sendControl === 'function') sendControl('toggleLike'); },
      () => { if (typeof sendControl === 'function') sendControl('prev'); },
      () => {
        const v = document.getElementById('ttVideoPlayer');
        const nextPaused = v ? !v.paused : !(window._roomState && window._roomState.paused);
        if (window._roomState) window._roomState.paused = nextPaused;
        if (v) { if (nextPaused) v.pause(); else v.play().catch(() => {}); }
        if (typeof sendControl === 'function') sendControl('togglePause');
      },
      () => { if (typeof sendControl === 'function') sendControl('skip'); },
      () => { if (typeof sendControl === 'function') sendControl('stop'); if (typeof closeFullPlayer === 'function') closeFullPlayer(); }
    ];

    btns.slice(0, 6).forEach((oldB, i) => {
      const nb = oldB.cloneNode(true);
      nb.removeAttribute('onclick');
      nb.style.pointerEvents = 'auto';
      nb.style.zIndex = '9999';
      let last = 0;
      nb.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - last < 800) return;
        last = Date.now();
        acts[i]();
      });
      oldB.parentNode.replaceChild(nb, oldB);
    });
  };
  document.addEventListener('click', wireOnce, true);
  setTimeout(wireOnce, 800);
})();

(function initExactMsSync() {
  let offsetMs = Number(localStorage.getItem('ttLipSyncOffset') || -500);
  const syncNow = (force) => {
    const v = document.getElementById('ttVideoPlayer');
    const st = window._roomState;
    if (!v || !st) return;
    if (st.paused === true || window._manualPauseLock) { if (!v.paused) v.pause(); return; }
    if (v.paused && v.src && v.readyState >= 2) v.play().catch(() => {});
    if (!v.duration || !isFinite(v.duration) || typeof st.position !== 'number') return;
    const elapsed = st.paused ? 0 : (Date.now() - (window._roomStateAt || Date.now()));
    const target = Math.max(0, ((st.position + elapsed + offsetMs) / 1000) % v.duration);
    v.playbackRate = 1.0;
    if (force || Math.abs(target - v.currentTime) > 2.5) {
      try { v.currentTime = target; } catch (e) {}
    }
  };
  setInterval(() => syncNow(false), 1500);

  setTimeout(() => {
    const authorEl = document.getElementById('fpAuthor');
    if (!authorEl || document.getElementById('syncTunerBar')) return;
    const bar = document.createElement('div');
    bar.id = 'syncTunerBar';
    bar.style.cssText = 'margin-top:10px;display:flex;justify-content:center;align-items:center;gap:12px;font-size:12px;color:#ccc;position:relative;z-index:9999;';
    const render = () => {
      bar.innerHTML = `<button id="syncMinus" style="background:rgba(255,255,255,0.15);border:none;color:#fff;padding:6px 12px;border-radius:8px;cursor:pointer;">-0.2s</button><span>Khớp nhịp: <b>${(offsetMs/1000).toFixed(1)}s</b></span><button id="syncPlus" style="background:rgba(255,255,255,0.15);border:none;color:#fff;padding:6px 12px;border-radius:8px;cursor:pointer;">+0.2s</button>`;
      bar.querySelector('#syncMinus').onclick = (e) => { e.stopPropagation(); offsetMs -= 200; localStorage.setItem('ttLipSyncOffset', offsetMs); render(); syncNow(true); };
      bar.querySelector('#syncPlus').onclick = (e) => { e.stopPropagation(); offsetMs += 200; localStorage.setItem('ttLipSyncOffset', offsetMs); render(); syncNow(true); };
    };
    render();
    authorEl.parentNode.appendChild(bar);
  }, 800);
})();

// Mở khóa phát video tự động trên iOS WebKit khi mở #fullPlayer hoặc chạm vào khung video
(function unlockIosVideo() {
  const kick = () => {
    const v = document.getElementById('ttVideoPlayer');
    if (!v || !v.src) return;
    if (window._roomState && window._roomState.paused) return;
    v.muted = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    if (v.paused) {
      if (v.readyState === 0) v.load();
      v.play().catch(() => {});
    }
  };
  document.addEventListener('pointerdown', kick, true);
  document.addEventListener('touchend', kick, true);
  setInterval(() => {
    const fp = document.getElementById('fullPlayer');
    if (fp && (fp.classList.contains('open') || fp.classList.contains('active') || getComputedStyle(fp).display !== 'none')) {
      kick();
    }
  }, 800);
})();


// === FIX DONG BO NUT NGOAI & YEUTUBE/SPOTIFY DISPLAY ===
(function() {
  var lastVidKey = "";
  function applyState() {
    var s = window._roomState;
    if (!s) return;
    var isPaused = !!s.paused;
    var ic = isPaused ? "▶" : "⏸";
    ["fpPauseBtn", "miniPauseBtn"].forEach(function(id) {
      var b = document.getElementById(id);
      if (b && b.dataset.syncIc !== ic) { b.dataset.syncIc = ic; b.textContent = ic; }
    });
    var vids = document.querySelectorAll("video");
    for (var i = 0; i < vids.length; i++) {
      var v = vids[i];
      v.muted = true; v.volume = 0; v.loop = false;
      if (isPaused || !s.current) { if (!v.paused) v.pause(); }
      else if (v.src && !v.ended && v.paused && v.readyState >= 2) { v.play().catch(function(){}); }
    }
    var cur = s.current;
    var ytBox = document.getElementById("ytPlayer");
    if (!ytBox) return;
    var rawStr = ((cur && cur.uri) || "") + " " + ((cur && cur.identifier) || "");
    var isTT = !!(cur && (cur.isTikTok || /tiktok|tikwm|tt_/i.test(rawStr)));
    if (isTT) { return; }
    var ytMatch = rawStr.match(/(?:youtube\.com\/watch\?v=|youtu\.he\/)[a-zA-Z0-9_-]{11}/);
    var ytId = ytMatch ? ytMatch[0].slice(-11) : (cur && cur.identifier && /^[a-zA-Z0-9_-]{11}$/.test(cur.identifier) && !/spotify/i.test(cur.uri || "") ? cur.identifier : "");
    var key = cur ? (ytId || (co + "cover:" + (cur.artworkUrl || ""))) : "empty";
    if (key === lastVidKey) return;
    lastVidKey = key;
    ytBox.style.display = "block";
    if (ytId) {
      ytBox.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + ytId + '?autoplay=1&mute=1&playsinline=1&rel=0" style="width:100%;height:260px;border:0;border-radius:14px;" allow="autoplay; encrypted-media" allowfullscreen></iframe>';
    } else if (cur && cur.artworkUrl) {
      var imgSrc = "/api/img?url=" + encodeURIComponent(cur.artworkUrl);
      ytBox.innerHTML = '<div style="width:100%;height:260px;display:flex;justify-content:center;align-items:center;background:#181a24;border-radius:14px;overflow:hidden;"><img src="' + imgSrc + '" style="width:190px;height:190px;object-fit:cover;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,0.6);" /></div>';
    } else {
      ytBox.innerHTML = "";
    }
  }
  setInterval(applyState, 400);
})();

setInterval(() => {
  const s = window._roomState, c = s && s.current, w = document.querySelector('#fullPlayer .video-wrap') || document.getElementById('ytPlayer')?.parentElement;
  if (!w || !c) return;
  const u = `${c.uri || ''} ${c.identifier || ''}`, isTT = !!(c.isTikTok || /tiktok|tikwm|tt_/i.test(u));
  if (isTT) return;
  const m = u.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/), ytId = m ? m[1] : (/^[a-zA-Z0-9_-]{11}$/.test(c.identifier || '') && !/spotify/i.test(u) ? c.identifier : '');
  let v = document.getElementById('ttVideoPlayer'), b = document.getElementById('mediaCoverBox');
  if (ytId) {
    if (b) b.style.display = 'none';
    if (!v) { v = document.createElement('video'); v.id = 'ttVideoPlayer'; v.muted = true; v.playsInline = true; v.style.cssText = 'width:100%;max-height:60vh;background:#000;border-radius:14px;'; w.appendChild(v); }
    const src = `/api/yt-stream?id=${ytId}`; v.style.display = 'block';
    if (v.dataset.k !== src) { v.dataset.k = src; v.src = src; v.play().catch(() => {}); }
    if (s.paused) v.pause(); else if (v.paused && v.readyState >= 2) v.play().catch(() => {});
  } else {
    if (v) { v.pause(); v.style.display = 'none'; }
    if (!b) { b = document.createElement('div'); b.id = 'mediaCoverBox'; b.style.cssText = 'width:100%;height:250px;display:flex;align-items:center;justify-content:center;background:#181a24;border-radius:14px;'; w.appendChild(b); }
    const img = c.artworkUrl ? `/api/img?url=${encodeURIComponent(c.artworkUrl)}` : ''; b.style.display = 'flex';
    if (b.dataset.k !== img) { b.dataset.k = img; b.innerHTML = img ? `<img src="${img}" style="width:185px;height:185px;object-fit:cover;border-radius:14px;">` : '<span style="color:#888">Audio Room</span>'; }
  }
}, 500);
