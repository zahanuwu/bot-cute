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
      .setName('setup-welcome')
      .setDescription('Cấu hình toàn bộ hệ thống Welcome Bot')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption((o) => o.setName('welcome_channel').setDescription('Kênh gửi Welcome').setRequired(true))
      .addChannelOption((o) => o.setName('log_channel').setDescription('Kênh nhận Log lọc clone & Exit Survey').setRequired(true))
      .addRoleOption((o) => o.setName('member_role').setDescription('Role thành viên chính thức').setRequired(true))
      .addRoleOption((o) => o.setName('bot_role').setDescription('Role tự động cấp cho Bot').setRequired(false))
      .addRoleOption((o) => o.setName('self_role_1').setDescription('Role tự chọn 1').setRequired(false))
      .addRoleOption((o) => o.setName('self_role_2').setDescription('Role tự chọn 2').setRequired(false))
      .addChannelOption((o) => o.setName('rules_channel').setDescription('Kênh Nội quy (nút bấm)').setRequired(false))
      .addChannelOption((o) => o.setName('ticket_channel').setDescription('Kênh Bảng giá / Ticket (nút bấm)').setRequired(false))
      .addStringOption((o) => o.setName('nick_prefix').setDescription('Tiền tố biệt danh (VD: ✦ )').setRequired(false))
      .addIntegerOption((o) => o.setName('min_account_days').setDescription('Số ngày tuổi tài khoản tối thiểu chống clone').setRequired(false))
      .addBooleanOption((o) => o.setName('use_captcha').setDescription('Bật xác minh Captcha trước khi cấp Role?').setRequired(false))
      .addBooleanOption((o) => o.setName('animated_gif').setDescription('Dùng thẻ ảnh động GIF thay vì PNG?').setRequired(false))
      .addStringOption((o) => o.setName('banner_url').setDescription('Link ảnh nền Welcome Card').setRequired(false))
      .addStringOption((o) => o.setName('custom_message').setDescription('Nội dung chào ({user}, {server}, {memberCount})').setRequired(false)),

    new SlashCommandBuilder()
      .setName('test-welcome')
      .setDescription('Chạy thử giao diện Welcome với chính tài khoản của bạn')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  ];

  try {
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    await rest.put(Routes.applicationCommands(client.user.id), { body: commands.map((c) => c.toJSON()) });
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

  const { attachment, fileName, dominantColor } = await generateWelcomeCard(member, {
    bannerUrl: cfg.bannerUrl,
    isAnimated: cfg.animatedGif ?? true,
    isReturning,
  });

  const defaultMsg = isReturning
    ? 'Chào mừng {user} đã quay trở lại với **{server}**! Rất vui được gặp lại bạn.'
    : 'Xin chào {user}, chào mừng bạn đến với **{server}**! Hãy đọc nội quy và khám phá các kênh nhé.';

  const description = parsePlaceholders(cfg.customMessage || defaultMsg, member);

  const welcomeEmbed = new EmbedBuilder()
    .setColor(dominantColor)
    .setTitle(isReturning ? `🔄 Chào mừng trở lại, ${member.user.username}!` : `🎉 Chào mừng thành viên mới!`)
    .setThumbnail(member.user.displayAvatarURL({ dynamic: true }))
    .setDescription(`${description}\n\n📨 **Nguồn gia nhập:** ${inviterText}`)
    .setImage(`attachment://${fileName}`)
    .setFooter({ text: `Thành viên thứ #${member.guild.memberCount} • Tuổi nick: ${accountAgeDays} ngày` })
    .setTimestamp();

  const rows = [];
  const navRow = new ActionRowBuilder();
  const baseUrl = ['https:/', 'discord.com', 'channels'].join('/');

  if (cfg.rulesChannelId) {
    navRow.addComponents(
      new ButtonBuilder()
        .setLabel('📜 Nội Quy')
        .setStyle(ButtonStyle.Link)
        .setURL(`${baseUrl}/${member.guild.id}/${cfg.rulesChannelId}`)
    );
  }
  if (cfg.ticketChannelId) {
    navRow.addComponents(
      new ButtonBuilder()
        .setLabel('🛒 Bảng Giá / Ticket')
        .setStyle(ButtonStyle.Link)
        .setURL(`${baseUrl}/${member.guild.id}/${cfg.ticketChannelId}`)
    );
  }
  if (cfg.useCaptcha) {
    navRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`verify_start_${member.id}`)
        .setLabel('✅ Xác Minh Nhận Role')
        .setStyle(ButtonStyle.Success)
    );
  }
  if (navRow.components.length > 0) rows.push(navRow);

  const roleRow = new ActionRowBuilder();
  if (cfg.selfRole1Id) {
    const r1 = member.guild.roles.cache.get(cfg.selfRole1Id);
    if (r1) {
      roleRow.addComponents(
        new ButtonBuilder().setCustomId(`selfrole_${r1.id}`).setLabel(`🔔 ${r1.name}`).setStyle(ButtonStyle.Secondary)
      );
    }
  }
  if (cfg.selfRole2Id) {
    const r2 = member.guild.roles.cache.get(cfg.selfRole2Id);
    if (r2) {
      roleRow.addComponents(
        new ButtonBuilder().setCustomId(`selfrole_${r2.id}`).setLabel(`⭐ ${r2.name}`).setStyle(ButtonStyle.Secondary)
      );
    }
  }
  if (roleRow.components.length > 0) rows.push(roleRow);

  if (welcomeChannel) {
    await welcomeChannel.send({
      content: `Chào mừng ${member}!`,
      embeds: [welcomeEmbed],
      files: [attachment],
      components: rows,
    }).catch((e) => logError('Lỗi gửi tin nhắn Welcome:', e));
  }

  if (!isTest) {
    const dmEmbed = new EmbedBuilder()
      .setColor(dominantColor)
            .setTitle("👋 Xin chào " + member.user.username + "!")
      .setDescription(
        `Cảm ơn bạn đã tham gia **${member.guild.name}**.\n` +
        (cfg.useCaptcha
          ? `⚠️ Đừng quên bấm nút **Xác Minh Nhận Role** trong kênh chào mừng để mở khóa toàn bộ server nhé!`
          : `Chúc bạn có trải nghiệm tuyệt vời tại server!`)
      );
    await member.send({ embeds: [dmEmbed] }).catch(() => {});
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
const welcomeChannel = member.guild.channels.cache.get(cfg.welcomeChannelId);
if (welcomeChannel) {
await welcomeChannel
      .send("👋 **" + member.user.tag + "** vừa rời khỏi server. Hiện còn **" + member.guild.memberCount + "** thành viên.")
.catch(() => {});
}
const surveyEmbed = new EmbedBuilder()
.setColor('#ffa502')
    .setTitle("😢 Tạm biệt bạn từ " + member.guild.name)
    .setDescription('Chúng mình rất tiếc khi thấy bạn rời đi. Bạn có thể chia sẻ nhanh lý do để tụi mình cải thiện tốt hơn không?');

  const surveyRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("exit_" + member.guild.id + "_hetnhucau").setLabel('Hết nhu cầu').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("exit_" + member.guild.id + "_giacao").setLabel('Giá chưa phù hợp').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("exit_" + member.guild.id + "_ittươngtac").setLabel('Ít tương tác').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("exit_" + member.guild.id + "_bamnham").setLabel('Bấm nhầm').setStyle(ButtonStyle.Secondary)
  );
