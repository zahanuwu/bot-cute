let lastTikTokDebug = '';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

async function ensureYtDlp() {
  const binPath = path.join('/tmp', 'yt-dlp');
  if (fs.existsSync(binPath)) return binPath;
  const u = new URL('http://localhost');
  u.protocol = 'https:';
  u.hostname = ['github', 'com'].join('.');
  u.pathname = '/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
  const r = await fetch(u.toString(), { redirect: 'follow' });
  if (!r.ok) throw new Error('Download yt-dlp HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(binPath, buf);
  fs.chmodSync(binPath, 0o755);
  return binPath;
}

async function resolveTikTokDirect(rawUrl) {
  lastTikTokDebug = '';
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.includes('tiktok.com')) return null;
  const cleanUrl = rawUrl.trim();
  const ua = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36';

  // Cách 1: Lấy thẳng luồng video từ trang TikTok gốc (vượt 403 TikWM, tốc độ ~1s)
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(cleanUrl, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': ua,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
      }
    });
    clearTimeout(t);
    const html = await res.text();
    const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
    if (m && m[1]) {
      const data = JSON.parse(m[1]);
      const item = data?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
      const playAddr = item?.video?.playAddr || item?.video?.downloadAddr || item?.video?.bitrateInfo?.[0]?.PlayAddr?.UrlList?.[0];
      if (playAddr) {
        const cleanTitle = (item?.desc || 'Video TikTok').replace(/[\[\]()\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 85) || 'Video TikTok';
        return {
          title: cleanTitle,
          author: item?.author?.nickname || item?.author?.uniqueId || 'TikTok',
          uri: playAddr,
          identifier: 'tt_' + (item?.id || Date.now()),
          artworkUrl: item?.video?.cover || item?.video?.originCover || '',
          duration: Math.round((item?.video?.duration || 15) * 1000),
          isTikTok: true
        };
      }
    }
    lastTikTokDebug += 'DirectHTML: no video item; ';
  } catch (e) {
    lastTikTokDebug += 'DirectErr: ' + e.message + '; ';
  }

  // Cách 2: Dự phòng TikWM nếu cách 1 bị captcha
  try {
    const ctrl2 = new AbortController();
    const t2 = setTimeout(() => ctrl2.abort(), 5000);
    const body = new URLSearchParams();
    body.set('url', cleanUrl);
    const apiUrl = new URL('/api/', 'https://tikwm.com');
    const r2 = await fetch(apiUrl.toString(), {
      method: 'POST',
      signal: ctrl2.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': ua },
      body: body.toString()
    });
    clearTimeout(t2);
    const j2 = await r2.json().catch(() => null);
    const d = j2 && j2.data;
    if (d && (d.play || d.wmplay)) {
      return {
        title: (d.title || 'Video TikTok').replace(/[\[\]()\r\n]+/g, ' ').trim().slice(0, 85) || 'Video TikTok',
        author: (d.author && (d.author.nickname || d.author.unique_id)) || 'TikTok',
        uri: d.play || d.wmplay,
        identifier: 'tt_' + (d.id || Date.now()),
        artworkUrl: d.cover || '',
        duration: Math.round((d.duration || 15) * 1000),
        isTikTok: true
      };
    }
    lastTikTokDebug += 'TikWM: HTTP ' + r2.status;
  } catch (e2) {
    lastTikTokDebug += 'TikWM: ' + e2.message;
  }
  return null;
}

require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionsBitField,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ContainerBuilder,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  MessageFlags,
  SlashCommandBuilder,
  Events
} = require('discord.js');
const { LavalinkManager } = require('lavalink-client');
const { db, saveDB, VOICE_ROLES, getTargetVoiceRole, recordTrackPlay } = require('./database');
const sharedState = require('./state');
const { startWebServer } = require('./server');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

const playerMessages = new Map();
const progressIntervals = new Map();
const createCooldowns = new Map();
const afkTimers = new Map();

// ==========================================
// CÂU CHÀO VÀO / RA NGẪU NHIÊN THEO YÊU CẦU
// ==========================================
const JOIN_MESSAGES = [
  '꒰ა ♡ ໒꒱ {user} đã xuất hiện!',
  '⟡ {user} vừa bước vào và chưa biết mình sắp gặp nạn gì.',
  '𐙚 {user} vừa vào kiếm chuyện hay kiếm người yêu?',
  '⌗ {user} vừa đăng nhập vào cuộc đời chúng ta.'
];

const LEAVE_MESSAGES = [
  '꒰ა ♡ ໒꒱ {user} đã tạm biệt mọi người.',
  '⟡ {user} đã rời đi với 7749 dấu hỏi trong đầu.',
  '𐙚 {user} đã đi, chắc kiếm không thấy.',
  '⌗ {user} đã đăng xuất khỏi sự phiền phức.'
];

function getRandomLine(arr, userMention) {
  const line = arr[Math.floor(Math.random() * arr.length)];
  return line.replace('{user}', userMention);
}

// ==========================================
// KHỞI TẠO LAVALINK (YOUTUBE MỚI + SPOTIFY)
// ==========================================
client.lavalink = new LavalinkManager({
  nodes: [
    { id: 'my-vps', host: '103.238.235.175', port: 2333, authorization: 'matkhau_lavalink_cua_ban', secure: false, retryAmount: 5, retryDelay: 3000 }
  ],
  sendToShard: (guildId, payload) => {
    const guild = client.guilds.cache.get(guildId);
    if (guild) guild.shard.send(payload);
  },
  autoSkip: true,
  client: {
    id: process.env.CLIENT_ID,
    username: 'BotRoom'
  }
});

client.on('raw', (d) => client.lavalink.sendRawData(d));
client.lavalink.nodeManager.on('error', (node, error) => console.error(`⚠️ Lỗi Lavalink (${node.id}):`, error.message));
client.lavalink.nodeManager.on('disconnect', (node, reason) => console.warn(`⚠️ Lavalink ngắt kết nối (${node.id}):`, reason?.reason || '1006'));

// ==========================================
// BẢNG ĐIỀU KHIỂN PHÒNG (VOICEMASTER + A–I)
// ==========================================
function buildRoomControlPanel(channelId) {
  const roomData = db.activeRooms[channelId] || {};
  const ownerId = roomData.ownerId;
  const coList = roomData.coOwners?.length ? roomData.coOwners.map((id) => `<@${id}>`).join(', ') : 'Chưa có';
  const pinText = roomData.pin ? `\`${roomData.pin}\`` : 'Chưa đặt';

  const embed = new EmbedBuilder()
    .setColor('#5865F2')
    .setTitle('⚙️ Bảng Điều Khiển Phòng Thoại')
    .setDescription(
      `👑 **Chủ phòng:** <@${ownerId}> • 🛡️ **Phó phòng:** ${coList}\n` +
      `🔑 **Mã PIN:** ${pinText} ${roomData.bio ? `\n📌 **Ghi chú:** ${roomData.bio}` : ''}\n\n` +
      `Dùng 2 menu thả xuống hoặc các nút bên dưới để quản lý phòng và phát nhạc YouTube / Spotify:`
    );

  const settingsMenu = new StringSelectMenuBuilder()
    .setCustomId('vm_settings')
    .setPlaceholder('🛠️ Đổi cài đặt kênh & Tiện ích')
    .addOptions([
      { label: 'Tên phòng', description: 'Đổi tên kênh thoại', value: 'rename', emoji: '🏷️' },
      { label: 'Chọn Icon tiền tố', description: 'Đổi emoji đầu tên phòng (🍵, 🎮, 🎵...)', value: 'prefix', emoji: '✨' },
      { label: 'Giới hạn người', description: 'Đổi số người tối đa (0-99)', value: 'limit', emoji: '👥' },
      { label: 'Mẫu phòng có sẵn', description: 'Gaming, Chill, Tâm sự 1-1, Học bài', value: 'preset', emoji: '🎨' },
      { label: 'Trạng thái kênh', description: 'Đổi dòng trạng thái kênh thoại', value: 'status', emoji: '💬' },
      { label: 'Tên theo Game', description: 'Đặt tên kênh theo game đang chơi', value: 'game', emoji: '🎮' },
      { label: 'Tốc độ bit (Bitrate)', description: 'Chỉnh chất lượng âm thanh', value: 'bitrate', emoji: '🔊' },
      { label: 'Vùng thoại', description: 'Đổi máy chủ vùng thoại', value: 'region', emoji: '📍' },
      { label: 'Bật/Tắt NSFW', description: 'Đánh dấu kênh 18+', value: 'nsfw', emoji: '🔞' },
      { label: 'Tạo kênh Chat riêng', description: 'Tạo kênh văn bản tạm thời cho phòng', value: 'textchat', emoji: '📝' },
      { label: 'Tìm đồng đội (LFM)', description: 'Đăng tin rủ người vào phòng ra sảnh', value: 'lfm', emoji: '📣' },
      { label: 'Ghim nội quy (Bio)', description: 'Viết mô tả & ghim lên đầu chat', value: 'bio', emoji: '📌' },
      { label: 'Tạo bình chọn (Poll)', description: 'Tạo vote nhanh trong phòng', value: 'poll', emoji: '📊' },
      { label: 'Lưu cài đặt cá nhân', description: 'Lưu cấu hình này cho lần tạo phòng sau', value: 'save_pref', emoji: '💾' },
      { label: 'Tải cài đặt cá nhân', description: 'Áp dụng lại cấu hình đã lưu', value: 'load_pref', emoji: '📂' },
      { label: 'Nhận quyền chủ phòng', description: 'Claim phòng nếu chủ cũ đã thoát', value: 'claim', emoji: '👑' }
    ]);

  const permissionsMenu = new StringSelectMenuBuilder()
    .setCustomId('vm_permissions')
    .setPlaceholder('🔐 Đổi quyền kênh & Thành viên')
    .addOptions([
      { label: 'Khóa phòng', description: 'Chặn người lạ tự ý vào phòng', value: 'lock', emoji: '🔒' },
      { label: 'Mở khóa phòng', description: 'Cho phép mọi người tự do vào', value: 'unlock', emoji: '🔓' },
      { label: 'Ẩn phòng', description: 'Ẩn kênh khỏi danh sách server', value: 'hide', emoji: '👻' },
      { label: 'Hiện phòng', description: 'Hiển thị lại kênh thoại', value: 'unhide', emoji: '👁️' },
      { label: 'Cho phép User', description: 'Cấp quyền vào cho thành viên', value: 'permit_user', emoji: '✅' },
      { label: 'Từ chối / Đá User', description: 'Cấm và đá thành viên khỏi phòng', value: 'reject_user', emoji: '❌' },
      { label: 'Cho phép / Chặn Role', description: 'Cấp hoặc chặn quyền theo Role', value: 'role_perm', emoji: '🎭' },
      { label: 'Mời bạn qua DM', description: 'Gửi link mời trực tiếp & mở quyền vào', value: 'invite_user', emoji: '💌' },
      { label: 'Tắt Mic / Loa cục bộ', description: 'Mute hoặc Deafen người gây ồn', value: 'mute_member', emoji: '🔇' },
      { label: 'Đặt mã PIN 4 số', description: 'Người ngoài nhập /join <mã> để vào', value: 'set_pin', emoji: '🔑' },
      { label: 'Thêm / Xóa Đồng chủ phòng', description: 'Chỉ định phó phòng hỗ trợ quản lý', value: 'co_owner', emoji: '🛡️' },
      { label: 'Danh sách Tin cậy / Chặn cố định', description: 'Lưu bạn thân hoặc người bị chặn vĩnh viễn', value: 'trust_ban', emoji: '📋' },
      { label: 'Gộp phòng (Merge)', description: 'Mời phòng khác gộp chung vào phòng này', value: 'merge_room', emoji: '🔗' },
      { label: 'Chuyển quyền chủ phòng', description: 'Chuyển hẳn quyền sở hữu cho người khác', value: 'transfer', emoji: '🔄' }
    ]);

  const musicRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_open_music_modal')
      .setLabel('Phát nhạc (YouTube / Spotify)')
      .setEmoji('🎵')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('music_launch_activity')
      .setLabel('Mở trình phát')
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('btn_knock_room')
      .setLabel('Gõ cửa xin vào')
      .setEmoji('🚪')
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(settingsMenu),
      new ActionRowBuilder().addComponents(permissionsMenu),
      musicRow
    ]
  };
}

