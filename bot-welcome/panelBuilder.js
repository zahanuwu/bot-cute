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
        return rows;
  };
  const sentPanels = new Map();

  const renderPanel = (uid) => {
    const d = getDraft(uid);
    const info = `Chế độ: ${d.mode.toUpperCase()} | Nút Role: ${d.roleBtns.length} | Mục Menu: ${d.menuOpts.length}`;
    const r1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('pb_edit').setLabel('✏ Sửa Nội Dung').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('pb_addrole').setLabel('➕ Thêm Nút Role').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('pb_addmenu').setLabel('📋 Thêm Mục Menu').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('pb_send').setLabel('🚀 Gửi Bảng').setStyle(ButtonStyle.Danger)
    );
   const r2 = new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('pb_media').setLabel('🖼 Màu & Ảnh').setStyle(ButtonStyle.Primary),
  new ButtonBuilder().setCustomId('pb_mode').setLabel('🔄 Embed / V2').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId('pb_sep').setLabel('➖ Separator').setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId('pb_txt').setLabel('➕ Text Block').setStyle(ButtonStyle.Success)
);
const r3 = new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('pb_thread').setLabel('💬 Tạo Chủ Đề').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId('pb_prev').setLabel('👁 Xem Trước').setStyle(ButtonStyle.Secondary)
    );
    return { content: `**🛠 Thiết Kế Bảng Thông Tin**\n${info}`,  components: [r1, r2, r3], ephemeral: true };
  };
    client.on('interactionCreate', async (i) => {
    if (i.isChatInputCommand() && i.commandName === 'tao-bang') {
      return i.reply(renderPanel(i.user.id));
    }

    if (i.isButton() && i.customId === 'pb_send') {
      const chMenu = new ChannelSelectMenuBuilder()
        .setCustomId('pb_sendto')
        .setPlaceholder('👉 Chọn kênh muốn gửi bảng này...')
        .addChannelTypes(ChannelType.GuildText);
      return i.reply({
        content: 'Chọn kênh bên dưới để đăng bảng:',
        components: [new ActionRowBuilder().addComponents(chMenu)],
        ephemeral: true,
      });
    }

    if (i.isChannelSelectMenu() && i.customId === 'pb_sendto') {
      const ch = i.guild.channels.cache.get(i.values[0]);
      const d = getDraft(i.user.id);
      const pid = String(Date.now());
      sentPanels.set(pid, JSON.parse(JSON.stringify(d)));
      const payload = buildTemplatePayload(d, i.member, [], buildRows(d, pid));
      const msg = await ch.send(payload);
      if (d.threadName) await msg.startThread({ name: d.threadName }).catch(() => {});
      return i.update({ content: `✅ Đã gửi bảng thành công sang ${ch}!`, components: [] });
    }
    if (i.isButton() && i.customId === 'pb_edit') {
      const m = new ModalBuilder().setCustomId('pb_m_edit').setTitle('Sửa Nội Dung Bảng');
      m.addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('t').setLabel('Tiêu đề').setStyle(TextInputStyle.Short)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('d').setLabel('Nội dung chính').setStyle(TextInputStyle.Paragraph))
      );
      return i.showModal(m);
    }
    if (i.isModalSubmit() && i.customId === 'pb_m_edit') {
      const d = getDraft(i.user.id);
      d.title = i.fields.getTextInputValue('t');
      d.description = i.fields.getTextInputValue('d');
      return i.reply(renderPanel(i.user.id));
    }
    if (i.isButton() && i.customId === 'pb_addrole') {
      const rMenu = new RoleSelectMenuBuilder().setCustomId('pb_pickrole').setPlaceholder('Chọn Role muốn gắn...');
      return i.reply({ content: 'Chọn Role:', components: [new ActionRowBuilder().addComponents(rMenu)], ephemeral: true });
    }
    if (i.isRoleSelectMenu() && i.customId === 'pb_pickrole') {
      const rid = i.values[0];
      const role = i.guild.roles.cache.get(rid);
      getDraft(i.user.id).roleBtns.push({ roleId: rid, label: role.name, style: 'Secondary' });
      return i.update({ content: `✅ Đã thêm nút cho role **${role.name}**!`, components: [] });
    }
    if (i.isButton() && i.customId.startsWith('pb_role_')) {
      const rid = i.customId.replace('pb_role_', '');
      const has = i.member.roles.cache.has(rid);
      await (has ? i.member.roles.remove(rid) : i.member.roles.add(rid)).catch(() => {});
      return i.reply({ content: has ? `➖ Đã gỡ <@&${rid}>.` : `➕ Đã nhận <@&${rid}>!`, ephemeral: true });
    }
    if (i.isButton() && i.customId === 'pb_addmenu') {
      const m = new ModalBuilder().setCustomId('pb_m_menu').setTitle('Thêm Mục Vào Menu');
      m.addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('lbl').setLabel('Tên mục hiển thị').setStyle(TextInputStyle.Short)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('info').setLabel('Nội dung khi bấm vào mục này').setStyle(TextInputStyle.Paragraph))
      );
      return i.showModal(m);
    }
    if (i.isModalSubmit() && i.customId === 'pb_m_menu') {
      getDraft(i.user.id).menuOpts.push({ label: i.fields.getTextInputValue('lbl'), info: i.fields.getTextInputValue('info') });
      return i.reply(renderPanel(i.user.id));
    }
    if (i.isStringSelectMenu() && i.customId.startsWith('pb_menu_')) {
      const panel = sentPanels.get(i.customId.replace('pb_menu_', ''));
      const opt = panel?.menuOpts[Number(i.values[0])];
      if (!opt) return i.reply({ content: '⚠️ Bảng này đã cũ, hãy tạo lại!', ephemeral: true });
      return i.reply({ content: `**${opt.label}**\n${opt.info}`, ephemeral: true });
    }
      if (i.isButton() && ['pb_mode', 'pb_sep', 'pb_prev'].includes(i.customId)) {
      const d = getDraft(i.user.id);
      if (i.customId === 'pb_mode') d.mode = d.mode === 'v2' ? 'embed' : 'v2';
      if (i.customId === 'pb_sep') { d.mode = 'v2'; d.blocks.push({ type: 'sep', size: 'large', divider: true }); }
      if (i.customId === 'pb_prev') return i.reply({ ...buildTemplatePayload(d, i.member, [], buildRows(d, 'prev')), ephemeral: true });
      return i.update(renderPanel(i.user.id));
    }

    if (i.isButton() && ['pb_media', 'pb_txt', 'pb_thread'].includes(i.customId)) {
      const m = new ModalBuilder().setCustomId('pb_m_' + i.customId.slice(3)).setTitle('Cấu Hình Chi Tiết');
      const add = (id, lbl, st = TextInputStyle.Short) => m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(lbl).setStyle(st).setRequired(false)));
      if (i.customId === 'pb_media') { add('c', 'Mã màu Hex (#5865F2)'); add('img', 'Link Ảnh Lớn'); add('th', 'Link Ảnh Nhỏ'); add('ft', 'Chữ Footer'); }
      if (i.customId === 'pb_txt') add('tx', 'Nội dung khối văn bản', TextInputStyle.Paragraph);
      if (i.customId === 'pb_thread') add('tr', 'Tên Chủ Đề (Thread)');
      return i.showModal(m);
    }

    if (i.isModalSubmit() && ['pb_m_media', 'pb_m_txt', 'pb_m_thread'].includes(i.customId)) {
      const d = getDraft(i.user.id), g = (k) => i.fields.getTextInputValue(k);
      if (i.customId === 'pb_m_media') { d.color = g('c') || d.color; d.imageUrl = g('img'); d.thumbnailUrl = g('th'); d.footerText = g('ft'); }
      if (i.customId === 'pb_m_txt' && g('tx')) { d.mode = 'v2'; d.blocks.push({ type: 'text', content: g('tx') }); }
      if (i.customId === 'pb_m_thread') d.threadName = g('tr');
      return i.reply(renderPanel(i.user.id));
    }
  });
};
