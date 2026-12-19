const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function loadData(name) {
  const target = path.join(DATA_DIR, name);
  if (!fs.existsSync(target)) fs.writeFileSync(target, '{}');
  return JSON.parse(fs.readFileSync(target, 'utf8'));
}

function saveData(name, payload) {
  fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(payload, null, 2));
}

const DEFAULT_TEMPLATE = {
  mode: 'embed',
  color: '#5865F2',
  title: 'Chào mừng thành viên mới!',
  description: 'Xin chào {user}, chào mừng đến với **{server}**!',
  imageUrl: '',
  thumbnailUrl: '',
  footerText: 'Thành viên thứ #{memberCount}',
  blocks: [],
};

module.exports = {
  getGuildConfig(guildId) {
    const all = loadData('settings.json');
    const cfg = all[guildId] || {};
    return {
      welcomeChannelId: cfg.welcomeChannelId || null,
      goodbyeChannelId: cfg.goodbyeChannelId || null,
      logChannelId: cfg.logChannelId || null,
      memberRoleId: cfg.memberRoleId || null,
      botRoleId: cfg.botRoleId || null,
      selfRoles: cfg.selfRoles || [],
      rulesChannelId: cfg.rulesChannelId || null,
      ticketChannelId: cfg.ticketChannelId || null,
      nickPrefix: cfg.nickPrefix || '',
      minAccountDays: cfg.minAccountDays || 0,
      useCaptcha: cfg.useCaptcha ?? false,
      animatedGif: cfg.animatedGif ?? true,
      bannerUrl: cfg.bannerUrl || '',
      welcomeMsg: { ...DEFAULT_TEMPLATE, ...(cfg.welcomeMsg || {}) },
      goodbyeMsg: {
        ...DEFAULT_TEMPLATE,
        color: '#ff6b81',
        title: 'Tạm biệt thành viên!',
        description: '**{username}** vừa rời khỏi **{server}**. Hiện còn **{memberCount}** thành viên.',
        ...(cfg.goodbyeMsg || {}),
      },
      dmMsg: {
        ...DEFAULT_TEMPLATE,
        color: '#2ed573',
        title: 'Xin chào {username}!',
        description: 'Cảm ơn bạn đã tham gia **{server}**!',
        ...(cfg.dmMsg || {}),
      },
    };
  },
  updateGuildConfig(guildId, patch) {
    const all = loadData('settings.json');
    all[guildId] = { ...(all[guildId] || {}), ...patch };
    saveData('settings.json', all);
    return this.getGuildConfig(guildId);
  },
  getMemberHistory(guildId, userId) {
    return loadData('history.json')[`${guildId}_${userId}`] || null;
  },
  saveMemberHistory(guildId, userId, roles) {
    const all = loadData('history.json');
    all[`${guildId}_${userId}`] = { joinedBefore: true, roles, leftAt: Date.now() };
    saveData('history.json', all);
  },
  addInviteCount(guildId, inviterId) {
    const all = loadData('invites.json');
    if (!all[guildId]) all[guildId] = {};
    all[guildId][inviterId] = (all[guildId][inviterId] || 0) + 1;
    saveData('invites.json', all);
    return all[guildId][inviterId];
  },
};