function isRoomManager(channelId, userId) {
  const room = db.activeRooms[channelId];
  if (!room) return false;
  return room.ownerId === userId || (room.coOwners || []).includes(userId);
}

function containsBadWord(text) {
  const lower = text.toLowerCase();
  return (db.config.badWords || []).some((w) => lower.includes(w.toLowerCase()));
}

// ==========================================
// TRÌNH PHÁT NHẠC HIỆN ĐẠI (COMPONENTS V2)
// ==========================================
function formatDuration(ms) {
  if (!ms || isNaN(ms)) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function buildProgressBar(current, total, length = 14) {
  if (!total || total <= 0) return '🔴 LIVE';
  const ratio = Math.min(Math.max(current / total, 0), 1);
  const filled = Math.round(ratio * length);
  return `${'▬'.repeat(filled)} ● ${'─'.repeat(Math.max(length - filled, 0))}`;
}

function buildModernPlayerV2(player) {
  const track = player.queue.current;
  const pos = player.position || 0;
  const dur = track.info.duration || 0;
  const requester = track.requester;
  const artwork = track.info.artworkUrl || 'https://cdn.discordapp.com/embed/avatars/0.png';
  const loopIcon = player.repeatMode === 'track' ? '🔂' : player.repeatMode === 'queue' ? '🔁' : '➡️';

  const headerSection = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ${(track.pluginInfo?.isTikTok || /tiktok|tikwm|tiktokcdn/i.test(String(track.info.uri || ''))) ? track.info.title : `[${track.info.title}](${track.info.uri})`}\n` +
        `👤 **${track.info.author}** • Yêu cầu: ${requester ? `<@${requester.id}>` : 'Thành viên'}\n` +
        `⏱️ \`${formatDuration(pos)}\`  ${buildProgressBar(pos, dur)}  \`${formatDuration(dur)}\``
      )
)
.setThumbnailAccessory(new ThumbnailBuilder().setURL(artwork));
const row1 = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('music_prev').setEmoji('⏮️').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_rw_5m').setLabel('-5p').setEmoji('⏪').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_pause').setEmoji(player.paused ? '▶️' : '⏸️').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_fw_5m').setLabel('+5p').setEmoji('⏩').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_skip').setEmoji('⏭️').setStyle(ButtonStyle.Secondary)
);
const row2 = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('music_add').setEmoji('➕').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_loop').setEmoji(loopIcon).setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_vol_down').setEmoji('🔉').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_vol_up').setLabel(`${player.volume || 150}%`).setEmoji('🔊').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('music_queue').setLabel(`Hàng đợi (${player.queue.tracks.length})`).setEmoji('📜').setStyle(ButtonStyle.Secondary)
);
const row3 = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('music_launch_activity').setLabel('Mở trình phát').setEmoji('🚀').setStyle(ButtonStyle.Primary),
new ButtonBuilder().setCustomId('music_stop').setLabel('Dừng').setEmoji('⏹️').setStyle(ButtonStyle.Danger)
);
const container = new ContainerBuilder()
.setAccentColor(0x5865f2)
.addSectionComponents(headerSection)
.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
.addActionRowComponents(row1, row2, row3);
return { components: [container], flags: MessageFlags.IsComponentsV2 };
}
function syncPlayerToWeb(player) {
if (!player || !player.queue.current) return;
const track = player.queue.current;
const sourceName = (track.info.sourceName || '').toLowerCase();
const isYouTube = sourceName.includes('youtube');
sharedState.updateTrack(player.voiceChannelId, {
title: track.info.title,
author: track.info.author,
uri: track.info.uri,
identifier: track.info.identifier,
artworkUrl: track.info.artworkUrl,
duration: track.info.duration,
position: player.position || 0,
paused: player.paused,
isYouTube,
requesterName: track.requester?.username || 'Thành viên',
updatedAt: Date.now()
});
}
client.on('syncMusicUI', async (player) => {
syncPlayerToWeb(player);
const msg = playerMessages.get(player.voiceChannelId);
if (msg && player.queue.current) {
await msg.edit(buildModernPlayerV2(player)).catch(() => {});
}
});
function clearProgressUpdater(voiceChannelId) {
if (progressIntervals.has(voiceChannelId)) {
clearInterval(progressIntervals.get(voiceChannelId));
progressIntervals.delete(voiceChannelId);
}
}
client.lavalink.on('trackStart', async (player, track) => {
const voiceChannel = client.channels.cache.get(player.voiceChannelId);
if (!voiceChannel) return;
const listeners = voiceChannel.members.filter((m) => !m.user.bot).size;
const isYouTube = (track.info.sourceName || '').toLowerCase().includes('youtube');
recordTrackPlay(
track.requester?.id,
{
title: track.info.title,
author: track.info.author,
uri: track.info.uri,
identifier: track.info.identifier,
artworkUrl: track.info.artworkUrl,
duration: track.info.duration,
isYouTube
},
listeners
);
syncPlayerToWeb(player);
clearProgressUpdater(player.voiceChannelId);
try {
const oldMsg = playerMessages.get(player.voiceChannelId);
if (oldMsg) await oldMsg.delete().catch(() => {});
let sentMsg;
try {
  sentMsg = await voiceChannel.send(buildModernPlayerV2(player));
} catch (v2Err) {
  console.error('Lỗi Components V2, chuyển sang Embed:', v2Err.message);
  const fallbackEmbed = new EmbedBuilder()
    .setColor('#5865F2')
    .setTitle(track.info.title)
    .setURL(track.info.uri)
    .setDescription(`👤 **${track.info.author}** • ⏱ \`${formatDuration(track.info.duration)}\``);
  sentMsg = await voiceChannel.send({ embeds: [fallbackEmbed] });
}
playerMessages.set(player.voiceChannelId, sentMsg);
const interval = setInterval(async () => {
const activePlayer = client.lavalink.getPlayer(player.guildId);
if (!activePlayer || !activePlayer.queue.current || activePlayer.voiceChannelId !== player.voiceChannelId) {
return clearProgressUpdater(player.voiceChannelId);
}
if (!activePlayer.paused) {
await sentMsg.edit(buildModernPlayerV2(activePlayer)).catch(() => clearProgressUpdater(player.voiceChannelId));
}
}, 5000);
progressIntervals.set(player.voiceChannelId, interval);
} catch (err) {
console.error('❌ Lỗi gửi thẻ trình phát:', err);
}
});
client.lavalink.on('trackError', async (player, track, payload) => {
  console.error('❌ Lỗi phát audio:', payload?.exception?.message || payload);
  const vc = client.channels.cache.get(player.voiceChannelId);
  if (vc) vc.send('⚠ Không phát được luồng âm thanh bài này (' + (payload?.exception?.message || 'Nguồn bị chặn') + ').').catch(() => {});
});
client.lavalink.on('queueEnd', async (player) => {
// Hỗ trợ chế độ Radio (Autoplay) từ Web Activity
if (sharedState.radioRooms.has(player.voiceChannelId) && player.queue.previous.length > 0) {
const lastTrack = player.queue.previous[0];
const res = await player.search({ query: `ytsearch:${lastTrack.info.author} ${lastTrack.info.title} mix` }, lastTrack.requester);
const next = res?.tracks?.find((t) => t.info.identifier !== lastTrack.info.identifier);
if (next) {
await player.queue.add(next);
return player.play();
}
}
clearProgressUpdater(player.voiceChannelId);
sharedState.updateTrack(player.voiceChannelId, null);
const oldMsg = playerMessages.get(player.voiceChannelId);
if (oldMsg) {
await oldMsg.delete().catch(() => {});
playerMessages.delete(player.voiceChannelId);
}
await player.destroy();
});
// ==========================================
// HỆ THỐNG ĐẾM THỜI GIAN VOICE & 5 ROLE TỰ ĐỘNG
// ==========================================
async function updateVoiceRoleForMember(member, totalSeconds) {
try {
const targetRole = getTargetVoiceRole(totalSeconds);
const allRoleIds = VOICE_ROLES.map((r) => r.roleId);
const rolesToRemove = allRoleIds.filter((id) => id !== targetRole.roleId && member.roles.cache.has(id));
if (rolesToRemove.length > 0) {
await member.roles.remove(rolesToRemove).catch(() => {});
}
if (!member.roles.cache.has(targetRole.roleId)) {
await member.roles.add(targetRole.roleId).catch(() => {});
}
if (!db.voiceStats[member.id]) db.voiceStats[member.id] = { totalSeconds: 0, currentRoleId: '' };
db.voiceStats[member.id].currentRoleId = targetRole.roleId;
} catch (e) {
console.error('Lỗi cập nhật role voice:', e);
}
}
setInterval(async () => {
let changed = false;
for (const guild of client.guilds.cache.values()) {
for (const channelId of Object.keys(db.activeRooms)) {
const ch = guild.channels.cache.get(channelId);
if (!ch) continue;
const humans = ch.members.filter((m) => !m.user.bot);
for (const member of humans.values()) {
if (!db.voiceStats[member.id]) {
db.voiceStats[member.id] = { totalSeconds: 0, currentRoleId: '' };
}
db.voiceStats[member.id].totalSeconds += 60;
changed = true;
await updateVoiceRoleForMember(member, db.voiceStats[member.id].totalSeconds);
}
}
}
if (changed) saveDB();
}, 60 * 1000);
// ==========================================
// KHỞI ĐỘNG & CHỐNG MẤT PHÒNG KHI RESTART
// ==========================================
client.once(Events.ClientReady, async () => {
  console.log(`✅ Bot Room đã online: ${client.user.tag}`);
await client.lavalink.init({ id: client.user.id, username: client.user.username });
startWebServer(client);
// Đăng ký 4 lệnh Slash: /setup, /voice, /join, /topvoice
const commands = [
new SlashCommandBuilder()
.setName('setup-room')
.setDescription('Tự động tạo Category và kênh gốc Bấm để tạo phòng')
.setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
new SlashCommandBuilder()
.setName('voice')
.setDescription('Gọi lại bảng điều khiển phòng thoại hiện tại'),
new SlashCommandBuilder()
.setName('join')
.setDescription('Nhập mã PIN 4 số để vào phòng đang khóa')
.addStringOption((opt) => opt.setName('pin').setDescription('Mã PIN 4 số').setRequired(true)),
new SlashCommandBuilder()
.setName('topvoice')
.setDescription('Xem bảng xếp hạng thời gian treo phòng thoại')
];
for (const guild of client.guilds.cache.values()) {
  for (const c of commands) {
    await guild.commands.create(c).catch(() => {});
  }
}
async function cleanEmptyRooms() {
  for (const [id, data] of Object.entries(db.activeRooms)) {
    const ch = client.channels.cache.get(id);
    if (!ch) { delete db.activeRooms[id]; continue; }
    if (ch.members.filter((m) => !m.user.bot).size === 0) {
      const p = client.lavalink.getPlayer(ch.guild.id);
      if (p && p.voiceChannelId === id) await p.destroy().catch(() => {});
      const denyEveryone = ch.permissionOverwrites.cache.get(ch.guild.id)?.deny;
      db.userRoomPrefs[data.ownerId] = {
        ...(db.userRoomPrefs[data.ownerId] || {}),
        name: ch.name,
        limit: ch.userLimit,
        bitrate: ch.bitrate,
        region: ch.rtcRegion,
        locked: denyEveryone?.has(PermissionsBitField.Flags.Connect) || false,
        hidden: denyEveryone?.has(PermissionsBitField.Flags.ViewChannel) || false,
        pin: data.pin || ''
      };
      if (data.textChannelId) {
        const txt = ch.guild.channels.cache.get(data.textChannelId);
        if (txt) await txt.delete().catch(() => {});
      }
      await ch.delete().catch(() => {});
      delete db.activeRooms[id];
      saveDB();
    }
  }
}
await cleanEmptyRooms();
setInterval(cleanEmptyRooms, 15000);
  });
