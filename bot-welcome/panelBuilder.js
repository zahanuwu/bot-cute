const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
  TextInputStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  ChannelType, SlashCommandBuilder, PermissionFlagsBits
} = require('discord.js');
const drafts = new Map();

function buildPanelRows(draft, panelId) {
  const rows = [];
  if (draft.roleBtns.length > 0) {
    const btnRow = new ActionRowBuilder();
    draft.roleBtns.slice(0, 5).forEach((b) => {
      const btn = new ButtonBuilder().setCustomId(`pbr_${b.roleId}`).setLabel(b.label).setStyle(b.style || ButtonStyle.Secondary);
      if (b.emoji) btn.setEmoji(b.emoji);
      btnRow.addComponents(btn);
    });
    rows.push(btnRow);
  }
  if (draft.menuOpts.length > 0) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`pbm_${panelId}`)
      .setPlaceholder(draft.menuPlaceholder || 'Chọn một mục bên dưới...')
      .addOptions(draft.menuOpts.slice(0, 25).map((o, i) => ({
        label: o.label,
        description: o.description || undefined,
        value: String(i),
      })));
    rows.push(new ActionRowBuilder().addComponents(menu));
  }
  return rows;
}
