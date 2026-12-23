const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  SlashCommandBuilder,
  PermissionFlagsBits,
  REST,
  Routes,
  StringSelectMenuBuilder,
ChannelSelectMenuBuilder,
RoleSelectMenuBuilder,
ChannelType,
ContainerBuilder,
TextDisplayBuilder,
SeparatorBuilder,
SeparatorSpacingSize,
MessageFlags,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
} = require('discord.js');
const http = require('http');
require('dotenv').config();

const db = require('./utils/database');
const { generateWelcomeCard, generateCaptchaImage } = require('./utils/canvasCard');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.DirectMessages,
  ],
});

const guildInvites = new Map();
const pendingCaptchas = new Map();

function logInfo(msg) {
  console.log(`[${new Date().toLocaleTimeString('vi-VN')}] [INFO] ${msg}`);
}

function logError(msg, err) {
  console.error(`[${new Date().toLocaleTimeString('vi-VN')}] [ERROR] ${msg}`, err?.message || err);
}

function parsePlaceholders(text, member) {
  if (!text) return '';
  return text
    .replace(/{user}/g, `${member}`)
    .replace(/{username}/g, member.user.username)
    .replace(/{server}/g, member.guild.name)
    .replace(/{memberCount}/g, member.guild.memberCount);
}
function buildTemplatePayload(tpl, member, extraFiles = [], extraRows = []) {
const fill = (s) => parsePlaceholders(s || '', member);
if (tpl.mode === 'v2') {
const box = new ContainerBuilder().setAccentColor(parseInt((tpl.color || '#5865F2').replace('#', ''), 16));
if (tpl.title) box.addTextDisplayComponents(new TextDisplayBuilder().setContent('## ' + fill(tpl.title)));
if (tpl.description) box.addTextDisplayComponents(new TextDisplayBuilder().setContent(fill(tpl.description)));
for (const blk of tpl.blocks || []) {
if (blk.type === 'text') {
box.addTextDisplayComponents(new TextDisplayBuilder().setContent(fill(blk.content)));
} else if (blk.type === 'sep') {
const sep = new SeparatorBuilder()
.setDivider(blk.divider !== false)
.setSpacing(blk.size === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
box.addSeparatorComponents(sep);
}
}
if (tpl.imageUrl) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(tpl.imageUrl)));
if (tpl.footerText) box.addTextDisplayComponents(new TextDisplayBuilder().setContent('-# ' + fill(tpl.footerText)));
return { components: [box, ...extraRows], files: extraFiles, flags: MessageFlags.IsComponentsV2 };
}
const emb = new EmbedBuilder()
.setColor(tpl.color || '#5865F2')
.setTitle(fill(tpl.title) || null)
.setDescription(fill(tpl.description) || null);
if (tpl.imageUrl) emb.setImage(tpl.imageUrl);
if (tpl.thumbnailUrl) emb.setThumbnail(tpl.thumbnailUrl);
if (tpl.footerText) emb.setFooter({ text: fill(tpl.footerText) });
return { embeds: [emb], files: extraFiles, components: extraRows };
}
function renderSettingsHome(guild) {
const cfg = db.getGuildConfig(guild.id);
const ch = (id) => (id ? '<#' + id + '>' : 'Chưa chọn');
const rl = (id) => (id ? '<@&' + id + '>' : 'Chưa chọn');
const emb = new EmbedBuilder()
.setColor('#5865F2')
.setTitle('⚙️ Bảng Điều Khiển Cấu Hình — ' + guild.name)
.setDescription('Chọn một mục ở menu bên dưới để cài đặt chi tiết từng phần:')
.addFields(
{ name: '📌 Kênh & Vai Trò', value: '• Welcome: ' + ch(cfg.welcomeChannelId) + ' | Goodbye: ' + ch(cfg.goodbyeChannelId) + '\n• Log: ' + ch(cfg.logChannelId) + ' | Member Role: ' + rl(cfg.memberRoleId), inline: false },
{ name: '💬 Mẫu Tin Nhắn', value: '• Welcome: ' + cfg.welcomeMsg.mode.toUpperCase() + ' (' + cfg.welcomeMsg.blocks.length + ' khối)\n• Goodbye: ' + cfg.goodbyeMsg.mode.toUpperCase() + ' | DM: ' + cfg.dmMsg.mode.toUpperCase() + '', inline: false },
{ name: '🛡️ Bảo Mật & Thẻ Ảnh', value: '• Captcha: ' + (cfg.useCaptcha ? 'BẬT' : 'TẮT') + ' | GIF động: ' + (cfg.animatedGif ? 'BẬT' : 'TẮT') + ' | Tuổi nick: ' + cfg.minAccountDays + ' ngày', inline: false }
);
const menu = new StringSelectMenuBuilder()
.setCustomId('cfg_nav')
.setPlaceholder('👉 Chọn mục bạn muốn cài đặt...')
.addOptions(
{ label: '1. Kênh & Vai Trò', value: 'channels', description: 'Chọn kênh Welcome, Goodbye, Log và Role tự động' },
{ label: '2. Tin nhắn Welcome', value: 'msg_welcomeMsg', description: 'Tự thiết kế Embed hoặc Components V2 + Separator' },
{ label: '3. Tin nhắn Goodbye', value: 'msg_goodbyeMsg', description: 'Tự thiết kế tin nhắn khi thành viên rời server' },
{ label: '4. Tin nhắn DM (Nhắn riêng)', value: 'msg_dmMsg', description: 'Tự thiết kế tin nhắn chào mừng gửi vào DM' },
{ label: '5. Bảo mật, Nickname & Thẻ Ảnh', value: 'security', description: 'Bật/tắt Captcha, GIF động, lọc clone, tiền tố tên' }
);
return { embeds: [emb], components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true };
}
function renderSubPage(guild, section) {
const cfg = db.getGuildConfig(guild.id);
const backBtn = new ButtonBuilder().setCustomId('cfg_back').setLabel('⬅ Quay lại').setStyle(ButtonStyle.Secondary);
if (section === 'channels') {
const emb = new EmbedBuilder().setColor('#5865F2').setTitle('📌 Cài Đặt Kênh & Vai Trò')
.setDescription('Chọn trực tiếp các kênh và vai trò từ danh sách bên dưới:');
const r1 = new ActionRowBuilder().addComponents(
new ChannelSelectMenuBuilder().setCustomId('setch_welcomeChannelId').setPlaceholder('Chọn kênh Welcome').addChannelTypes(ChannelType.GuildText)
);
const r2 = new ActionRowBuilder().addComponents(
new ChannelSelectMenuBuilder().setCustomId('setch_goodbyeChannelId').setPlaceholder('Chọn kênh Goodbye').addChannelTypes(ChannelType.GuildText)
);
const r3 = new ActionRowBuilder().addComponents(
new ChannelSelectMenuBuilder().setCustomId('setch_logChannelId').setPlaceholder('Chọn kênh Log').addChannelTypes(ChannelType.GuildText)
);
const r4 = new ActionRowBuilder().addComponents(
new RoleSelectMenuBuilder().setCustomId('setrl_memberRoleId').setPlaceholder('Chọn Role Thành Viên chính thức')
);
return { embeds: [emb], components: [r1, r2, r3, r4, new ActionRowBuilder().addComponents(backBtn)] };
}
if (section === 'security') {
const emb = new EmbedBuilder().setColor('#5865F2').setTitle('🛡️ Bảo Mật, Nickname & Thẻ Ảnh')
.addFields(
{ name: 'Xác minh Captcha', value: cfg.useCaptcha ? '✅ Đang BẬT' : '❌ Đang TẮT', inline: true },
{ name: 'Thẻ ảnh động GIF', value: cfg.animatedGif ? '✅ Đang BẬT' : '❌ Đang TẮT (PNG)', inline: true },
{ name: 'Lọc Clone & Tiền tố', value: 'Tuổi nick: ' + cfg.minAccountDays + ' ngày | Prefix: ' + (cfg.nickPrefix || 'Không') + '', inline: false }
);
const row = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('tog_useCaptcha').setLabel('Bật/Tắt Captcha').setStyle(ButtonStyle.Primary),
new ButtonBuilder().setCustomId('tog_animatedGif').setLabel('Bật/Tắt GIF động').setStyle(ButtonStyle.Primary),
new ButtonBuilder().setCustomId('modal_sec').setLabel('✏️ Sửa Tuổi Nick & Prefix').setStyle(ButtonStyle.Secondary),
backBtn
);
return { embeds: [emb], components: [row] };
}
return renderMsgEditor(guild, section.replace('msg_', ''));
}
function renderMsgEditor(guild, key) {
const cfg = db.getGuildConfig(guild.id);
const tpl = cfg[key];
const names = { welcomeMsg: 'Welcome', goodbyeMsg: 'Goodbye', dmMsg: 'DM (Nhắn riêng)' };
const emb = new EmbedBuilder()
.setColor(tpl.color || '#5865F2')
.setTitle('🎨 Thiết Kế Tin Nhắn: ' + names[key])
.setDescription(
'• Chế độ hiển thị: ' + (tpl.mode === 'v2' ? 'Components V2 (Discohook)' : 'Embed Truyền Thống') + '\n' +
'• Tiêu đề: ' + (tpl.title || 'Trống') + '\n' +
'• Nội dung: ' + (tpl.description || 'Trống') + '\n' +
'• Màu sắc: ' + tpl.color + ' | Số khối phụ (Text/Separator): ' + tpl.blocks.length + ''
);
const r1 = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('ed_basic_' + key).setLabel('✏️ Tiêu đề & Nội dung').setStyle(ButtonStyle.Primary),
new ButtonBuilder().setCustomId('ed_media_' + key).setLabel('🖼️ Màu, Ảnh & Footer').setStyle(ButtonStyle.Primary),
new ButtonBuilder().setCustomId('ed_mode_' + key).setLabel('🔄 Đổi Embed / V2').setStyle(ButtonStyle.Secondary)
);
const r2 = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('ed_addtxt_' + key).setLabel('➕ Thêm Text Block').setStyle(ButtonStyle.Success),
new ButtonBuilder().setCustomId('ed_addsep_' + key).setLabel('➖ Thêm Separator').setStyle(ButtonStyle.Success),
new ButtonBuilder().setCustomId('ed_clrblk_' + key).setLabel('🗑️ Xóa các khối phụ').setStyle(ButtonStyle.Danger)
);
const r3 = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('ed_prev_' + key).setLabel('👁️ Xem trước (Preview)').setStyle(ButtonStyle.Secondary),
new ButtonBuilder().setCustomId('cfg_back').setLabel('⬅ Quay lại').setStyle(ButtonStyle.Secondary)
);
return { embeds: [emb], components: [r1, r2, r3] };
}
client.once('ready', async () => {
  logInfo(`✅ Bot đã đăng nhập thành công: ${client.user.tag}`);

  for (const [, guild] of client.guilds.cache) {
    try {
      const invites = await guild.invites.fetch();
      guildInvites.set(guild.id, new Map(invites.map((inv) => [inv.code, inv.uses])));
    } catch (err) {
      logError(`Lỗi tải invite của ${guild.name}`, err);
    }
  }

const commands = [
new SlashCommandBuilder()
.setName('setup')
.setDescription('Mở bảng điều khiển cài đặt Welcome / Goodbye / DM')
.setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
new SlashCommandBuilder()
.setName('test-welcome')
.setDescription('Chạy thử giao diện Welcome hiện tại')
.setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    new SlashCommandBuilder()
      .setName('tao-bang')
      .setDescription('Tạo bảng Embed / V2 kèm nút Role và Menu')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

  try {
        const existingCommands = await client.application.commands.fetch();
    const entryPointCmd = existingCommands.find((cmd) => cmd.type === 4);
    const payload = commands.map((c) => c.toJSON());
    if (entryPointCmd) payload.push(entryPointCmd.toJSON());

    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    // await rest.put(Routes.applicationCommands(client.user.id), { body: payload }); // Disabled: use scripts/sync-commands.js
    logInfo('✅ Đã đăng ký lệnh /setup-welcome và /test-welcome thành công!');
  } catch (err) {
    logError('Lỗi đăng ký lệnh Slash:', err);
  }
});

client.on('inviteCreate', (invite) => {
  const invites = guildInvites.get(invite.guild.id);
  if (invites) invites.set(invite.code, invite.uses);
});

async function handleMemberJoin(member, isTest = false) {
  const cfg = db.getGuildConfig(member.guild.id);
  if (!cfg || !cfg.welcomeChannelId) return;

  if (member.user.bot && !isTest) {
    if (cfg.botRoleId) await member.roles.add(cfg.botRoleId).catch((e) => logError('Lỗi cấp Bot Role:', e));
    return;
  }

  const logChannel = member.guild.channels.cache.get(cfg.logChannelId);
  const welcomeChannel = member.guild.channels.cache.get(cfg.welcomeChannelId);

  const accountAgeDays = Math.floor((Date.now() - member.user.createdTimestamp) / (1000 * 60 * 60 * 24));
  if (cfg.minAccountDays && accountAgeDays < cfg.minAccountDays && logChannel && !isTest) {
    const warnEmbed = new EmbedBuilder()
      .setColor('#ff4757')
      .setTitle('⚠️ Cảnh Báo Tài Khoản Mới (Nghi Vấn Clone)')
      .setDescription(`• **Thành viên:** ${member} (\`${member.id}\`)\n• **Tuổi tài khoản:** \`${accountAgeDays} ngày\` (Yêu cầu: ${cfg.minAccountDays} ngày)`)
      .setTimestamp();
    await logChannel.send({ embeds: [warnEmbed] }).catch((e) => logError('Lỗi gửi log clone:', e));
  }

  let inviterText = 'Không rõ nguồn mời';
  if (!isTest) {
    try {
      const newInvites = await member.guild.invites.fetch();
      const oldInvites = guildInvites.get(member.guild.id) || new Map();
      const usedInvite = newInvites.find((inv) => inv.uses > (oldInvites.get(inv.code) || 0));
      guildInvites.set(member.guild.id, new Map(newInvites.map((inv) => [inv.code, inv.uses])));

      if (usedInvite && usedInvite.inviter) {
        const totalInvites = db.addInviteCount(member.guild.id, usedInvite.inviter.id);
        inviterText = `Được mời bởi **${usedInvite.inviter.tag}** (Tổng: \`${totalInvites}\` lượt mời)`;
      }
    } catch {}
  }

  const history = db.getMemberHistory(member.guild.id, member.id);
  const isReturning = Boolean(history?.joinedBefore);

  if (!isTest) {
    if (isReturning && history.roles?.length > 0) {
      await member.roles.add(history.roles).catch((e) => logError('Lỗi khôi phục Sticky Roles:', e));
    } else if (!cfg.useCaptcha && cfg.memberRoleId) {
      await member.roles.add(cfg.memberRoleId).catch((e) => logError('Lỗi cấp Auto-Role:', e));
    }

    if (cfg.nickPrefix) {
      const newNick = `${cfg.nickPrefix}${member.user.username}`.slice(0, 32);
      await member.setNickname(newNick).catch((e) => logError('Lỗi đổi biệt danh:', e));
    }
  }

  const isGirl = member.roles.cache.has('1583856649054060776');
  const { attachment, fileName } = await generateWelcomeCard(member, {
    bannerUrl: cfg.bannerUrl,
    isAnimated: cfg.animatedGif ?? true,
    isReturning,
    effectType: isGirl ? 'sakura' : 'snow',
  });

  const tpl = { ...cfg.welcomeMsg };
if (!tpl.imageUrl && attachment) tpl.imageUrl = 'attachment://' + fileName;
if (!tpl.thumbnailUrl) tpl.thumbnailUrl = member.user.displayAvatarURL({ dynamic: true });
const files = attachment ? [attachment] : [];
const payload = buildTemplatePayload(tpl, member, files, []);
if (welcomeChannel) await welcomeChannel.send(payload).catch(() => {});
if (!isTest) {
const dmPayload = buildTemplatePayload(cfg.dmMsg, member, [], []);
await member.send(dmPayload).catch(() => {});
}
}
client.on('guildMemberAdd', (member) => handleMemberJoin(member, false));
client.on('guildMemberRemove', async (member) => {
if (member.user.bot) return;
const cfg = db.getGuildConfig(member.guild.id);
if (!cfg) return;
const currentRoles = member.roles.cache
.filter((r) => r.id !== member.guild.id && !r.managed)
.map((r) => r.id);
db.saveMemberHistory(member.guild.id, member.id, currentRoles);
const gbChannel = cfg.goodbyeChannelId ? member.guild.channels.cache.get(cfg.goodbyeChannelId) : null;
if (gbChannel) {
const gbPayload = buildTemplatePayload(cfg.goodbyeMsg, member, [], []);
await gbChannel.send(gbPayload).catch(() => {});
}
});
client.on('interactionCreate', async (interaction) => {
if (interaction.isChatInputCommand()) {
if (interaction.commandName === 'setup') return interaction.reply(renderSettingsHome(interaction.guild));
if (interaction.commandName === 'test-welcome') {
await interaction.reply({ content: '⏳ Đang gửi thử tin nhắn Welcome...', ephemeral: true });
return handleMemberJoin(interaction.member, true);
}
}
if (interaction.isAnySelectMenu()) {
const id = interaction.customId;
if (id === 'cfg_nav') return interaction.update(renderSubPage(interaction.guild, interaction.values[0]));
if (id.startsWith('setch_')) {
const field = id.replace('setch_', '');
db.updateGuildConfig(interaction.guild.id, { [field]: interaction.values[0] });
return interaction.reply({ content: '✅ Đã lưu kênh <#' + interaction.values[0] + '>!', ephemeral: true });
}
if (id.startsWith('setrl_')) {
const field = id.replace('setrl_', '');
db.updateGuildConfig(interaction.guild.id, { [field]: interaction.values[0] });
return interaction.reply({ content: '✅ Đã lưu vai trò <@&' + interaction.values[0] + '>!', ephemeral: true });
}
}
if (interaction.isButton()) {
const { customId } = interaction;
if (customId === 'cfg_back') return interaction.update(renderSettingsHome(interaction.guild));
if (customId.startsWith('tog_')) {
const field = customId.replace('tog_', '');
const cfg = db.getGuildConfig(interaction.guild.id);
db.updateGuildConfig(interaction.guild.id, { [field]: !cfg[field] });
return interaction.update(renderSubPage(interaction.guild, 'security'));
}
if (customId === 'modal_sec') {
const cfg = db.getGuildConfig(interaction.guild.id);
const m = new ModalBuilder().setCustomId('sub_sec').setTitle('Cài Đặt Bảo Mật & Biệt Danh');
m.addComponents(
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('days').setLabel('Tuổi nick tối thiểu (ngày)').setStyle(TextInputStyle.Short).setValue(String(cfg.minAccountDays)).setRequired(true)),
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('prefix').setLabel('Tiền tố biệt danh (VD: ✦ )').setStyle(TextInputStyle.Short).setValue(cfg.nickPrefix || '').setRequired(false))
);
return interaction.showModal(m);
}
if (customId.startsWith('ed_mode_')) {
const key = customId.replace('ed_mode_', '');
const cfg = db.getGuildConfig(interaction.guild.id);
const nextMode = cfg[key].mode === 'v2' ? 'embed' : 'v2';
db.updateGuildConfig(interaction.guild.id, { [key]: { ...cfg[key], mode: nextMode } });
return interaction.update(renderMsgEditor(interaction.guild, key));
}
if (customId.startsWith('ed_addsep_')) {
const key = customId.replace('ed_addsep_', '');
const cfg = db.getGuildConfig(interaction.guild.id);
const blocks = [...cfg[key].blocks, { type: 'sep', size: 'large', divider: true }];
db.updateGuildConfig(interaction.guild.id, { [key]: { ...cfg[key], mode: 'v2', blocks } });
return interaction.update(renderMsgEditor(interaction.guild, key));
}
if (customId.startsWith('ed_clrblk_')) {
const key = customId.replace('ed_clrblk_', '');
const cfg = db.getGuildConfig(interaction.guild.id);
db.updateGuildConfig(interaction.guild.id, { [key]: { ...cfg[key], blocks: [] } });
return interaction.update(renderMsgEditor(interaction.guild, key));
}
if (customId.startsWith('ed_prev_')) {
const key = customId.replace('ed_prev_', '');
const cfg = db.getGuildConfig(interaction.guild.id);
const prev = buildTemplatePayload(cfg[key], interaction.member, [], []);
return interaction.reply({ ...prev, ephemeral: true });
}
if (customId.startsWith('ed_basic_') || customId.startsWith('ed_media_') || customId.startsWith('ed_addtxt_')) {
const parts = customId.split('_');
const action = parts[1];
const key = parts[2];
const cfg = db.getGuildConfig(interaction.guild.id);
const tpl = cfg[key];
const m = new ModalBuilder().setCustomId('sub_' + action + '_' + key).setTitle('Chỉnh Sửa Giao Diện Tin Nhắn');
if (action === 'basic') {
m.addComponents(
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('title').setLabel('Tiêu đề').setStyle(TextInputStyle.Short).setValue(tpl.title || '').setRequired(false)),
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('desc').setLabel('Nội dung chính ({user}, {server})').setStyle(TextInputStyle.Paragraph).setValue(tpl.description || '').setRequired(false))
);
} else if (action === 'media') {
m.addComponents(
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('color').setLabel('Mã màu Hex (VD: #5865F2)').setStyle(TextInputStyle.Short).setValue(tpl.color || '#5865F2').setRequired(false)),
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('img').setLabel('Link Ảnh Lớn (Để trống dùng Card)').setStyle(TextInputStyle.Short).setValue(tpl.imageUrl || '').setRequired(false)),
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('thumb').setLabel('Link Ảnh Nhỏ (Thumbnail)').setStyle(TextInputStyle.Short).setValue(tpl.thumbnailUrl || '').setRequired(false)),
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('footer').setLabel('Chữ chân trang (Footer)').setStyle(TextInputStyle.Short).setValue(tpl.footerText || '').setRequired(false))
);
} else {
m.addComponents(
new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('txt').setLabel('Nội dung khối văn bản thêm').setStyle(TextInputStyle.Paragraph).setRequired(true))
);
}
return interaction.showModal(m);
}
  if (customId.startsWith('verify_start_')) {
const { code, attachment } = await generateCaptchaImage();
pendingCaptchas.set(interaction.user.id, code);
const row = new ActionRowBuilder().addComponents(
new ButtonBuilder().setCustomId('verify_enter_code').setLabel('⌨️ Nhập Mã Xác Minh').setStyle(ButtonStyle.Primary)
);
return interaction.reply({
content: '🔒 Hãy nhìn mã 5 ký tự trong ảnh dưới đây và bấm Nhập Mã Xác Minh:',
files: [attachment],
components: [row],
ephemeral: true,
});
}
if (customId === 'verify_enter_code') {
const modal = new ModalBuilder().setCustomId('captcha_modal').setTitle('Xác Minh Thành Viên');
const input = new TextInputBuilder()
.setCustomId('captcha_input')
.setLabel('Nhập chính xác 5 ký tự trên ảnh:')
.setStyle(TextInputStyle.Short)
.setRequired(true);
modal.addComponents(new ActionRowBuilder().addComponents(input));
return interaction.showModal(modal);
}
if (customId.startsWith('selfrole_')) {
const roleId = customId.split('_')[1];
const member = interaction.member;
if (member.roles.cache.has(roleId)) {
await member.roles.remove(roleId).catch(() => {});
        return interaction.reply({ content: "➖ Đã gỡ vai trò <@&" + roleId + ">.", ephemeral: true });
      } else {
        await member.roles.add(roleId).catch(() => {});
        return interaction.reply({ content: "➕ Đã nhận vai trò <@&" + roleId + ">!", ephemeral: true });
}
}
if (customId.startsWith('exit_')) {
const [, guildId, reasonCode] = customId.split('_');
const reasonMap = {
hetnhucau: 'Hết nhu cầu sử dụng',
giacao: 'Giá dịch vụ chưa phù hợp',
ittươngtac: 'Server ít tương tác',
bamnham: 'Bấm nhầm nút thoát',
};
const cfg = db.getGuildConfig(guildId);
const guild = client.guilds.cache.get(guildId);
if (cfg?.logChannelId && guild) {
const logChannel = guild.channels.cache.get(cfg.logChannelId);
if (logChannel) {
const surveyLog = new EmbedBuilder()
.setColor('#eccc68')
.setTitle('📊 Phản Hồi Lý Do Rời Server (Ẩn Danh)')
            .setDescription("• **Lý do được chọn:** `" + (reasonMap[reasonCode] || reasonCode) + "`")
.setTimestamp();
await logChannel.send({ embeds: [surveyLog] }).catch(() => {});
}
}
return interaction.update({
content: '🙏 Cảm ơn bạn đã gửi phản hồi! Chúc bạn một ngày tốt lành.',
embeds: [],
components: [],
});
}
}
if (interaction.isModalSubmit() && interaction.customId === 'captcha_modal') {
const userCode = interaction.fields.getTextInputValue('captcha_input').trim().toUpperCase();
const realCode = pendingCaptchas.get(interaction.user.id);
if (!realCode || userCode !== realCode) {
return interaction.reply({ content: '❌ Mã xác minh không đúng! Hãy bấm nút Xác Minh Nhận Role để lấy mã mới.', ephemeral: true });
}
pendingCaptchas.delete(interaction.user.id);
const cfg = db.getGuildConfig(interaction.guild.id);
if (cfg?.memberRoleId) {
await interaction.member.roles.add(cfg.memberRoleId).catch(() => {});
}
return interaction.reply({ content: '🎉 Xác minh thành công! Bạn đã được cấp quyền truy cập server.', ephemeral: true });
}
  if (interaction.isModalSubmit()) {
const id = interaction.customId;
if (id === 'sub_sec') {
const days = parseInt(interaction.fields.getTextInputValue('days')) || 0;
const prefix = interaction.fields.getTextInputValue('prefix').trim();
db.updateGuildConfig(interaction.guild.id, { minAccountDays: days, nickPrefix: prefix });
return interaction.update(renderSubPage(interaction.guild, 'security'));
}
if (id.startsWith('sub_')) {
const parts = id.split('_');
const action = parts[1];
const key = parts[2];
const cfg = db.getGuildConfig(interaction.guild.id);
const tpl = { ...cfg[key] };
if (action === 'basic') {
tpl.title = interaction.fields.getTextInputValue('title');
tpl.description = interaction.fields.getTextInputValue('desc');
} else if (action === 'media') {
tpl.color = interaction.fields.getTextInputValue('color') || '#5865F2';
tpl.imageUrl = (interaction.fields.getTextInputValue('img') || '').trim();
tpl.thumbnailUrl = (interaction.fields.getTextInputValue('thumb') || '').trim()
tpl.footerText = interaction.fields.getTextInputValue('footer');
} else if (action === 'addtxt') {
const txt = interaction.fields.getTextInputValue('txt');
tpl.mode = 'v2';
tpl.blocks = [...tpl.blocks, { type: 'text', content: txt }];
}
db.updateGuildConfig(interaction.guild.id, { [key]: tpl });
return interaction.update(renderMsgEditor(interaction.guild, key));
}
}
});
require('./panelBuilder')(client, db, buildTemplatePayload);
http.createServer((req, res) => res.end('Bot is alive!')).listen(process.env.PORT || 3000);
client.login(process.env.DISCORD_TOKEN);


