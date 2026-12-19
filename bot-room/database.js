const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'store.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const defaultData = {
  config: {
    createChannelId: process.env.CREATE_CHANNEL_ID || '',
    categoryId: '',
    maxRooms: 25,
    badWords: ['discord.gg/', 'http://', 'https://', 'dm', 'vcl', 'đm']
  },
  activeRooms: {},
  userRoomPrefs: {},
  voiceStats: {},
  musicStats: {
    recentlyPlayed: [],
    serverPlaylists: [],
    userProfiles: {}
  }
};

function loadDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2));
      return JSON.parse(JSON.stringify(defaultData));
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    return { ...defaultData, ...JSON.parse(raw) };
  } catch (e) {
    console.error('Lỗi đọc DB, dùng mặc định:', e);
    return JSON.parse(JSON.stringify(defaultData));
  }
}

let db = loadDB();

function saveDB() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error('Lỗi lưu DB:', e);
  }
}

const VOICE_ROLES = [
  { minHours: 0, maxHours: 5, roleId: '1583924300975444100', name: '♡・Listener' },
  { minHours: 5, maxHours: 20, roleId: '1583924361713295412', name: '𐙚・Talkative' },
  { minHours: 20, maxHours: 50, roleId: '1583924422606069780', name: '⟡ Regular' },
  { minHours: 50, maxHours: 100, roleId: '1583924476721238037', name: 'ৎ・Addict' },
  { minHours: 100, maxHours: Infinity, roleId: '1583924531737792634', name: '⭒ Legend' }
];

function getTargetVoiceRole(totalSeconds) {
  const hours = totalSeconds / 3600;
  return VOICE_ROLES.find((r) => hours >= r.minHours && hours < r.maxHours) || VOICE_ROLES[0];
}

function recordTrackPlay(userId, trackInfo, listenerCount = 1) {
  db.musicStats.recentlyPlayed = db.musicStats.recentlyPlayed.filter((t) => t.uri !== trackInfo.uri);
  db.musicStats.recentlyPlayed.unshift({
    ...trackInfo,
    playedAt: Date.now()
  });
  if (db.musicStats.recentlyPlayed.length > 30) {
    db.musicStats.recentlyPlayed.length = 30;
  }

  if (userId) {
    if (!db.musicStats.userProfiles[userId]) {
      db.musicStats.userProfiles[userId] = {
        plays: 0,
        songs: {},
        firstPlayed: Date.now(),
        lastPlayed: Date.now(),
        biggestAudience: listenerCount,
        likedSongs: [],
        playlists: []
      };
    }
    const prof = db.musicStats.userProfiles[userId];
    prof.plays += 1;
    prof.lastPlayed = Date.now();
    if (listenerCount > (prof.biggestAudience || 0)) {
      prof.biggestAudience = listenerCount;
    }
    const key = trackInfo.uri;
    if (!prof.songs[key]) {
      prof.songs[key] = { ...trackInfo, count: 0 };
    }
    prof.songs[key].count += 1;
  }
  saveDB();
}

module.exports = {
  db,
  saveDB,
  VOICE_ROLES,
  getTargetVoiceRole,
  recordTrackPlay
};