// ==========================================
// XỬ LÝ VÀO / RỜI PHÒNG (JOIN-TO-CREATE + RANDOM CHÀO)
// ==========================================
client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
const member = newState.member || oldState.member;
if (!member || member.user.bot) return;
const guild = member.guild;
const createChannelId = db.config.createChannelId || process.env.CREATE_CHANNEL_ID;
// 1. Bấm vào kênh gốc để tạo phòng mới
if (newState.channelId && newState.channelId === createChannelId) {
const now = Date.now();
if (now - (createCooldowns.get(member.id) || 0) < 10000) {
return member.voice.disconnect().catch(() => {});
}
createCooldowns.set(member.id, now);
if (Object.keys(db.activeRooms).length >= (db.config.maxRooms || 25)) {
return member.voice.disconnect().catch(() => {});
}
try {
const parentCategory = newState.channel.parent;
const pref = db.userRoomPrefs[member.id] || {};
    // Kiểm tra nếu chủ phòng đã có phòng cũ đang ẩn -> Hiện lại phòng cũ thay vì tạo mới
    if (pref.lastRoomId) {
      const existingRoom = guild.channels.cache.get(pref.lastRoomId);
      if (existingRoom && db.activeRooms[existingRoom.id]?.isHiddenSleeping) {
        const roomData = db.activeRooms[existingRoom.id];
        roomData.isHiddenSleeping = false;
        roomData.ownerId = member.id;

        // Khôi phục quyền hiển thị cho phòng cũ
        await existingRoom.permissionOverwrites.set(
          roomData.savedOverwrites || [
            {
              id: guild.id,
              allow: pref.hidden ? [] : [PermissionsBitField.Flags.ViewChannel],
              deny: [
                ...(pref.hidden ? [PermissionsBitField.Flags.ViewChannel] : []),
                ...(pref.locked ? [PermissionsBitField.Flags.Connect] : [])
              ]
            },
            {
              id: member.id,
              allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.Connect,
                PermissionsBitField.Flags.Speak,
                PermissionsBitField.Flags.ManageChannels,
                PermissionsBitField.Flags.MoveMembers
              ]
            }
          ]
        );

        saveDB();
        await member.voice.setChannel(existingRoom);
        await existingRoom.send({
          content: `✨ Chào mừng <@${member.id}> quay lại! Phòng cũ của bạn đã được mở lại nguyên vẹn.`,
          ...buildRoomControlPanel(existingRoom.id)
        });
        return;
      }
    }
const roomIndex = Object.keys(db.activeRooms).length + 1;
const defaultName = pref.name || `🍵・Phòng #${roomIndex} | ${member.displayName}`;
const overwrites = [
{
id: guild.id,
allow: pref.hidden ? [] : [PermissionsBitField.Flags.ViewChannel],
deny: [
...(pref.hidden ? [PermissionsBitField.Flags.ViewChannel] : []),
...(pref.locked ? [PermissionsBitField.Flags.Connect] : [])
]
},
{
id: member.id,
allow: [
PermissionsBitField.Flags.ViewChannel,
PermissionsBitField.Flags.Connect,
PermissionsBitField.Flags.Speak,
PermissionsBitField.Flags.ManageChannels,
PermissionsBitField.Flags.MoveMembers
]
}
];
// Áp dụng danh sách tin cậy & danh sách chặn vĩnh viễn của chủ phòng
for (const trustedId of pref.trustList || []) {
overwrites.push({ id: trustedId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.Connect] });
}
for (const bannedId of pref.banList || []) {
overwrites.push({ id: bannedId, deny: [PermissionsBitField.Flags.Connect] });
}
const createdChannel = await guild.channels.create({
name: defaultName,
type: ChannelType.GuildVoice,
parent: parentCategory ? parentCategory.id : null,
userLimit: pref.limit || 0,
bitrate: pref.bitrate || 64000,
rtcRegion: pref.region || null,
permissionOverwrites: overwrites
});
db.activeRooms[createdChannel.id] = {
ownerId: member.id,
coOwners: [],
pin: '',
textChannelId: '',
bio: '',
rejectCounts: {},
tempBlockedUntil: {}
};
db.userRoomPrefs[member.id] = { ...(db.userRoomPrefs[member.id] || {}), lastRoomId: createdChannel.id };
saveDB();
await member.voice.setChannel(createdChannel);
await createdChannel.send(buildRoomControlPanel(createdChannel.id));
// Cấp role Listener ngay nếu là lần đầu vào voice
const stats = db.voiceStats[member.id] || { totalSeconds: 0 };
await updateVoiceRoleForMember(member, stats.totalSeconds);
} catch (err) {
console.error('❌ Lỗi tạo phòng:', err);
}
return;
}
// 2. Thành viên tham gia vào một phòng tạm thời đang mở
if (newState.channelId && oldState.channelId !== newState.channelId && db.activeRooms[newState.channelId]) {
const room = db.activeRooms[newState.channelId];
const ch = newState.channel;
// Kiểm tra chống phá phòng (bị kick 2 lần khóa 1 tiếng)
const blockedUntil = room.tempBlockedUntil?.[member.id] || 0;
if (Date.now() < blockedUntil && member.id !== room.ownerId) {
return member.voice.disconnect().catch(() => {});
}
// Gửi thông báo chào ngẫu nhiên kèm nút [Chặn người này]
if (member.id !== room.ownerId) {
const joinText = getRandomLine(JOIN_MESSAGES, `<@${member.id}>`);
const blockBtn = new ActionRowBuilder().addComponents(
new ButtonBuilder()
.setCustomId(`quick_block_${member.id}`)
.setLabel('Chặn người này')
.setEmoji('🚫')
.setStyle(ButtonStyle.Danger)
);
await ch.send({ content: joinText, components: [blockBtn] }).catch(() => {});
}
// Cấp quyền xem kênh chat văn bản tạm thời nếu phòng đang bật
if (room.textChannelId) {
const txtCh = guild.channels.cache.get(room.textChannelId);
if (txtCh) await txtCh.permissionOverwrites.edit(member.id, { ViewChannel: true, SendMessages: true }).catch(() => {});
}
}
// 3. Thành viên rời khỏi phòng tạm thời
if (oldState.channelId && oldState.channelId !== newState.channelId && db.activeRooms[oldState.channelId]) {
const leftChannel = oldState.channel;
const room = db.activeRooms[oldState.channelId];
if (!leftChannel || !room) return;
// Gỡ quyền xem kênh chat văn bản tạm thời
if (room.textChannelId) {
const txtCh = guild.channels.cache.get(room.textChannelId);
if (txtCh) await txtCh.permissionOverwrites.delete(member.id).catch(() => {});
}
const humans = leftChannel.members.filter((m) => !m.user.bot);
// Nếu phòng trống hoàn toàn -> Giải tán phòng & dọn dẹp
const ap=client.lavalink.getPlayer(guild.id); if (humans.size === 0 && !(ap && ap.voiceChannelId === leftChannel.id && (ap.playing || ap.paused))) {
try {
const player = client.lavalink.getPlayer(guild.id);
if (player && player.voiceChannelId === leftChannel.id) {
clearProgressUpdater(leftChannel.id);
sharedState.updateTrack(leftChannel.id, null);
playerMessages.delete(leftChannel.id);
await player.destroy();
}
      const everyonePerms = leftChannel.permissionOverwrites.cache.get(guild.id);
      const isLocked = everyonePerms?.deny.has(PermissionsBitField.Flags.Connect) || false;
      const isHidden = everyonePerms?.deny.has(PermissionsBitField.Flags.ViewChannel) || false;

      db.userRoomPrefs[room.ownerId] = {
        ...(db.userRoomPrefs[room.ownerId] || {}),
        name: leftChannel.name,
        limit: leftChannel.userLimit,
        bitrate: leftChannel.bitrate,
        region: leftChannel.rtcRegion,
        locked: isLocked,
        hidden: isHidden,
        pin: room.pin || ''
      };
if (room.textChannelId) {
  const txtCh = guild.channels.cache.get(room.textChannelId);
  if (txtCh) await txtCh.delete().catch(() => {});
}
delete db.activeRooms[leftChannel.id];
saveDB();
await leftChannel.delete().catch(() => {});
} catch (e) {
console.error('Lỗi xóa phòng trống:', e);
}
return;
}
// Nếu vẫn còn người trong phòng -> Gửi câu tạm biệt ngẫu nhiên
const leaveText = getRandomLine(LEAVE_MESSAGES, `<@${member.id}>`);
await leftChannel.send({ content: leaveText }).catch(() => {});
// Nếu chủ phòng thoát ra -> Tự động chuyển quyền cho người còn lại đầu tiên
if (false && member.id === room.ownerId) {
const nextOwner = humans.first();
if (nextOwner) {
room.ownerId = nextOwner.id;
saveDB();
await leftChannel.permissionOverwrites.edit(nextOwner.id, {
ViewChannel: true,
Connect: true,
ManageChannels: true,
MoveMembers: true
}).catch(() => {});
await leftChannel.send({
          content: `👑 Chủ phòng cũ đã rời đi, quyền chủ phòng tự động chuyển cho <@${nextOwner.id}>!`,
...buildRoomControlPanel(leftChannel.id)
}).catch(() => {});
}
}
}
});
// ==========================================
// XỬ LÝ SLASH COMMANDS, NÚT BẤM, MENU, MODAL
// ==========================================
client.on(Events.InteractionCreate, async (interaction) => {
// --- 1. LỆNH SLASH ---
if (interaction.isChatInputCommand()) {
if (interaction.commandName === 'setup-room') {
await interaction.deferReply({ ephemeral: true });
const category = await interaction.guild.channels.create({
name: '🍵・PHÒNG THOẠI RIÊNG',
type: ChannelType.GuildCategory
});
const createCh = await interaction.guild.channels.create({
name: '🍵・Bấm để tạo phòng',
type: ChannelType.GuildVoice,
parent: category.id
});
db.config.categoryId = category.id;
db.config.createChannelId = createCh.id;
saveDB();
      return interaction.editReply(`✅ Đã thiết lập xong!\n• Category: **${category.name}**\n• Kênh tạo phòng: <#${createCh.id}>`);
}
if (interaction.commandName === 'voice') {
const vc = interaction.member.voice?.channel;
if (!vc || !db.activeRooms[vc.id]) {
return interaction.reply({ content: '❌ Bạn phải đang ở trong một phòng thoại tạm thời!', ephemeral: true });
}
return interaction.reply({ ...buildRoomControlPanel(vc.id), ephemeral: true });
}
if (interaction.commandName === 'join') {
const pinInput = interaction.options.getString('pin').trim();
const matchedEntry = Object.entries(db.activeRooms).find(([, data]) => data.pin && data.pin === pinInput);
if (!matchedEntry) {
return interaction.reply({ content: '❌ Mã PIN không chính xác hoặc phòng không tồn tại!', ephemeral: true });
}
const [targetChannelId] = matchedEntry;
const targetCh = interaction.guild.channels.cache.get(targetChannelId);
if (!targetCh) return interaction.reply({ content: '❌ Phòng này đã đóng.', ephemeral: true });
await targetCh.permissionOverwrites.edit(interaction.user.id, { ViewChannel: true, Connect: true });
if (interaction.member.voice?.channel) {
await interaction.member.voice.setChannel(targetCh).catch(() => {});
}
return interaction.reply({ content: `🔓 Đã mở quyền vào phòng <#${targetChannelId}>!`, ephemeral: true });
}
if (interaction.commandName === 'topvoice') {
const sorted = Object.entries(db.voiceStats)
.sort(([, a], [, b]) => b.totalSeconds - a.totalSeconds)
.slice(0, 10);
if (!sorted.length) {
return interaction.reply({ content: '📊 Chưa có dữ liệu thời gian voice trong server.', ephemeral: true });
}
const lines = sorted.map(([uid, st], idx) => {
const hrs = (st.totalSeconds / 3600).toFixed(1);
const roleObj = getTargetVoiceRole(st.totalSeconds);
return `**#${idx + 1}** <@${uid}> — **${hrs} giờ** (${roleObj.name})`;
});
const embed = new EmbedBuilder()
.setColor('#d4b86a')
.setTitle('🏆 Bảng Xếp Hạng Treo Voice')
.setDescription(lines.join('\n'));
return interaction.reply({ embeds: [embed] });
}
}
const channel = interaction.channel;
// --- 2. NÚT BẤM ---
if (interaction.isButton()) {
// Nút chặn nhanh dưới tin nhắn chào khi có người vào phòng
if (interaction.customId.startsWith('quick_block_')) {
if (!channel || !isRoomManager(channel.id, interaction.user.id)) {
return interaction.reply({ content: '❌ Chỉ chủ phòng hoặc phó phòng mới bấm được nút này!', ephemeral: true });
}
const targetId = interaction.customId.replace('quick_block_', '');
await channel.permissionOverwrites.edit(targetId, { Connect: false });
const targetMember = await interaction.guild.members.fetch(targetId).catch(() => null);
if (targetMember && targetMember.voice?.channelId === channel.id) {
await targetMember.voice.disconnect().catch(() => {});
}
return interaction.reply({ content: `🚫 Đã chặn và đá <@${targetId}> khỏi phòng!`, ephemeral: true });
}
// Nút gõ cửa xin vào phòng (Knock)
if (interaction.customId === 'btn_knock_room') {
if (!channel || !db.activeRooms[channel.id]) return;
const room = db.activeRooms[channel.id];
const row = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId(`knock_accept_${interaction.user.id}`).setLabel('Chấp nhận').setStyle(ButtonStyle.Success),
new ButtonBuilder().setCustomId(`knock_deny_${interaction.user.id}`).setLabel('Từ chối').setStyle(ButtonStyle.Danger)
);
await channel.send({
content: `🚪 <@${room.ownerId}> ơi, <@${interaction.user.id}> đang gõ cửa xin vào phòng!`,
components: [row]
});
return interaction.reply({ content: '🚪 Đã gửi yêu cầu gõ cửa tới chủ phòng!', ephemeral: true });
}
if (interaction.customId.startsWith('knock_accept_') || interaction.customId.startsWith('knock_deny_')) {
if (!channel || !isRoomManager(channel.id, interaction.user.id)) {
return interaction.reply({ content: '❌ Chỉ chủ phòng/phó phòng mới được duyệt!', ephemeral: true });
}
const isAccept = interaction.customId.startsWith('knock_accept_');
const targetId = interaction.customId.split('_')[2];
if (isAccept) {
await channel.permissionOverwrites.edit(targetId, { ViewChannel: true, Connect: true });
return interaction.update({ content: `✅ Đã chấp nhận cho <@${targetId}> vào phòng!`, components: [] });
} else {
return interaction.update({ content: `❌ Đã từ chối yêu cầu của <@${targetId}>.`, components: [] });
}
}
// Nút tham gia phòng từ tin nhắn Tìm đồng đội (LFM)
if (interaction.customId.startsWith('lfm_join_')) {
const targetRoomId = interaction.customId.replace('lfm_join_', '');
const targetRoom = interaction.guild.channels.cache.get(targetRoomId);
if (!targetRoom) return interaction.reply({ content: '❌ Phòng này đã giải tán.', ephemeral: true });
await targetRoom.permissionOverwrites.edit(interaction.user.id, { ViewChannel: true, Connect: true });
if (interaction.member.voice?.channel) {
await interaction.member.voice.setChannel(targetRoom).catch(() => {});
}
return interaction.reply({ content: `🎮 Đã mở quyền tham gia <#${targetRoomId}>!`, ephemeral: true });
}
// Nút gộp phòng (Merge)
if (interaction.customId.startsWith('merge_accept_')) {
const sourceRoomId = interaction.customId.replace('merge_accept_', '');
const sourceRoom = interaction.guild.channels.cache.get(sourceRoomId);
if (!sourceRoom || !channel) return interaction.reply({ content: '❌ Phòng nguồn không còn tồn tại.', ephemeral: true });
if (!isRoomManager(channel.id, interaction.user.id)) {
return interaction.reply({ content: '❌ Chỉ chủ phòng đích mới được đồng ý gộp phòng!', ephemeral: true });
}
for (const m of sourceRoom.members.filter((x) => !x.user.bot).values()) {
await channel.permissionOverwrites.edit(m.id, { ViewChannel: true, Connect: true }).catch(() => {});
await m.voice.setChannel(channel).catch(() => {});
}
return interaction.update({ content: '🔗 Đã gộp toàn bộ thành viên sang phòng này!', components: [] });
}
// Nút Mở trình phát Activity ("Mở trình phát")
if (interaction.customId === 'music_launch_activity') {
if (!channel || interaction.member.voice?.channelId !== channel.id) {
return interaction.reply({ content: '❌ Bạn phải đang ở trong phòng thoại này để mở trình phát!', ephemeral: true });
}
return interaction.launchActivity();
}
// Nút mở Modal phát nhạc YouTube / Spotify
if (interaction.customId === 'btn_open_music_modal' || interaction.customId === 'music_add') {
if (!channel || interaction.member.voice?.channelId !== channel.id) {
return interaction.reply({ content: '❌ Bạn phải ở trong phòng thoại này để phát nhạc!', ephemeral: true });
}
const modal = new ModalBuilder().setCustomId('modal_play_music').setTitle('Phát nhạc YouTube / Spotify');
modal.addComponents(
new ActionRowBuilder().addComponents(
new TextInputBuilder()
.setCustomId('music_query')
.setLabel('Dán link YouTube, Spotify hoặc nhập tên bài')
.setPlaceholder('VD: youtu.be... hoặc spotify.com...')
.setStyle(TextInputStyle.Short)
.setRequired(true)
)
);
return interaction.showModal(modal);
}
// Các nút điều khiển trình phát Components v2
const player = client.lavalink.getPlayer(interaction.guildId);
if (interaction.customId.startsWith('music_')) {
if (!player || !channel || player.voiceChannelId !== channel.id) {
return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', ephemeral: true });
}
if (interaction.customId === 'music_pause') {
if (player.paused) await player.resume();
else await player.pause();
syncPlayerToWeb(player);
return interaction.update(buildModernPlayerV2(player));
}
if (interaction.customId === 'music_skip') {
  await interaction.deferReply({ ephemeral: true });
  if (player.queue.tracks.length === 0) {
    return interaction.editReply("⏭️ Hiện không có bài tiếp theo để chuyển!");
  }
  await player.skip().catch(() => {});
  return interaction.editReply("⏭️ Đã qua bài tiếp theo!");
}
if (interaction.customId === 'music_prev') {
  await interaction.deferReply({ ephemeral: true });
  try {
    const prev = await player.queue.shiftPrevious();
    if (prev) {
      await player.play({ track: prev });
      return interaction.editReply("⏮️ Đã quay lại bài trước: **" + (prev.info?.title || "Bài trước") + "**");
    }
  } catch (e) {}
  await player.seek(0).catch(() => {});
  syncPlayerToWeb(player);
  return interaction.editReply("⏮️ Đã phát lại từ đầu bài!");
}
if (interaction.customId === 'music_rw_5m' || interaction.customId === 'music_fw_5m') {
  await interaction.deferUpdate();
  const delta = interaction.customId === 'music_fw_5m' ? 300000 : -300000;
  const dur = player.queue.current?.info?.duration || 0;
  const target = Math.max(0, Math.min(dur > 5000 ? dur - 5000 : dur, (player.position || 0) + delta));
  await player.seek(target).catch(() => {});
  syncPlayerToWeb(player);
  return interaction.editReply(buildModernPlayerV2(player));
}
if (interaction.customId === 'music_vol_down' || interaction.customId === 'music_vol_up') {
  const step = interaction.customId === 'music_vol_up' ? 20 : -20;
  const nextVol = Math.min(200, Math.max(10, (player.volume || 150) + step));
  await player.setVolume(nextVol); const g=Math.max(-0.25,Math.min(0.25,(nextVol-100)/400)); 
  return interaction.update(buildModernPlayerV2(player));
}
if (interaction.customId === 'music_loop') {
const nextMode = player.repeatMode === 'off' ? 'track' : player.repeatMode === 'track' ? 'queue' : 'off';
await player.setRepeatMode(nextMode);
return interaction.update(buildModernPlayerV2(player));
}
if (interaction.customId === 'music_queue') {
  const tracks = player.queue.tracks;
  if (!tracks.length) return interaction.reply({ content: '📜 Hàng đợi đang trống.', ephemeral: true });
  const list = tracks
    .slice(0, 10)
    .map((t, i) => `**${i + 1}.** [${t.info.title}](${t.info.uri}) (${formatDuration(t.info.duration)})`)
    .join('\n');
  return interaction.reply({ content: `📜 Hàng đợi (${tracks.length} bài):\n${list}`, ephemeral: true });
}
if (interaction.customId === 'music_stop') {
clearProgressUpdater(channel.id);
sharedState.updateTrack(channel.id, null);
playerMessages.delete(channel.id);
await player.destroy();
return interaction.update({
components: [
new ContainerBuilder()
.setAccentColor(0xed4245)
.addTextDisplayComponents(new TextDisplayBuilder().setContent('⏹️ Đã dừng phát nhạc.'))
],
flags: MessageFlags.IsComponentsV2
});
}
}
}
  // --- 3. XỬ LÝ MODAL ---
  if (interaction.isModalSubmit()) {
    if (interaction.customId === 'modal_play_music') {
      await interaction.deferReply({ ephemeral: true });
      const rawInput = interaction.fields.getTextInputValue('music_query').trim();
      try {
        let audioPlayer = client.lavalink.getPlayer(interaction.guildId);
        if (!audioPlayer) {
          audioPlayer = client.lavalink.createPlayer({
            guildId: interaction.guildId,
            voiceChannelId: channel.id,
            textChannelId: channel.id,
            selfDeaf: true,
            volume: 150
          });
        }
        if (!audioPlayer.connected) await audioPlayer.connect();

        const hasHttp = rawInput.startsWith('http://') || rawInput.startsWith('https://');
        const cleanUrl = hasHttp ? rawInput.split('&')[0].split('?si=')[0] : rawInput;
        if(hasHttp && /spotify\.(com|link)/i.test(cleanUrl)){const sp=await require("./spotify")(cleanUrl);if(sp.length){const r1=await audioPlayer.search({query:"ytsearch:"+sp[0]},interaction.user).catch(()=>null);if(r1?.tracks?.[0]){await audioPlayer.queue.add(r1.tracks[0]);if(!audioPlayer.playing&&!audioPlayer.paused)await audioPlayer.play();(async()=>{for(const t of sp.slice(1)){await new Promise(z=>setTimeout(z,800));const r=await audioPlayer.search({query:"ytsearch:"+t},interaction.user).catch(()=>null);if(r?.tracks?.[0])await audioPlayer.queue.add(r.tracks[0]);}})();return interaction.editReply(sp.length>1?"✅ Đang phát bài 1 và tự động nạp ngầm "+(sp.length-1)+" bài còn lại từ Spotify!":"✅ Đã thêm: **"+r1.tracks[0].info.title+"**");}}} let foundTrack = null;
        const candidates = hasHttp
          ? (/spotify\.(com|link)/i.test(cleanUrl) ? ["ytsearch:" + (((await (await fetch(cleanUrl)).text().catch(()=>"")).match(/<title>([^<]+)<\/title>/i)?.[1] || "").replace(/\s*[|-]\s*Spotify.*/i,"").trim() || cleanUrl)] : [cleanUrl])
          : ['ytmsearch:' + cleanUrl, 'ytsearch:' + cleanUrl, 'scsearch:' + cleanUrl];

        if (hasHttp && (cleanUrl.includes('youtu.be/') || cleanUrl.includes('https://youtube.com'))) {
          const idMatch = cleanUrl.match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([a-zA-Z0-9_-]{11})/);
            if (idMatch && idMatch[1]) {
            const videoId = idMatch[1];
            candidates.push('ytsearch:' + videoId, 'ytmsearch:' + videoId, 'scsearch:' + videoId);
          }
        }

        for (const item of candidates) {
          try {
            const ttMeta = await resolveTikTokDirect(item);
            const searchQ = ttMeta ? ttMeta.uri : item;
            const result = await audioPlayer.search({ query: searchQ }, interaction.user);
            if (!result || !result.tracks || !result.tracks.length) { lastTikTokDebug += `LavalinkLoadType:${result?.loadType || 'none'}(${result?.exception?.message || ''}); `; } if (result && result.tracks && result.tracks.length > 0) {
              if (ttMeta) {
                const tr = result.tracks[0];
                tr.info.title = ttMeta.title;
                tr.info.author = ttMeta.author;
                tr.info.artworkUrl = ttMeta.artworkUrl;
                tr.info.identifier = ttMeta.identifier;
                tr.info.uri = ttMeta.uri;
                tr.pluginInfo = { ...(tr.pluginInfo || {}), isTikTok: true, videoUrl: ttMeta.uri };
              }
              foundTrack = result;
              break;
            }
          } catch (err) {
            console.error('Search failed for ' + item + ':', err.message); lastTikTokDebug += `LavalinkErr:${err.message}; `;
          }
        }

        if (!foundTrack || !foundTrack.tracks || !foundTrack.tracks.length) {
          return interaction.editReply('❌ Không tìm thấy bài hát phù hợp!' + (lastTikTokDebug ? `\n⚠️ Chi tiết TikTok: \`${lastTikTokDebug}\`` : ''));
        }

        if (foundTrack.loadType === 'playlist') {
          const list = foundTrack.tracks.slice(0, 100);
          await audioPlayer.queue.add(list[0]);
          if (!audioPlayer.playing && !audioPlayer.paused) await audioPlayer.play();
          if (list.length > 1) {
            (async () => {
              for (const tr of list.slice(1)) {
                await new Promise(z => setTimeout(z, 800));
                await audioPlayer.queue.add(tr).catch(() => {});
              }
            })();
          }
          return interaction.editReply("✅ Đang phát bài 1 và tự động nạp ngầm **" + (list.length - 1) + "** bài còn lại từ playlist **" + (foundTrack.playlist?.name || "Danh sách phát") + "**!");
        } else {
          await audioPlayer.queue.add(foundTrack.tracks[0]);
          if (!audioPlayer.playing && !audioPlayer.paused) await audioPlayer.play();
          return interaction.editReply('✅ Đã thêm: **' + foundTrack.tracks[0].info.title + '**');
        }
      } catch (err) {
        return interaction.editReply('❌ Lỗi kết nối Lavalink, hãy kiểm tra lại cấu hình.');
      }
    }
if (!channel || !db.activeRooms[channel.id] || !isRoomManager(channel.id, interaction.user.id)) return;
const room = db.activeRooms[channel.id];
if (interaction.customId === 'modal_rename') {
  const newName = interaction.fields.getTextInputValue('input_name').trim();
  if (containsBadWord(newName)) {
    return interaction.reply({ content: '🚫 Tên phòng chứa từ ngữ hoặc liên kết bị cấm!', ephemeral: true });
  }
  await channel.setName(newName);
  db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), name: newName };
