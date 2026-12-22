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
function openFullPlayer() { document.getElementById('fullPlayer')?.classList.add('open'); lastStateStr=''; if(window._roomState) updateUI(window._roomState); }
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
  ['heroCover', 'miniCover', 'fpCoverImg'].forEach(id => { const el = document.getElementById(id); if (el) el.src = cover; });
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
  const fpImg = document.getElementById('fpCoverImg');
  if (ytBox) { ytBox.innerHTML = ''; ytBox.style.display = 'none'; }

  const rawCheck = `${cur?.uri || ''} ${cur?.identifier || ''} ${cur?.pluginInfo?.videoUrl || ''}`;
  let yid = '';
    const isTTCheck = !!(cur && (cur.isTikTok || /tiktok|tikwm|tt_/i.test(rawCheck)));

  if (wrap && cur && !isTTCheck) {
    const mYt = rawCheck.match(/(?:v=|be\/|embed\/)([a-zA-Z0-9_-]{11})/);
    yid = mYt ? mYt[1] : (/^[a-zA-Z0-9_-]{11}$/.test(cur.identifier || '') && !/spotify/i.test(rawCheck) ? cur.identifier : '');
    if (yid) {
      if (!ttVid) {
        ttVid = document.createElement('video');
        ttVid.id = 'ttVideoPlayer';
        ttVid.setAttribute('playsinline', '');
        ttVid.muted = true;
        ttVid.loop = true;
        wrap.appendChild(ttVid);
          if (!document.getElementById('vidFsBtn')) {
            const fsBtn = document.createElement('button');
            fsBtn.id = 'vidFsBtn';
            fsBtn.type = 'button';
            fsBtn.innerHTML = '&#x26F6;';
            fsBtn.title = 'Toàn màn hình';
            fsBtn.style.cssText = 'position:absolute;right:10px;bottom:10px;z-index:30;width:38px;height:38px;border-radius:10px;border:1px solid rgba(255,255,255,0.28);background:rgba(0,0,0,0.68);color:#fff;font-size:19px;display:flex;align-items:center;justify-content:center;cursor:pointer;backdrop-filter:blur(6px)';
            fsBtn.onclick = (e) => {
              e.stopPropagation();
              if (!ttVid) return;
              if (ttVid.webkitEnterFullscreen) { try { ttVid.webkitEnterFullscreen(); return; } catch (_) {} }
              if (ttVid.requestFullscreen) { ttVid.requestFullscreen().catch(() => {}); }
            };
            wrap.style.position = 'relative';
            wrap.appendChild(fsBtn);
          }
      }
      if (fpImg) fpImg.style.display = 'none';
        ttVid.setAttribute('webkit-playsinline', '');
        ttVid.playsInline = true;
        ttVid.autoplay = true;
        ttVid.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;border-radius:14px;display:block;z-index:20';
      const streamUrl = `/api/yt-stream?id=${yid}`;
      ttVid.onerror = () => {
        ttVid.style.display = 'none'; const _fsb = document.getElementById('vidFsBtn'); if (_fsb) _fsb.style.display = 'none';
        if (fpImg) { fpImg.src = cover; fpImg.style.display = 'block'; }
      };
      ttVid.onloadeddata = () => {
        if (fpImg) fpImg.style.display = 'none';
        ttVid.style.display = 'block'; const _fsb = document.getElementById('vidFsBtn'); if (_fsb) _fsb.style.display = 'flex';
      };
      if (lastVideoId !== streamUrl) {
        lastVideoId = streamUrl;
        if (fpImg) { fpImg.src = cover; fpImg.style.display = 'block'; }
        ttVid.src = streamUrl;
        ttVid.load();
        ttVid.play().catch(() => {});
      }
    } else {
      lastVideoId = '';
      if (ttVid) { try { ttVid.pause(); } catch(e){} ttVid.style.display = 'none'; const _fsb = document.getElementById('vidFsBtn'); if (_fsb) _fsb.style.display = 'none'; }
      if (fpImg) { fpImg.src = cover; fpImg.style.display = 'block'; }
    }
  } else if (!cur) {
    lastVideoId = '';
    if (ttVid) { try { ttVid.pause(); } catch(e){} ttVid.style.display = 'none'; const _fsb = document.getElementById('vidFsBtn'); if (_fsb) _fsb.style.display = 'none'; }
    if (fpImg) { fpImg.src = cover; fpImg.style.display = 'block'; }
  }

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
      ttVid.style.display = 'block'; const _fsb = document.getElementById('vidFsBtn'); if (_fsb) _fsb.style.display = 'flex'; const _fc = document.getElementById('fpCoverImg'); if (_fc) _fc.style.display = 'none';
      const streamSrc = mFile ? mFile[1] : `/api/tiktok-stream?url=${encodeURIComponent(cur.uri || '')}`;
      if (lastVideoId !== streamSrc) {
        lastVideoId = streamSrc;
        ttVid.src = streamSrc;
        ttVid.load();
        ttVid.play().catch(() => {});
      }
    }
  } else if (!yid) {
    if (ttVid) { try { ttVid.pause(); } catch (e) {} ttVid.style.display = 'none'; const _fsb = document.getElementById('vidFsBtn'); if (_fsb) _fsb.style.display = 'none'; }
    if (wrap) {
      wrap.querySelectorAll('iframe, #ytPlayer').forEach(el => { el.style.display = 'none'; });
    }
    
if (cur?.identifier && cur.identifier !== lastVideoId && ytPlayer?.loadVideoById) {
      lastVideoId = cur.identifier;
      void(cur.identifier);
      ytPlayer.mute();

    }
if (false) {
    var _u = (cur.uri || '') + ' ' + (cur.identifier || '');
    var _m = _u.match(/(?:v=|be\/)([a-zA-Z0-9_-]{11})/);
    var _yid = _m ? _m[1] : (/^[a-zA-Z0-9_-]{11}$/.test(cur.identifier || '') && !/spotify/i.test(_u) ? cur.identifier : '');
    var _b = document.getElementById('mediaCoverBox');
    var _fc = document.getElementById('fpCoverImg');
    if (_yid) {
      if (_b) _b.style.display = 'none';
      if (_fc) _fc.style.display = 'none';
      if (!ttVid) {
        ttVid = document.createElement('video');
        ttVid.id = 'ttVideoPlayer';
        ttVid.setAttribute('playsinline', '');
        ttVid.setAttribute('webkit-playsinline', '');
        ttVid.playsInline = true;
        ttVid.muted = true;
        ttVid.autoplay = true;
        ttVid.loop = true;
        wrap.appendChild(ttVid);
      }
      ttVid.style.cssText = 'position:relative;z-index:99;width:100%;height:260px;object-fit:cover;background:#000;border-radius:14px;display:block';
      var _r = '/api/yt-stream?id=' + _yid;
      if (lastVideoId !== _r) {
        lastVideoId = _r;
        ttVid.onerror = function() {
          if (!ttVid.dataset.retried) {
            ttVid.dataset.retried = '1';
            setTimeout(function() { ttVid.src = _r + '&t=' + Date.now(); ttVid.load(); ttVid.play().catch(function(){}); }, 2500);
          } else {
            ttVid.style.display = 'none'; const _fsb = document.getElementById('vidFsBtn'); if (_fsb) _fsb.style.display = 'none';
            if (_fc) { _fc.style.display = 'block'; }
          }
        };
        delete ttVid.dataset.retried;
        ttVid.src = _r;
        ttVid.load();
        ttVid.play().catch(function(){});
      }
    }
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


// ===== BỘ ĐIỀU KHIỂN VIDEO CHUẨN YOUTUBE (AN TOÀN TUYỆT ĐỐI) =====


(function setupYouTubeStyleControls() {
  const callCtrl = (action, payload) => {
    if (typeof sendControl === 'function') sendControl(action, payload);
  };
  let hideTimer = null, lastTapTime = 0, lastTapSide = '', isPseudoFs = false;

  const showOverlay = (overlay) => {
    if (!overlay) return;
    overlay.style.opacity = '1';
    overlay.style.pointerEvents = 'auto';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      overlay.style.opacity = '0';
      overlay.style.pointerEvents = 'none';
    }, 3000);
  };

  const hideOverlay = (overlay) => {
    if (!overlay) return;
    overlay.style.opacity = '0';
    overlay.style.pointerEvents = 'none';
    clearTimeout(hideTimer);
  };

  const showSeekBadge = (wrap, text, side) => {
    let badge = document.getElementById('ytSeekBadge');
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'ytSeekBadge';
      badge.style.cssText = 'position:absolute;top:50%;transform:translateY(-50%);z-index:99999;padding:10px 16px;border-radius:999px;background:rgba(0,0,0,0.85);color:#fff;font-weight:700;font-size:15px;pointer-events:none;transition:opacity 0.25s;';
      wrap.appendChild(badge);
    }
    badge.style.left = side === 'left' ? '12%' : 'auto';
    badge.style.right = side === 'right' ? '12%' : 'auto';
    badge.textContent = text;
    badge.style.opacity = '1';
    clearTimeout(badge._t);
    badge._t = setTimeout(() => { badge.style.opacity = '0'; }, 750);
  };

  const doSeekDelta = (wrap, deltaSec) => {
    const v = document.getElementById('ttVideoPlayer');
    const st = window._roomState || {};
    const curPos = typeof st.position === 'number' ? st.position : (v ? v.currentTime * 1000 : 0);
    const dur = typeof st.duration === 'number' && st.duration > 0 ? st.duration : (v && isFinite(v.duration) ? v.duration * 1000 : 999999999);
    const nextPos = Math.max(0, Math.min(dur - 1000, curPos + deltaSec * 1000));
    if (v && isFinite(v.duration)) {
      try { v.currentTime = Math.max(0, Math.min(v.duration - 0.5, nextPos / 1000)); } catch (e) {}
    }
    callCtrl('seek', { position: Math.round(nextPos) });
    showSeekBadge(wrap, deltaSec < 0 ? '\u23ea -10s' : '\u23e9 +10s', deltaSec < 0 ? 'left' : 'right');
  };

  const toggleFullscreenMode = (wrap, vid) => {
    if (vid && vid.webkitEnterFullscreen) {
      try { vid.webkitEnterFullscreen(); return; } catch (e) {}
    }
    if (wrap && wrap.requestFullscreen && !document.fullscreenElement) {
      wrap.requestFullscreen().catch(() => {});
      return;
    }
    isPseudoFs = !isPseudoFs;
    if (isPseudoFs) {
      wrap.dataset.origStyle = wrap.getAttribute('style') || '';
      wrap.style.cssText = 'position:fixed !important;inset:0 !important;width:100vw !important;height:100vh !important;max-width:none !important;max-height:none !important;z-index:999999 !important;background:#000 !important;border-radius:0 !important;margin:0 !important;';
      if (vid) {
        vid.style.width = '100%';
        vid.style.height = '100%';
        vid.style.objectFit = 'contain';
      }
    } else {
      wrap.setAttribute('style', wrap.dataset.origStyle || 'position:relative;');
    }
  };

  const handleSingleOrDoubleTap = (clientX) => {
    const v = document.getElementById('ttVideoPlayer');
    const wrap = v ? v.parentElement : null;
    const overlay = document.getElementById('ytTouchOverlay');
    if (!v || !wrap || !overlay) return;
    const rect = wrap.getBoundingClientRect();
    const x = clientX || (rect.left + rect.width / 2);
    const side = (x - rect.left) < rect.width / 2 ? 'left' : 'right';
    const now = Date.now();
    const diff = now - lastTapTime;

    // Chỉ tính là chạm đúp 2 lần khi khoảng cách giữa 2 lần chạm từ 70ms đến 320ms
    if (diff >= 70 && diff <= 320 && lastTapSide === side) {
      lastTapTime = 0;
      lastTapSide = '';
      doSeekDelta(wrap, side === 'left' ? -10 : 10);
    } else if (diff > 320 || lastTapTime === 0) {
      lastTapTime = now;
      lastTapSide = side;
      if (overlay.style.opacity === '1') {
        hideOverlay(overlay);
      } else {
        showOverlay(overlay);
      }
    }
  };

  // Chỉ dùng 1 sự kiện pointerup duy nhất để không bao giờ bị bắn kép 2 lần khi chạm 1 lần trên iPhone
  document.addEventListener('pointerup', (e) => {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    const v = document.getElementById('ttVideoPlayer');
    const wrap = v ? v.parentElement : null;
    if (!v || !wrap || v.style.display === 'none') return;
    const r = wrap.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
      handleSingleOrDoubleTap(e.clientX);
    }
  }, true);

  setInterval(() => {
    const v = document.getElementById('ttVideoPlayer');
    const wrap = v ? v.parentElement : null;
    const oldRow = document.querySelector('#fullPlayer .controls-row');
    const tunerEl = document.getElementById('syncTunerBar');
    if (tunerEl) tunerEl.style.display = 'none';

    if (!v || !wrap || v.style.display === 'none') {
      const ov = document.getElementById('ytTouchOverlay');
      if (ov) ov.style.display = 'none';
      if (oldRow) oldRow.style.display = 'flex';
      return;
    }

    const oldFs = document.getElementById('vidFsBtn');
    if (oldFs) oldFs.style.display = 'none';
    if (oldRow) oldRow.style.display = 'none';
    if (!isPseudoFs) wrap.style.position = 'relative';

    let overlay = document.getElementById('ytTouchOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'ytTouchOverlay';
      overlay.style.cssText = 'position:absolute;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;gap:28px;background:rgba(0,0,0,0.42);border-radius:14px;opacity:0;pointer-events:none;transition:opacity 0.25s ease;';
      overlay.innerHTML = '<button id="ytCenterPrev" type="button" style="width:48px;height:48px;border-radius:50%;border:none;background:rgba(0,0,0,0.68);color:#fff;font-size:20px;display:flex;align-items:center;justify-content:center;cursor:pointer;">&#x23EE;</button><button id="ytCenterPlay" type="button" style="width:62px;height:62px;border-radius:50%;border:none;background:rgba(0,0,0,0.78);color:#fff;font-size:26px;display:flex;align-items:center;justify-content:center;cursor:pointer;">&#x23F8;</button><button id="ytCenterNext" type="button" style="width:48px;height:48px;border-radius:50%;border:none;background:rgba(0,0,0,0.68);color:#fff;font-size:20px;display:flex;align-items:center;justify-content:center;cursor:pointer;">&#x23ED;</button><button id="ytCenterFs" type="button" style="position:absolute;right:12px;bottom:12px;width:42px;height:42px;border-radius:10px;border:1px solid rgba(255,255,255,0.35);background:rgba(0,0,0,0.75);color:#fff;font-size:20px;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:10000;">&#x26F6;</button>';
      wrap.appendChild(overlay);

      const bindBtn = (id, fn) => {
        const b = overlay.querySelector(id);
        if (!b) return;
        b.addEventListener('pointerup', (e) => {
          e.preventDefault();
          e.stopPropagation();
          fn(e);
        });
      };

      bindBtn('#ytCenterPrev', () => { showOverlay(overlay); callCtrl('prev'); });
      bindBtn('#ytCenterPlay', () => {
        showOverlay(overlay);
        const vid = document.getElementById('ttVideoPlayer');
        const willPause = vid ? !vid.paused : !(window._roomState && window._roomState.paused);
        window._manualPauseLock = willPause;
        if (vid) { willPause ? vid.pause() : vid.play().catch(() => {}); }
        const ic = willPause ? '\u25b6' : '\u23f8';
        ['fpPauseBtn', 'miniPauseBtn', 'ytCenterPlay'].forEach(pid => {
          const el = document.getElementById(pid);
          if (el) el.textContent = ic;
        });
        callCtrl('togglePause');
      });
      bindBtn('#ytCenterNext', () => { showOverlay(overlay); callCtrl('skip'); });
      bindBtn('#ytCenterFs', () => {
        const vid = document.getElementById('ttVideoPlayer');
        toggleFullscreenMode(wrap, vid);
        showOverlay(overlay);
      });
    }

    overlay.style.display = 'flex';
    const isPaused = window._roomState ? !!window._roomState.paused : v.paused;
    const ic = isPaused ? '\u25b6' : '\u23f8';
    ['fpPauseBtn', 'miniPauseBtn', 'ytCenterPlay'].forEach(pid => {
      const el = document.getElementById(pid);
      if (el && el.textContent !== ic) el.textContent = ic;
    });
  }, 500);
})();


