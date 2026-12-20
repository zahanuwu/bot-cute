(function fixLayout() {
  const html = document.documentElement.innerHTML;
  if (html.includes('< div') || html.includes('# 141311')) {
    document.documentElement.innerHTML = html
      .split('< ').join('<')
      .split('</ ').join('</')
      .split('# ').join('#')
      .split('. ').join('.')
      .split(' px').join('px')
      .split(' rem').join('rem')
      .split(' vh').join('vh')
      .split(' deg').join('deg')
      .split(' fr').join('fr')
      .replace('https://youtube.com', 'https://youtube.com');
  }
})();
import { DiscordSDK } from 'https://esm.sh/@discord/embedded-app-sdk@1.4.0';

const socket = io();
let channelId = new URLSearchParams(window.location.search).get('room') || '';
let currentUser = { id: '', username: 'Thành viên', avatar: 'https://cdn.discordapp.com/embed/avatars/0.png' };
let currentTrack = null;
let ytPlayer = null;
let ytReady = false;
let stageMode = 'video';

window.onYouTubeIframeAPIReady = () => {
  ytReady = true;
};

function fmt(ms) {
  const s = Math.floor((ms || 0) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

window.switchTab = (tabName, btn) => {
  document.querySelectorAll('.tab-page').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
  document.getElementById(`tab-${tabName}`).classList.add('active');
  btn.classList.add('active');
  loadFullState();
};

window.openFullPlayer = () => {
  document.getElementById('fullPlayer').classList.add('open');
  syncVideoStage();
};

window.closeFullPlayer = () => {
  document.getElementById('fullPlayer').classList.remove('open');
};

window.setStageMode = (mode) => {
  stageMode = mode;
  document.getElementById('btnModeVideo').classList.toggle('active', mode === 'video');
  document.getElementById('btnModeLyrics').classList.toggle('active', mode === 'lyrics');
  syncVideoStage();
};

window.sendControl = async (action, payload = {}) => {
  if (!channelId) return;
  await fetch('/api/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId, userId: currentUser.id, action, payload })
  });
  loadFullState();
};

window.playFromList = (uri) => {
  sendControl('playTrack', { uri });
};

window.createNewPlaylist = (scope) => {
  const name = prompt('Nhập tên Playlist mới:');
  if (name && name.trim()) {
    sendControl('createPlaylist', { scope, name: name.trim() });
  }
};

function renderTrackList(containerId, tracks) {
  const box = document.getElementById(containerId);
  if (!tracks || !tracks.length) {
    box.innerHTML = '<div style="color: var(--muted); font-size: 0.86rem;">Chưa có bài hát nào.</div>';
    return;
  }
  box.innerHTML = tracks
    .map(
      (t) => `
      <div class="track-item" onclick="playFromList('${t.uri.replace(/'/g, "\\'")}')">
        <img src="${t.artworkUrl || 'https://cdn.discordapp.com/embed/avatars/0.png'}" />
        <div class="track-item-meta">
          <div class="track-item-title">${t.title}</div>
          <div class="track-item-sub">${t.author}</div>
        </div>
        <div class="track-item-dur">${fmt(t.duration)}</div>
      </div>`
    )
    .join('');
}

function updateNowPlaying(track) {
  currentTrack = track;
  const cover = track?.artworkUrl || 'https://cdn.discordapp.com/embed/avatars/0.png';
  const title = track?.title || 'Chưa có bài hát nào';
  const author = track ? `${track.author} • ${track.requesterName}` : 'Chọn Search để thêm bài';

  document.getElementById('heroCover').src = cover;
  document.getElementById('heroTitle').textContent = title;
  document.getElementById('heroAuthor').textContent = author;

  document.getElementById('miniCover').src = cover;
  document.getElementById('miniTitle').textContent = title;
  document.getElementById('miniAuthor').textContent = track?.author || 'Bot Room';
  document.getElementById('miniPauseBtn').textContent = track?.paused ? '▶️' : '⏸️';

  document.getElementById('fpCover').src = cover;
  document.getElementById('fpTitle').textContent = title;
  document.getElementById('fpAuthor').textContent = author;
  document.getElementById('fpPauseBtn').textContent = track?.paused ? '▶️' : '⏸️';

  syncVideoStage();
}

function syncVideoStage() {
  const videoFrame = document.getElementById('videoFrame');
  const lyricsBox = document.getElementById('lyricsBox');

  if (stageMode === 'video' && currentTrack?.isYouTube && currentTrack?.identifier) {
    lyricsBox.style.display = 'none';
    videoFrame.style.display = 'block';

    const elapsed = currentTrack.paused
      ? currentTrack.position
      : currentTrack.position + (Date.now() - currentTrack.updatedAt);
    const seekSec = Math.max(0, Math.floor(elapsed / 1000));

    if (ytReady) {
      if (!ytPlayer) {
        ytPlayer = new YT.Player('ytPlayer', {
          videoId: currentTrack.identifier,
          playerVars: { autoplay: 1, mute: 1, controls: 1, start: seekSec },
          events: {
            onReady: (e) => {
              e.target.mute();
              if (currentTrack.paused) e.target.pauseVideo();
              else e.target.playVideo();
            }
          }
        });
      } else {
        const curId = ytPlayer.getVideoData?.()?.video_id;
        if (curId !== currentTrack.identifier) {
          ytPlayer.loadVideoById({ videoId: currentTrack.identifier, startSeconds: seekSec });
        } else if (Math.abs((ytPlayer.getCurrentTime?.() || 0) - seekSec) > 3) {
          ytPlayer.seekTo(seekSec, true);
        }
        if (currentTrack.paused) ytPlayer.pauseVideo?.();
        else ytPlayer.playVideo?.();
      }
    }
  } else {
    videoFrame.style.display = 'none';
    lyricsBox.style.display = 'block';
  }
}

async function loadFullState() {
  if (!channelId) return;
  const res = await fetch(`/api/state/${channelId}?userId=${currentUser.id}`);
  const data = await res.json();

  updateNowPlaying(data.current);

  // Listeners in room
  const avatarsHtml = data.listeners.map((l) => `<img src="${l.avatar}" title="${l.name}" />`).join('');
  document.getElementById('topAvatars').innerHTML = avatarsHtml;
  document.getElementById('roomAvatars').innerHTML = avatarsHtml;
  document.getElementById('roomNames').textContent = data.listeners.map((l) => l.name).join(' and ') || 'Phòng trống';
  document.getElementById('roomCount').textContent = `${data.listeners.length} listening`;

  renderTrackList('homeUpNext', data.upNext);
  renderTrackList('queueList', data.upNext);
  renderTrackList('homeRecent', data.recentlyPlayed);

  // Playlists Tab
  const likedCount = data.playlists.likedSongs.length;
  const userPlHtml = `
    <div class="pl-card liked" onclick="renderTrackList('userPlaylistsGrid', ${JSON.stringify(data.playlists.likedSongs).replace(/"/g, '&quot;')})">
      <div class="pl-icon">🤍</div>
      <div><div class="pl-name">Liked Songs</div><div class="pl-sub">${likedCount} bài đã thích</div></div>
    </div>
    ${data.playlists.yours
      .map(
        (p) => `<div class="pl-card"><div class="pl-icon">🎵</div><div><div class="pl-name">${p.name}</div><div class="pl-sub">${p.tracks.length} bài</div></div></div>`
      )
      .join('')}
    <div class="pl-card" onclick="createNewPlaylist('user')">
      <div class="pl-icon">➕</div>
      <div><div class="pl-name">New playlist</div><div class="pl-sub">Just yours</div></div>
    </div>`;
  document.getElementById('userPlaylistsGrid').innerHTML = userPlHtml;

  const srvPlHtml = `
    ${data.playlists.server
      .map(
        (p) => `<div class="pl-card"><div class="pl-icon">💿</div><div><div class="pl-name">${p.name}</div><div class="pl-sub">Server playlist</div></div></div>`
      )
      .join('')}
    <div class="pl-card" onclick="createNewPlaylist('server')">
      <div class="pl-icon">➕</div>
      <div><div class="pl-name">New playlist</div><div class="pl-sub">For everyone here</div></div>
    </div>`;
  document.getElementById('serverPlaylistsGrid').innerHTML = srvPlHtml;

  // Profile Tab
  document.getElementById('profName').textContent = currentUser.username;
  document.getElementById('profAvatar').src = currentUser.avatar;
  if (data.profile) {
    document.getElementById('statPlays').textContent = data.profile.plays;
    document.getElementById('statDiff').textContent = data.profile.differentSongs;
    document.getElementById('statAudience').textContent = `${data.profile.biggestAudience} listening`;
    renderTrackList('profileRepeat', data.profile.topSongs);
  }
}

// Tìm kiếm trực tiếp trên tab Search
let searchTimer = null;
document.getElementById('searchInput').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  searchTimer = setTimeout(async () => {
    if (!q) return;
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    renderTrackList('searchResults', data.tracks);
  }, 450);
});