saveDB();
  return interaction.reply({ content: `✅ Đã đổi tên phòng thành: **${newName}**`, ephemeral: true });
}
if (interaction.customId === 'modal_limit') {
  const num = parseInt(interaction.fields.getTextInputValue('input_limit'), 10);
  if (isNaN(num) || num < 0 || num > 99) {
    return interaction.reply({ content: '❌ Nhập số từ 0 đến 99.', ephemeral: true });
  }
  await channel.setUserLimit(num);
  db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), limit: num };
saveDB();
  return interaction.reply({ content: `✅ Giới hạn người: **${num === 0 ? 'Không giới hạn' : num + ' người'}**`, ephemeral: true });
}
if (interaction.customId === 'modal_status') {
  const st = interaction.fields.getTextInputValue('input_status') || '';
  await client.rest.put(`/channels/${channel.id}/voice-status`, { body: { status: st } });
  return interaction.reply({ content: st ? `✅ Đã đổi trạng thái: **${st}**` : '✅ Đã xóa trạng thái.', ephemeral: true });
}
if (interaction.customId === 'modal_pin') {
  const pin = interaction.fields.getTextInputValue('input_pin').trim();
  if (pin && !/^\d{4}$/.test(pin)) {
    return interaction.reply({ content: '❌ Mã PIN phải gồm đúng 4 chữ số (VD: 1234) hoặc để trống để tắt.', ephemeral: true });
  }
  room.pin = pin;
  saveDB();
  return interaction.reply({ content: pin ? `🔑 Đã đặt mã PIN phòng: ${pin}` : '🔓 Đã xóa mã PIN phòng.', ephemeral: true });
}
if (interaction.customId === 'modal_bio') {
  const bio = interaction.fields.getTextInputValue('input_bio').trim();
  room.bio = bio;
  saveDB();
  const pinMsg = await channel.send(`📌 **Nội quy / Ghi chú phòng:** ${bio}`);
  await pinMsg.pin().catch(() => {});
  return interaction.reply({ content: '📌 Đã ghim ghi chú lên đầu phòng!', ephemeral: true });
}
if (interaction.customId === 'modal_poll') {
  const q = interaction.fields.getTextInputValue('poll_q').trim();
  const opts = interaction.fields
    .getTextInputValue('poll_opts')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);
  const emojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
  const desc = opts.map((o, i) => `${emojis[i]} ${o}`).join('\n');
  const pollMsg = await channel.send({
    embeds: [new EmbedBuilder().setColor('#5865F2').setTitle(`📊 Bình chọn: ${q}`).setDescription(desc)]
  });
  for (let i = 0; i < opts.length; i++) await pollMsg.react(emojis[i]).catch(() => {});
  return interaction.reply({ content: '📊 Đã tạo bình chọn!', ephemeral: true });
}
if (interaction.customId === 'modal_lfm') {
  const note = interaction.fields.getTextInputValue('lfm_note').trim();
  const lfmChannelId = process.env.LFM_CHANNEL_ID;
  const lfmCh = lfmChannelId ? interaction.guild.channels.cache.get(lfmChannelId) : null;
  if (!lfmCh) {
    return interaction.reply({ content: '❌ Admin chưa cấu hình LFM_CHANNEL_ID trong .env.', ephemeral: true });
  }
  const btn = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lfm_join_${channel.id}`).setLabel('Tham gia phòng ngay').setEmoji('🎮').setStyle(ButtonStyle.Success)
  );
  await lfmCh.send({
    content: `📣 <@${interaction.user.id}> đang tìm đồng đội tại **${channel.name}** (${channel.members.size} người): **${note}**`,
    components: [btn]
  });
  return interaction.reply({ content: `📣 Đã đăng thông báo tìm đồng đội sang <#${lfmCh.id}>!`, ephemeral: true });
}
}