(function upgradeFullscreenAndPreload() {
  let isFs = false, origParent = null, origNext = null, preloadedUrl = '';

  const toggleRealFullscreen = () => {
    const vid = document.getElementById('ttVideoPlayer');
    const wrap = vid ? vid.parentElement : null;
    if (!vid || !wrap) return;
    isFs = !isFs;
    const btn = document.getElementById('ytCenterFs');
    if (isFs) {
      origParent = wrap.parentElement;
      origNext = wrap.nextSibling;
      wrap.dataset.prevCss = wrap.getAttribute('style') || '';
      document.body.appendChild(wrap);
      wrap.style.cssText = 'position:fixed !important;top:0 !important;left:0 !important;width:100vw !important;height:100vh !important;max-width:none !important;max-height:none !important;z-index:2147483647 !important;background:#000 !important;border-radius:0 !important;margin:0 !important;padding:0 !important;display:flex !important;align-items:center !important;justify-content:center !important;';
      vid.style.width = '100vw';
      vid.style.height = '100vh';
      vid.style.maxHeight = '100vh';
      vid.style.objectFit = 'contain';
      if (btn) btn.textContent = '\u2715';
    } else {
      if (origParent) {
        if (origNext) origParent.insertBefore(wrap, origNext);
        else origParent.appendChild(wrap);
      }
      wrap.setAttribute('style', wrap.dataset.prevCss || 'position:relative;');
      vid.style.width = '100%';
      vid.style.height = '100%';
      vid.style.maxHeight = '';
      if (btn) btn.textContent = '\u26f6';
    }
  };

  setInterval(() => {
    // 1. Gắn lại hành động bung kín 100% màn hình cho nút Toàn màn hình
    const fsBtn = document.getElementById('ytCenterFs');
    if (fsBtn && !fsBtn.dataset.fsUpgraded) {
      fsBtn.dataset.fsUpgraded = '1';
      fsBtn.onclick = null;
      fsBtn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleRealFullscreen();
      }, true);
    }

    // 2. Tự động tải trước bài kế tiếp trong hàng đợi để khi chuyển bài lên hình ngay 0 giây
    const q = window._roomState && window._roomState.queue;
    if (Array.isArray(q) && q.length > 0 && q[0] && q[0].url && q[0].url !== preloadedUrl) {
      preloadedUrl = q[0].url;
      fetch('/api/yt-stream?url=' + encodeURIComponent(preloadedUrl), { method: 'HEAD' }).catch(() => {});
    }
  }, 600);
})();


