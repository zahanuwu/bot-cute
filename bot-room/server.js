
const _guildIconCache = new Map();
async function fetchGuildIconUrl(gid) {
  if (!gid) return '';
  const cached = _guildIconCache.get(gid);
  if (cached && Date.now() - cached.ts < 600000) return cached.url;
  try {
    const token = process.env.DISCORD_TOKEN || process.env.TOKEN || '';
    if (!token) return '';
    const r = await fetch(`https://discord.com{gid}`, {
      headers: { Authorization: `Bot ${token}` }
    });
    if (r.ok) {
      const g = await r.json();
      if (g && g.icon) {
        const ext = g.icon.startsWith('a_') ? 'gif' : 'png';
        const url = `https://discordapp.com{gid}/${g.icon}.${ext}?size=512`;
        _guildIconCache.set(gid, { url, ts: Date.now() });
        return url;
      }
    }
  } catch (e) {}
  return '';
}

const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const sharedState = require('./state');
const { db, saveDB } = require('./database');

function startWebServer(client) {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });

  app.use(express.json());
      app.get("/api/guild-icon", async (req, res) => {
    try {
      const cid = req.query.channelId;
      const ch = cid ? (client.channels.cache.get(cid) || await client.channels.fetch(cid).catch(() => null)) : null;
      const g = (ch && ch.guild) || client.guilds.cache.first();
      res.json({ url: g ? g.iconURL({ extension: "png", size: 256 }) : null });
    } catch (e) { res.json({ url: null }); }
  });
  app.post("/api/token", async (req, res) => {
    try {
      const r = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: process.env.CLIENT_ID || "",
          client_secret: process.env.CLIENT_SECRET || "",
          grant_type: "authorization_code",
          code: req.body.code || ""
        })
      });
      res.json(await r.json());
    } catch (e) { res.status(500).json({}); }
  });
  app.get('/api/config', (req, res) => res.json({ clientId: process.env.CLIENT_ID || '' }));
  app.get('/api/sdk.js', (req, res) => {
    try {
      res.sendFile(require.resolve('@discord/embedded-app-sdk/output/index.umd.js'));
    } catch (e) {
      res.type('application/javascript').send('window.DiscordSDK=null;');
    }
  });
  app.get('/api/img', async (req, res) => {
    try {
      const u = req.query.url;
      if (!u || !u.startsWith('http')) return res.status(400).end();
      const r = await fetch(u);
      res.type(r.headers.get('content-type') || 'image/jpeg').send(Buffer.from(await r.arrayBuffer()));
    } catch (e) { res.status(404).end(); }
  });
  const fs = require('fs');
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate'); res.set('Pragma', 'no-cache'); res.set('Expires', '0'); next(); });
  app.get(['/', '/index.html'], (req, res) => {
    let html = fs.readFileSync(path.join(__dirname, 'activity', 'index.html'), 'utf8');
    html = html.split('< ').join('<').split('</ ').join('</').split("'pause'").join("'togglePause'").split("'like'").join("'toggleLike'");

    res.type('html').send(html);
  });
  app.get('/app.js', (req, res) => {
    let js = fs.readFileSync(path.join(__dirname, 'activity', 'app.js'), 'utf8');
    res.set('Cache-Control', 'no-store');
    res.type('application/javascript').send(js);
  });
  app.use(express.static(path.join(__dirname, 'activity')));

  // Đổi code OAuth2 lấy token cho Discord Embedded App SDK
  app.post('/api/token', async (req, res) => {
    try {
      const response = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: process.env.CLIENT_ID,
          client_secret: process.env.CLIENT_SECRET,
          grant_type: 'authorization_code',
          code: req.body.code
        })
      });
      const data = await response.json();
      res.json({ access_token: data.access_token });
    } catch (err) {
      res.status(500).json({ error: 'Token exchange failed' });
    }
  });

  // Lấy dữ liệu tổng hợp cho giao diện 6 tab (Home, Queue, Playlists, Profile)
  app.get('/api/state/:channelId', (req, res) => {
    const { channelId } = req.params;
    const { userId } = req.query;
    const voiceChannel = client.channels.cache.get(channelId);
    const guild = voiceChannel?.guild;
    const player = guild ? client.lavalink.getPlayer(guild.id) : null;

    const listeners = voiceChannel
      ? voiceChannel.members
          .filter((m) => !m.user.bot)
          .map((m) => ({
            id: m.id,
            name: m.displayName,
            avatar: m.user.displayAvatarURL({ size: 64 })
          }))
      : [];

    const upNext =
      player && player.voiceChannelId === channelId
        ? player.queue.tracks.map((t) => ({
            title: t.info.title,
            author: t.info.author,
            uri: t.info.uri,
            artworkUrl: t.info.artworkUrl,
            duration: t.info.duration
          }))
        : [];

    const profile = userId ? db.musicStats.userProfiles[userId] || null : null;
    const topSongs = profile
      ? Object.values(profile.songs)
          .sort((a, b) => b.count - a.count)
          .slice(0, 10)
      : [];

    res.json({
      current: sharedState.getTrack(channelId),
      paused: !!(player && player.paused),
      position: player ? (player.position || 0) : 0,
      listeners,
      upNext,
      recentlyPlayed: db.musicStats.recentlyPlayed.slice(0, 15),
      radioEnabled: sharedState.radioRooms.has(channelId),
      playlists: {
        likedSongs: profile?.likedSongs || [],
        yours: profile?.playlists || [],
        server: db.musicStats.serverPlaylists || []
      },
      profile: profile
        ? {
            plays: profile.plays,
            differentSongs: Object.keys(profile.songs).length,
            biggestAudience: profile.biggestAudience || 1,
            firstPlayed: profile.firstPlayed,
            lastPlayed: profile.lastPlayed,
            topSongs
          }
        : null
    });
  });


  const tiktokCache = new Map();
  async function resolveTikTok(rawUrl) {
    if (tiktokCache.has(rawUrl)) {
      const c = tiktokCache.get(rawUrl);
      if (Date.now() - c.ts < 1800000) return c.data;
    }
    try {
      const r = await fetch(`https://tikwm.com{encodeURIComponent(rawUrl)}&hd=1`);
      const j = await r.json();
      if (j && j.code === 0 && j.data && (j.data.hdplay || j.data.play)) {
        const d = {
          title: (j.data.title || 'Video TikTok').slice(0, 100),
          author: j.data.author?.nickname || j.data.author?.unique_id || 'TikTok',
          uri: j.data.hdplay || j.data.play,
          rawUrl,
          identifier: 'tt_' + (j.data.id || Date.now()),
          artworkUrl: j.data.cover || j.data.origin_cover || '',
          duration: (j.data.duration || 15) * 1000,
          isTikTok: true
        };
        tiktokCache.set(rawUrl, { ts: Date.now(), data: d });
        tiktokCache.set(d.uri, { ts: Date.now(), data: d });
        return d;
      }
    } catch (e) {}
    return null;
  }

    app.get('/api/tiktok-file/:file', (req, res) => {
    const safeName = path.basename(req.params.file || '');
    if (!/^tt_[a-zA-Z0-9_-]+\.mp4$/.test(safeName)) return res.status(400).end();
    const fp = path.join('/tmp', safeName);
    if (!require('fs').existsSync(fp)) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');
    res.sendFile(fp);
  });

  
  app.get('/api/yt-stream', async (req, res) => {
    try {
      const id = (req.query.id || '').trim();
      if (!id) return res.status(400).end();
      const headers = { 'User-Agent': 'Mozilla/5.0' };
      if (req.headers.range) headers['Range'] = req.headers.range;
      const upstream = await fetch('http://103.238.235.175:8089/stream?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { headers });
      res.status(upstream.status);
      ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach(h => {
        const v = upstream.headers.get(h);
        if (v) res.setHeader(h, v);
      });
      if (!upstream.headers.get('content-type')) res.setHeader('Content-Type', 'video/mp4');
      const { Readable } = await import('stream');
      Readable.fromWeb(upstream.body).pipe(res);
    } catch (e) { res.status(502).end(); }
  });
app.get(['/api/tiktok-stream', '/api/tiktok-stream/video.mp4'], async (req, res) => {
    try {
      const u = req.query.url;
      if (!u) return res.status(400).end();
      const headers = { 'User-Agent': 'Mozilla/5.0' };
      if (req.headers.range) headers['Range'] = req.headers.range;
      const upstream = await fetch(u, { headers });
      res.status(upstream.status);
      ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach(h => {
        const v = upstream.headers.get(h);
        if (v) res.setHeader(h, v);
      });
      if (!upstream.headers.get('content-type')) res.setHeader('Content-Type', 'video/mp4');
      const { Readable } = await import('stream');
      Readable.fromWeb(upstream.body).pipe(res);
    } catch (e) {
      res.status(502).end();
    }
  });

  // Tìm kiếm trực tiếp trên tab Search của Web Activity
  app.get('/api/search', async (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      if (!q) return res.json({ tracks: [] });
      const node = client.lavalink.nodeManager.leastUsedNodes()[0];
      if (!node) return res.json({ tracks: [] });

          const isUrl = q.startsWith('http://') || q.startsWith('https://');
      if (isUrl && /tiktok\.com/i.test(q)) {
        const tt = await resolveTikTok(q);
        if (tt) return res.json({ tracks: [tt] });
      }
      const result = await node.search({ query: isUrl ? q : `ytsearch:${q}` }, null);
      const tracks = (result?.tracks || []).slice(0, 15).map((t) => ({
        title: t.info.title,
        author: t.info.author,
        uri: t.info.uri,
        identifier: t.info.identifier,
        artworkUrl: t.info.artworkUrl,
        duration: t.info.duration
      }));
      res.json({ tracks });
    } catch (e) {
      res.json({ tracks: [] });
    }
  });

  // Điều khiển phát nhạc trực tiếp từ Web Activity (Play, Pause, Skip, Prev, Loop, Volume, Like, Radio, Playlist)
  app.post('/api/control', async (req, res) => {
    try {
      const { channelId, userId, action, payload } = req.body;
      const voiceChannel = client.channels.cache.get(channelId);
      if (!voiceChannel) return res.status(404).json({ error: 'Channel not found' });

      const guild = voiceChannel.guild;
      const user = await client.users.fetch(userId).catch(() => null);
      let player = client.lavalink.getPlayer(guild.id);

      if (action === 'playTrack') {
        if (!player) {
          player = client.lavalink.createPlayer({
            guildId: guild.id,
            voiceChannelId: channelId,
            textChannelId: channelId,
            selfDeaf: true,
            volume: 85
          });
        }
        if (!player.connected) await player.connect();
        let targetUri = payload.uri;
        let ttMeta = null;
        if (/tiktok\.com/i.test(targetUri)) {
          ttMeta = await resolveTikTok(targetUri);
          if (ttMeta) targetUri = ttMeta.uri;
        } else if (tiktokCache.has(targetUri)) {
          ttMeta = tiktokCache.get(targetUri).data;
        }
        const searchRes = await player.search({ query: targetUri }, user);
        if (searchRes?.tracks?.length) {
          const tr = searchRes.tracks[0];
          if (ttMeta) {
            tr.info.title = ttMeta.title;
            tr.info.author = ttMeta.author;
            tr.info.artworkUrl = ttMeta.artworkUrl;
            tr.info.identifier = ttMeta.identifier;
            tr.info.uri = ttMeta.uri;
            tr.pluginInfo = { ...(tr.pluginInfo || {}), isTikTok: true, videoUrl: ttMeta.uri };
          }
          await player.queue.add(tr);
          if (!player.playing && !player.paused) await player.play();
        }
      } else if (action === 'togglePause' && player) {
        if (player.paused) await player.resume();
        else await player.pause();
        client.emit('syncMusicUI', player);
      } else if (action === 'skip' && player) {
        await player.skip();
      } else if (action === 'prev' && player) {
        const prev = await player.queue.shiftPrevious();
        if (prev) await player.play({ clientData: { previousTrack: prev } });
        else await player.seek(0);
        client.emit('syncMusicUI', player);
      } else if (action === 'stop' && player) {
        await player.destroy();
        sharedState.updateTrack(channelId, null);
      } else if (action === 'loop' && player) {
        const nextMode = player.repeatMode === 'off' ? 'track' : player.repeatMode === 'track' ? 'queue' : 'off';
        await player.setRepeatMode(nextMode);
        client.emit('syncMusicUI', player);
      } else if (action === 'volume' && player) {
        await player.setVolume(Number(payload.volume));
      } else if (action === 'seek' && player) {
        await player.seek(Number(payload.position));
        client.emit('syncMusicUI', player);
      } else if (action === 'toggleRadio') {
        if (sharedState.radioRooms.has(channelId)) sharedState.radioRooms.delete(channelId);
        else sharedState.radioRooms.add(channelId);
      } else if (action === 'toggleLike' && userId) {
        const cur = sharedState.getTrack(channelId);
        if (cur) {
          if (!db.musicStats.userProfiles[userId]) {
            db.musicStats.userProfiles[userId] = {
              plays: 0,
              songs: {},
              firstPlayed: Date.now(),
              lastPlayed: Date.now(),
              biggestAudience: 1,
              likedSongs: [],
              playlists: []
            };
          }
          const liked = db.musicStats.userProfiles[userId].likedSongs;
          const idx = liked.findIndex((t) => t.uri === cur.uri);
          if (idx >= 0) liked.splice(idx, 1);
          else liked.unshift(cur);
          saveDB();
        }
      } else if (action === 'createPlaylist') {
        const { scope, name } = payload;
        if (scope === 'server') {
          if (db.musicStats.serverPlaylists.length < 3) {
            db.musicStats.serverPlaylists.push({ id: Date.now().toString(), name, tracks: [] });
            saveDB();
          }
        } else if (userId) {
          if (!db.musicStats.userProfiles[userId]) {
            db.musicStats.userProfiles[userId] = {
              plays: 0,
              songs: {},
              firstPlayed: Date.now(),
              lastPlayed: Date.now(),
              biggestAudience: 1,
              likedSongs: [],
              playlists: []
            };
          }
          const list = db.musicStats.userProfiles[userId].playlists;
          if (list.length < 3) {
            list.push({ id: Date.now().toString(), name, tracks: [] });
            saveDB();
          }
        }
      }

      io.to(channelId).emit('refreshState');
      res.json({ ok: true });
    } catch (e) {
      console.error('Lỗi API control:', e);
      res.status(500).json({ error: e.message });
    }
  });

  io.on('connection', (socket) => {
    socket.on('joinRoom', (channelId) => {
      socket.join(channelId);
      socket.emit('syncPlayer', sharedState.getTrack(channelId));
    });
  });

  sharedState.on('trackUpdate', (channelId, trackData) => {
    io.to(channelId).emit('syncPlayer', trackData);
    io.to(channelId).emit('refreshState');
  });

  const preferredPort = Number(process.env.WEB_PORT) || 3000;
  const fallbackPort = Number(process.env.PORT) || 10000;
  const port = Number(process.env.PORT) || Number(process.env.WEB_PORT) || 3000;

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`⚠️ Port ${port} đã được dùng, chuyển sang cổng dự phòng ${port + 1}`);
      server.listen(port + 1);
    }
  });

  server.listen(port, () => {
    console.log(`🌐 Web Activity Server đang chạy tại port ${port}`);
  });
}

module.exports = { startWebServer };