// --- 4. XỬ LÝ MENU THẢ XUỐNG ---
if (interaction.isStringSelectMenu()) {
  if (!channel || !db.activeRooms[channel.id]) return;
  const room = db.activeRooms[channel.id];
  const choice = interaction.values[0];
  if (choice === 'claim') {
    if (interaction.member.voice?.channelId !== channel.id) {
      return interaction.reply({ content: '❌ Bạn phải ở trong phòng này mới nhận quyền được!', ephemeral: true });
    }
if (channel.members.has(room.ownerId)) {
  return interaction.reply({ content: `❌ Chủ phòng (<@${room.ownerId}>) vẫn đang ở trong phòng!`, ephemeral: true });
}
room.ownerId = interaction.user.id;
saveDB();
await channel.permissionOverwrites.edit(interaction.user.id, {
  ViewChannel: true,
  Connect: true,
  ManageChannels: true,
  MoveMembers: true
});
await interaction.message.edit(buildRoomControlPanel(channel.id));
return interaction.reply({ content: '👑 Bạn đã nhận quyền chủ phòng!', ephemeral: true });
}
if (!isRoomManager(channel.id, interaction.user.id)) {
return interaction.reply({ content: '❌ Chỉ chủ phòng hoặc phó phòng mới được chỉnh cài đặt này!', ephemeral: true });
}
// Menu Cài đặt kênh
if (interaction.customId === 'vm_settings') {
if (choice === 'rename') {
const m = new ModalBuilder().setCustomId('modal_rename').setTitle('Đổi tên phòng');
m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('input_name').setLabel('Tên phòng mới').setStyle(TextInputStyle.Short).setRequired(true)));
return interaction.showModal(m);
}
if (choice === 'prefix') {
    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('sub_prefix')
        .setPlaceholder('Chọn icon đầu tên phòng')
        .addOptions([
          { label: '🍵・Trà chiều', value: '🍵・' },
          { label: '🎮・Gaming', value: '🎮・' },
          { label: '🎵・Nghe nhạc', value: '🎵・' },
          { label: '💤・Treo máy / Ngủ', value: '💤・' },
          { label: '📚・Học bài', value: '📚・' }
        ])
    );
    return interaction.reply({ content: '✨ Chọn icon tiền tố:', components: [row], ephemeral: true });
  }
  if (choice === 'limit') {
    const m = new ModalBuilder().setCustomId('modal_limit').setTitle('Đổi giới hạn người');
    m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('input_limit').setLabel('Số người (0-99)').setStyle(TextInputStyle.Short).setRequired(true)));
    return interaction.showModal(m);
  }
  if (choice === 'preset') {
    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('sub_preset')
        .setPlaceholder('Chọn mẫu phòng tạo sẵn')
        .addOptions([
          { label: '🎮 Phòng Gaming (5 người, khóa, 96kbps)', value: 'gaming' },
          { label: '🎧 Phòng Chill / Nhạc (Không giới hạn, mở)', value: 'chill' },
          { label: '🤫 Phòng Tâm sự 1-1 (2 người, ẩn phòng)', value: 'duo' },
          { label: '📚 Phòng Học bài / Tập trung', value: 'study' }
        ])
    );
    return interaction.reply({ content: '🎨 Chọn mẫu phòng:', components: [row], ephemeral: true });
  }
  if (choice === 'status') {
    const m = new ModalBuilder().setCustomId('modal_status').setTitle('Đổi trạng thái kênh');
    m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('input_status').setLabel('Trạng thái').setStyle(TextInputStyle.Short).setRequired(false)));
    return interaction.showModal(m);
  }
  if (choice === 'game') {
    const act = interaction.member.presence?.activities?.find((a) => a.type === 0);
    if (!act) return interaction.reply({ content: '❌ Không phát hiện game bạn đang chơi.', ephemeral: true });
    const gameName = `🎮・${act.name}`;
    await channel.setName(gameName);
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), name: gameName };
    saveDB();
    return interaction.reply({ content: `✅ Đã đổi tên phòng thành **${gameName}**`, ephemeral: true });
  }
  if (choice === 'bitrate') {
    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('sub_bitrate').setPlaceholder('Chọn Bitrate').addOptions([
        { label: '64 kbps', value: '64000' },
        { label: '80 kbps', value: '80000' },
        { label: '96 kbps', value: '96000' }
      ])
    );
    return interaction.reply({ content: '🔊 Chọn tốc độ bit:', components: [row], ephemeral: true });
  }
  if (choice === 'region') {
    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('sub_region').setPlaceholder('Chọn vùng').addOptions([
        { label: 'Tự động', value: 'auto' },
        { label: 'Singapore', value: 'singapore' },
        { label: 'Hong Kong', value: 'hongkong' },
        { label: 'Japan', value: 'japan' }
      ])
    );
    return interaction.reply({ content: '📍 Chọn vùng thoại:', components: [row], ephemeral: true });
  }
  if (choice === 'nsfw') {
    await channel.setNSFW(!channel.nsfw);
    return interaction.reply({ content: `🔞 Đã **${channel.nsfw ? 'BẬT' : 'TẮT'}** NSFW.`, ephemeral: true });
  }
  if (choice === 'textchat') {
    if (room.textChannelId && interaction.guild.channels.cache.has(room.textChannelId)) {
      return interaction.reply({ content: `📝 Phòng đã có kênh chat riêng: <#${room.textChannelId}>`, ephemeral: true });
    }
    const overwrites = [{ id: interaction.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] }];
    for (const m of channel.members.filter((x) => !x.user.bot).values()) {
      overwrites.push({ id: m.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages] });
    }
    const txtCh = await interaction.guild.channels.create({
      name: `💬・chat-${interaction.user.username}`,
      type: ChannelType.GuildText,
      parent: channel.parentId,
      permissionOverwrites: overwrites
    });
    room.textChannelId = txtCh.id;
    saveDB();
    return interaction.reply({ content: `📝 Đã tạo kênh chat riêng <#${txtCh.id}> (tự xóa khi phòng giải tán)!`, ephemeral: true });
  }
  if (choice === 'lfm') {
    const m = new ModalBuilder().setCustomId('modal_lfm').setTitle('Tìm đồng đội (LFM)');
    m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('lfm_note').setLabel('Nội dung rủ rê (VD: Thiếu 2 slot LQ)').setStyle(TextInputStyle.Short).setRequired(true)));
    return interaction.showModal(m);
  }
  if (choice === 'bio') {
    const m = new ModalBuilder().setCustomId('modal_bio').setTitle('Ghim ghi chú / Nội quy phòng');
    m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('input_bio').setLabel('Nội dung ghi chú').setStyle(TextInputStyle.Paragraph).setRequired(true)));
    return interaction.showModal(m);
  }
  if (choice === 'poll') {
    const m = new ModalBuilder().setCustomId('modal_poll').setTitle('Tạo bình chọn nhanh');
    m.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('poll_q').setLabel('Câu hỏi bình chọn').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('poll_opts').setLabel('Các lựa chọn (cách nhau bằng dấu | )').setPlaceholder('VD: Chơi Liên Quân | Chơi Valorant | Nghe nhạc').setStyle(TextInputStyle.Short).setRequired(true))
    );
    return interaction.showModal(m);
  }
  if (choice === 'save_pref') {
    const everyonePerms = channel.permissionOverwrites.cache.get(interaction.guild.id);
    db.userRoomPrefs[room.ownerId] = {
      ...(db.userRoomPrefs[room.ownerId] || {}),
      name: channel.name,
      limit: channel.userLimit,
      bitrate: channel.bitrate,
      region: channel.rtcRegion,
      locked: everyonePerms?.deny.has(PermissionsBitField.Flags.Connect) || false,
      hidden: everyonePerms?.deny.has(PermissionsBitField.Flags.ViewChannel) || false
    };
    saveDB();
    return interaction.reply({ content: '💾 Đã lưu cấu hình phòng này làm mặc định cho các lần tạo sau của bạn!', ephemeral: true });
  }
  if (choice === 'load_pref') {
    const pref = db.userRoomPrefs[room.ownerId];
    if (!pref) return interaction.reply({ content: '❌ Bạn chưa lưu cấu hình cá nhân nào.', ephemeral: true });
    if (pref.name) await channel.setName(pref.name).catch(() => {});
    if (typeof pref.limit === 'number') await channel.setUserLimit(pref.limit).catch(() => {});
    if (pref.bitrate) await channel.setBitrate(pref.bitrate).catch(() => {});
    return interaction.reply({ content: '📂 Đã tải và áp dụng lại cài đặt cá nhân của bạn!', ephemeral: true });
  }
}
// Menu Quyền kênh
if (interaction.customId === 'vm_permissions') {
  if (choice === 'lock') {
    await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: false });
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), locked: true };
    saveDB();
    return interaction.reply({ content: '🔒 Đã khóa phòng.', ephemeral: true });
  }
  if (choice === 'unlock') {
    await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: true });
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), locked: false };
    saveDB();
    return interaction.reply({ content: '🔓 Đã mở khóa phòng.', ephemeral: true });
  }
  if (choice === 'hide') {
    await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false });
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), hidden: true };
    saveDB();
    return interaction.reply({ content: '👻 Đã ẩn phòng.', ephemeral: true });
  }
  if (choice === 'unhide') {
    await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: true });
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), hidden: false };
    saveDB();
    return interaction.reply({ content: '👁️ Đã hiện phòng.', ephemeral: true });
  }
  if (choice === 'set_pin') {
    const m = new ModalBuilder().setCustomId('modal_pin').setTitle('Đặt mã PIN 4 số');
    m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('input_pin').setLabel('Nhập 4 chữ số (để trống để xóa PIN)').setStyle(TextInputStyle.Short).setRequired(false)));
    return interaction.showModal(m);
  }
  if (['permit_user', 'reject_user', 'invite_user', 'mute_member', 'co_owner', 'trust_ban', 'transfer'].includes(choice)) {
    return interaction.reply({
      content: '👤 Chọn thành viên để áp dụng:',
      components: [new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId(`act_${choice}`).setPlaceholder('Chọn thành viên'))],
      ephemeral: true
    });
  }
  if (choice === 'role_perm') {
    return interaction.reply({
      content: '🎭 Chọn Role để bật/tắt quyền vào phòng:',
      components: [new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('act_role_perm').setPlaceholder('Chọn Role'))],
      ephemeral: true
    });
  }
  if (choice === 'merge_room') {
    const otherRooms = Object.entries(db.activeRooms)
      .filter(([id]) => id !== channel.id && interaction.guild.channels.cache.has(id))
      .map(([id]) => {
        const ch = interaction.guild.channels.cache.get(id);
        return { label: ch.name, value: id };
      });
    if (!otherRooms.length) return interaction.reply({ content: '❌ Hiện không có phòng tạm thời nào khác để gộp.', ephemeral: true });
    return interaction.reply({
content: '🔗 Chọn phòng bạn muốn mời gộp chung:',
components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('sub_merge').setPlaceholder('Chọn phòng').addOptions(otherRooms))],
ephemeral: true
});
}
}
  // Các Sub-menu
  if (interaction.customId === 'sub_prefix') {
    const cleanName = channel.name.replace(/^(🍵・|🎮・|🎵・|💤・|📚・)/, '').trim();
    const newName = choice + cleanName;
    await channel.setName(newName);
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), name: newName };
    saveDB();
    return interaction.update({ content: '✅ Đã đổi tên thành **' + newName + '**', components: new Array() });
  }
  if (interaction.customId === 'sub_preset') {
    const updatedPref = { ...(db.userRoomPrefs[room.ownerId] || {}) };
    if (choice === 'gaming') {
      const n = '🎮・Gaming | ' + interaction.user.displayName;
      await channel.setName(n);
      await channel.setUserLimit(5);
      await channel.setBitrate(96000);
      await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: false });
      Object.assign(updatedPref, { name: n, limit: 5, bitrate: 96000, locked: true });
    } else if (choice === 'chill') {
      const n = '🎧・Chill & Nhạc | ' + interaction.user.displayName;
      await channel.setName(n);
      await channel.setUserLimit(0);
      await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: true });
      Object.assign(updatedPref, { name: n, limit: 0, locked: false });
    } else if (choice === 'duo') {
      const n = '🤫・Tâm sự 1-1';
      await channel.setName(n);
      await channel.setUserLimit(2);
      await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false });
      Object.assign(updatedPref, { name: n, limit: 2, hidden: true });
    } else if (choice === 'study') {
      const n = '📚・Học bài tập trung';
      await channel.setName(n);
      await channel.setUserLimit(10);
      Object.assign(updatedPref, { name: n, limit: 10 });
    }
    db.userRoomPrefs[room.ownerId] = updatedPref;
    saveDB();
    return interaction.update({ content: '🎨 Đã áp dụng mẫu phòng thành công!', components: new Array() });
  }
  if (interaction.customId === 'sub_bitrate') {
    const br = Number(choice);
    await channel.setBitrate(br);
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), bitrate: br };
    saveDB();
    return interaction.update({ content: '✅ Đã chỉnh Bitrate thành **' + (br / 1000) + ' kbps**.', components: new Array() });
  }
  if (interaction.customId === 'sub_region') {
    const reg = choice === 'auto' ? null : choice;
    await channel.setRTCRegion(reg);
    db.userRoomPrefs[room.ownerId] = { ...(db.userRoomPrefs[room.ownerId] || {}), region: reg };
    saveDB();
    return interaction.update({ content: '✅ Đã đổi vùng thoại thành **' + choice.toUpperCase() + '**.', components: new Array() });
  }
  if (interaction.customId === 'sub_merge') {
    const targetCh = interaction.guild.channels.cache.get(choice);
    const targetRoom = db.activeRooms[choice];
    if (!targetCh || !targetRoom) return interaction.update({ content: '❌ Phòng này không còn tồn tại.', components: new Array() });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('merge_accept_' + channel.id).setLabel('Đồng ý gộp phòng').setStyle(ButtonStyle.Success)
    );
    await targetCh.send({
      content: '🔗 <@' + targetRoom.ownerId + '> ơi, chủ phòng **' + channel.name + '** muốn gộp tất cả thành viên sang phòng của bạn!',
      components: [row]
    });
    return interaction.update({ content: '🔗 Đã gửi lời mời gộp phòng tới **' + targetCh.name + '**!', components: new Array() });
  }
}