(function syncIdleServerAvatarAndControls() {
  const isDiscordBlueLogo = (src) => {
    if (!src) return true;
    return src.includes('https://discord.com') || src.includes('https://discordapp.com') || src.includes('embed/avatars');
  };

  setInterval(() => {
    const st = window._roomState || {};
    const hasTrack = !!(st.current && (st.current.title || st.current.url));
    const v = document.getElementById('ttVideoPlayer');
    const hasVideo = !!(v && v.style.display !== 'none');
    const oldRow = document.querySelector('#fullPlayer .controls-row');
    const fpImg = document.getElementById('fpCoverImg');

    // 1. An hoan toan cum nut dieu khien khi chua co bai hat / chua co video
    if (!hasTrack && !hasVideo) {
      if (oldRow) oldRow.style.display = 'none';
    } else if (!hasVideo) {
      if (oldRow) oldRow.style.display = 'flex';
    }

    // 2. Thay logo Discord xanh mac dinh thanh Avatar Server
    if (fpImg && st.guildIcon) {
      if (!hasTrack || isDiscordBlueLogo(fpImg.src)) {
        if (fpImg.src !== st.guildIcon) fpImg.src = st.guildIcon;
        fpImg.style.borderRadius = '24px';
        fpImg.style.objectFit = 'cover';
      }
    }
  }, 400);
})();