await member.send({ embeds: [surveyEmbed], components: [surveyRow] }).catch(() => {});
});
client.on('interactionCreate', async (interaction) => {
if (interaction.isChatInputCommand()) {
if (interaction.commandName === 'setup-welcome') {
const configData = {
welcomeChannelId: interaction.options.getChannel('welcome_channel').id,
logChannelId: interaction.options.getChannel('log_channel').id,
memberRoleId: interaction.options.getRole('member_role').id,
botRoleId: interaction.options.getRole('bot_role')?.id || null,
selfRole1Id: interaction.options.getRole('self_role_1')?.id || null,
selfRole2Id: interaction.options.getRole('self_role_2')?.id || null,
rulesChannelId: interaction.options.getChannel('rules_channel')?.id || null,
ticketChannelId: interaction.options.getChannel('ticket_channel')?.id || null,
nickPrefix: interaction.options.getString('nick_prefix') || null,
minAccountDays: interaction.options.getInteger('min_account_days') || 0,
useCaptcha: interaction.options.getBoolean('use_captcha') ?? false,
animatedGif: interaction.options.getBoolean('animated_gif') ?? true,
bannerUrl: interaction.options.getString('banner_url') || null,
customMessage: interaction.options.getString('custom_message') || null,
};
db.setGuildConfig(interaction.guild.id, configData);
return interaction.reply({ content: '✅ Đã lưu toàn bộ cấu hình Welcome Bot thành công!', ephemeral: true });
}
if (interaction.commandName === 'test-welcome') {
await interaction.reply({ content: '⏳ Đang tạo thẻ ảnh và gửi tin nhắn test...', ephemeral: true });
await handleMemberJoin(interaction.member, true);
}
}
if (interaction.isButton()) {
const { customId } = interaction;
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
});
http.createServer((req, res) => res.end('Bot is alive!')).listen(process.env.PORT || 3000);
client.login(process.env.DISCORD_TOKEN);