// --- 5. XỬ LÝ CHỌN USER & ROLE ---
if (interaction.isUserSelectMenu()) {
  if (!channel || !db.activeRooms[channel.id] || !isRoomManager(channel.id, interaction.user.id)) return;
  const room = db.activeRooms[channel.id];
  const target = interaction.members.first();
  if (!target) return;

  if (interaction.customId === 'act_permit_user') {
    await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true });
    return interaction.update({ content: '✅ Đã cho phép <@' + target.id + '> vào phòng!', components: new Array() });
  }
  if (interaction.customId === 'act_reject_user') {
    if (target.id === room.ownerId) return interaction.update({ content: '❌ Không thể đá chủ phòng chính!', components: new Array() });
    await channel.permissionOverwrites.edit(target.id, { Connect: false });
    if (target.voice?.channelId === channel.id) await target.voice.disconnect().catch(() => {});
    room.rejectCounts[target.id] = (room.rejectCounts[target.id] || 0) + 1;
    if (room.rejectCounts[target.id] >= 2) {
      room.tempBlockedUntil[target.id] = Date.now() + 60 * 60 * 1000;
    }
    saveDB();
    return interaction.update({ content: '❌ Đã cấm và đá <@' + target.id + '> khỏi phòng!', components: new Array() });
  }
  if (interaction.customId === 'act_invite_user') {
    await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true });
    const invite = await channel.createInvite({ maxAge: 3600, maxUses: 1 });
    await target.send('💌 <@' + interaction.user.id + '> mời bạn vào phòng thoại **' + channel.name + '**: ' + invite.url).catch(() => {});
    return interaction.update({ content: '💌 Đã mở quyền và gửi link mời qua DM cho <@' + target.id + '>!', components: new Array() });
  }
  if (interaction.customId === 'act_mute_member') {
    if (target.voice?.channelId !== channel.id) {
      return interaction.update({ content: '❌ Thành viên này không ở trong phòng thoại.', components: new Array() });
    }
    const nextMute = !target.voice.serverMute;
    await target.voice.setMute(nextMute).catch(() => {});
    return interaction.update({ content: '🔇 Đã **' + (nextMute ? 'TẮT MIC' : 'MỞ MIC') + '** cục bộ cho <@' + target.id + '>!', components: new Array() });
  }
  if (interaction.customId === 'act_co_owner') {
    if (interaction.user.id !== room.ownerId) {
      return interaction.update({ content: '❌ Chỉ chủ phòng chính mới được thêm/xóa phó phòng!', components: new Array() });
    }
    const idx = room.coOwners.indexOf(target.id);
    if (idx >= 0) {
      room.coOwners.splice(idx, 1);
      saveDB();
      return interaction.update({ content: '🛡️ Đã gỡ quyền Đồng chủ phòng của <@' + target.id + '>.', components: new Array() });
    } else {
      if (room.coOwners.length >= 2) return interaction.update({ content: '❌ Tối đa 2 Đồng chủ phòng.', components: new Array() });
      room.coOwners.push(target.id);
      saveDB();
      return interaction.update({ content: '🛡️ Đã thêm <@' + target.id + '> làm Đồng chủ phòng!', components: new Array() });
    }
  }
  if (interaction.customId === 'act_trust_ban') {
    if (!db.userRoomPrefs[room.ownerId]) db.userRoomPrefs[room.ownerId] = {};
    const pref = db.userRoomPrefs[room.ownerId];
    if (!Array.isArray(pref.trustList)) pref.trustList = new Array();
    if (!Array.isArray(pref.banList)) pref.banList = new Array();
    if (!pref.trustList.includes(target.id)) {
      pref.trustList.push(target.id);
      await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true });
      saveDB();
      return interaction.update({ content: '📋 Đã thêm <@' + target.id + '> vào **Danh sách Tin cậy vĩnh viễn**!', components: new Array() });
    } else {
      pref.trustList = pref.trustList.filter((id) => id !== target.id);
      saveDB();
      return interaction.update({ content: '📋 Đã xóa <@' + target.id + '> khỏi Danh sách Tin cậy.', components: new Array() });
    }
  }
  if (interaction.customId === 'act_transfer') {
    if (interaction.user.id !== room.ownerId) {
      return interaction.update({ content: '❌ Chỉ chủ phòng chính mới được chuyển quyền sở hữu!', components: new Array() });
    }
    if (!channel.members.has(target.id)) {
      return interaction.update({ content: '❌ Người được chọn phải đang ở trong phòng!', components: new Array() });
    }
    room.ownerId = target.id;
    saveDB();
    await channel.permissionOverwrites.edit(target.id, {
      ViewChannel: true,
      Connect: true,
      ManageChannels: true,
      MoveMembers: true
    });
    return interaction.update({ content: '🔄 Đã chuyển quyền chủ phòng cho <@' + target.id + '>!', components: new Array() });
  }
}

if (interaction.isRoleSelectMenu() && interaction.customId === 'act_role_perm') {
  if (!channel || !isRoomManager(channel.id, interaction.user.id)) return;
  const role = interaction.roles.first();
  if (!role) return;
  const curOverwrite = channel.permissionOverwrites.cache.get(role.id);
  const isCurrentlyAllowed = curOverwrite?.allow.has(PermissionsBitField.Flags.Connect);
  if (isCurrentlyAllowed) {
    await channel.permissionOverwrites.edit(role.id, { Connect: false });
    return interaction.update({ content: '🚫 Đã **CHẶN** role **' + role.name + '** vào phòng!', components: new Array() });
  } else {
    await channel.permissionOverwrites.edit(role.id, { ViewChannel: true, Connect: true });
    return interaction.update({ content: '✅ Đã **CHO PHÉP** role **' + role.name + '** vào phòng!', components: new Array() });
  }
}
});

client.login(process.env.DISCORD_TOKEN);
