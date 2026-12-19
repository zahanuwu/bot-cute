const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
  TextInputStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  ChannelType, SlashCommandBuilder, PermissionFlagsBits
} = require('discord.js');
const drafts = new Map();
module.exports = (client, db, buildTemplatePayload) => {
  const getDraft = (uid) => {
    if (!drafts.has(uid)) {
      drafts.set(uid, {
        mode: 'embed',
        title: 'Bảng Thông Tin',
        description: 'Chọn mục bên dưới hoặc bấm nút để nhận Role!',
        color: '#5865F2',
        imageUrl: '',
        thumbnailUrl: '',
        footerText: '',
        blocks: [],
        roleBtns: [],
        menuPlaceholder: '👉 Chọn một mục...',
        menuOpts: [],
        threadName: '',
      });
    }
    return drafts.get(uid);
  };

  const buildRows = (d, panelId) => {
    const rows = [];
    if (d.roleBtns.length > 0) {
      const btns = d.roleBtns.slice(0, 5).map((b) => {
        const btn = new ButtonBuilder()
          .setCustomId('pb_role_' + b.roleId)
          .setLabel(b.label)
          .setStyle(ButtonStyle[b.style] || ButtonStyle.Secondary);
        if (b.emoji) btn.setEmoji(b.emoji);
        return btn;
      });
      rows.push(new ActionRowBuilder().addComponents(btns));
    }
    if (d.menuOpts.length > 0) {
      const menu = new StringSelectMenuBuilder()
        .setCustomId('pb_menu_' + panelId)
        .setPlaceholder(d.menuPlaceholder || '👉 Chọn một mục...')
        .addOptions(
          d.menuOpts.slice(0, 25).map((o, idx) => ({
            label: o.label,
            value: String(idx),
            description: o.desc ? o.desc.slice(0, 100) : undefined,
            emoji: o.emoji || undefined,
          }))
        );
      rows.push(new ActionRowBuilder().addComponents(menu));
    }
  const sentPanels = new Map();

  client.once('ready', async () => {
    try {
      await client.application.commands.create(
        new SlashCommandBuilder()
          .setName('tao-bang')
          .setDescription('Tạo bảng Embed / V2 kèm nút Role, Menu và Chủ đề')
          .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      );
    } catch {}
  });
