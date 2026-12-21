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
function updateUI(s) {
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
      ttVid.loop = true;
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
socket.on('syncPlayer', (t) => { lastStateStr = ''; updateUI({ current: t }); });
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



// Kích hoạt chuẩn 6 nút điều khiển trong #fullPlayer (tránh đụng sự kiện pointerup toàn cục)
(function initFullPlayerControls() {
  const map = [
    { sel: '#fullPlayer button:nth-of-type(1)', act: () => closeFullPlayer() },
    { sel: '#fullPlayer > div:first-child button:last-child', act: (b) => { b.textContent = b.textContent === '🤍' ? '❤️' : '🤍'; sendControl('toggleLike'); } },
    { sel: '#fullPlayer .controls-row button:nth-child(1)', act: () => sendControl('prev') },
    { sel: '#fullPlayer .controls-row button:nth-child(2)', act: (b) => {
        sendControl('togglePause');
        const tt = document.getElementById('ttVideoPlayer');
        if (tt) { if (tt.paused) tt.play().catch(() => {}); else tt.pause(); }
        b.textContent = b.textContent.includes('⏸') ? '▶️' : '⏸️';
      }
    },
    { sel: '#fullPlayer .controls-row button:nth-child(3)', act: () => sendControl('skip') },
    { sel: '#fullPlayer .controls-row button:nth-child(4)', act: () => { sendControl('stop'); closeFullPlayer(); } }
  ];

  setInterval(() => {
    const fp = document.getElementById('fullPlayer');
    if (!fp) return;
    fp.style.zIndex = '9999';
    const vw = fp.querySelector('.video-wrap');
    if (vw) { vw.style.position = 'relative'; vw.style.zIndex = '1'; }
    const cr = fp.querySelector('.controls-row');
    if (cr) { cr.style.position = 'relative'; cr.style.zIndex = '100'; }

    map.forEach(({ sel, act }) => {
      const btn = document.querySelector(sel);
      if (!btn || btn.dataset.wired === '1') return;
      btn.dataset.wired = '1';
      btn.removeAttribute('onclick');
      btn.style.pointerEvents = 'auto';
      btn.style.cursor = 'pointer';
      let lock = 0;
      const fire = (e) => {
        const t = Date.now();
        if (t - lock < 300) return;
        lock = t;
        e.stopPropagation();
        act(btn);
      };
      btn.addEventListener('pointerup', fire);
      btn.addEventListener('click', fire);
    });
  }, 500);
})();

// Gắn sự kiện trực tiếp và dứt điểm cho 6 nút trong #fullPlayer
(function wireFullPlayerButtonsOnce() {
  const bindBtn = (btn, fn) => {
    if (!btn || btn.dataset.fpOk === '1') return;
    btn.dataset.fpOk = '1';
    btn.removeAttribute('onclick');
    btn.style.pointerEvents = 'auto';
    btn.style.cursor = 'pointer';
    btn.style.position = 'relative';
    btn.style.zIndex = '9999';
    let last = 0;
    const go = (e) => {
      const now = Date.now();
      if (now - last < 300) return;
      last = now;
      if (e && e.cancelable) e.preventDefault();
      e.stopPropagation();
      fn(btn);
    };
    btn.addEventListener('touchend', go, { passive: false });
    btn.addEventListener('click', go);
  };

  setInterval(() => {
    const fp = document.getElementById('fullPlayer');
    if (!fp) return;
    fp.style.zIndex = '9999';
    const vw = fp.querySelector('.video-wrap');
    if (vw) vw.style.pointerEvents = 'none';

    const btns = Array.from(fp.querySelectorAll('button'));
    if (btns.length >= 6) {
      bindBtn(btns[0], () => closeFullPlayer());
      bindBtn(btns[1], (b) => { b.textContent = b.textContent === '🤍' ? '❤️' : '🤍'; sendControl('toggleLike'); });
      bindBtn(btns[2], () => sendControl('prev'));
      bindBtn(btns[3], (b) => {
        sendControl('togglePause');
        const tt = document.getElementById('ttVideoPlayer');
        if (tt) { if (tt.paused) tt.play().catch(() => {}); else tt.pause(); }
        b.textContent = b.textContent.includes('⏸') ? '▶️' : '⏸️';
      });
      bindBtn(btns[4], () => sendControl('skip'));
      bindBtn(btns[5], () => { sendControl('stop'); closeFullPlayer(); });
    }
  }, 400);
})();