// Cập nhật thanh thời gian mỗi giây
setInterval(() => {
  if (!currentTrack || !currentTrack.duration) return;
  const elapsed = currentTrack.paused
    ? currentTrack.position
    : currentTrack.position + (Date.now() - currentTrack.updatedAt);
  const clamped = Math.min(elapsed, currentTrack.duration);
  document.getElementById('fpBarFill').style.width = `${(clamped / currentTrack.duration) * 100}%`;
  document.getElementById('fpCur').textContent = fmt(clamped);
  document.getElementById('fpTot').textContent = fmt(currentTrack.duration);
}, 1000);

async function initActivity() {
  try {
    const clientId = new URLSearchParams(window.location.search).get('client_id');
    if (clientId && window.parent !== window) {
      const sdk = new DiscordSDK(clientId);
      await sdk.ready();
      channelId = sdk.channelId || channelId;

      const { code } = await sdk.commands.authorize({
        client_id: clientId,
        response_type: 'code',
        state: '',
        prompt: 'none',
        scope: ['identify']
      });
      const tokenRes = await fetch('/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      const { access_token } = await tokenRes.json();
      const auth = await sdk.commands.authenticate({ access_token });
      if (auth?.user) {
        currentUser = {
          id: auth.user.id,
          username: auth.user.global_name || auth.user.username,
        avatar: auth.user.avatar
          ? `https://discordapp.com{auth.user.id}/${auth.user.avatar}.png`
          : 'https://discordapp.com'
};
}
}
} catch (e) {
console.warn('Chạy chế độ trình duyệt thường:', e);
}
if (channelId) {
socket.emit('joinRoom', channelId);
loadFullState();
}
}
socket.on('syncPlayer', updateNowPlaying);
socket.on('refreshState', loadFullState);
initActivity();



