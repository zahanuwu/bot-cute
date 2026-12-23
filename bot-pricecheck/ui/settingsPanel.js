const {
  EmbedBuilder,
  ActionRowBuilder,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
} = require("discord.js");

function parseColor(hex) {
  const clean = String(hex || "#FF7EB6").trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(clean) ? Number.parseInt(clean, 16) : 0xff7eb6;
}

function buildSettingsPanel(cfg) {
  const staffText =
    Array.isArray(cfg.staffRoleIds) && cfg.staffRoleIds.length
      ? cfg.staffRoleIds.map((id) => `<@&${id}>`).join(", ")
      : "Chưa chọn (chỉ Admin/Owner)";

  const embed = new EmbedBuilder()
    .setColor(parseColor(cfg.embedColor))
    .setTitle("Gain & I · Cài đặt Bot Check Giá")
    .setDescription(
      [
        `**Guild ID:** \`${cfg.guildId || "Chưa có"}\``,
        `**Kênh bảng:** ${cfg.panelChannelId ? `<#${cfg.panelChannelId}>` : "Chưa chọn"}`,
        `**Kênh log:** ${cfg.auditLogChannelId ? `<#${cfg.auditLogChannelId}>` : "Tắt"}`,
        `**Role Staff:** ${staffText}`,
        `**Link Ticket:** ${cfg.ticketChannelUrl || "Chưa điền"}`,
        `**Cooldown:** ${cfg.cooldownSeconds ?? 5}s | **Màu:** \`${cfg.embedColor || "#FF7EB6"}\``,
      ].join("\n")
    );

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId("pc_cfg_panel_channel")
          .setPlaceholder("Chọn kênh đăng bảng check giá")
          .addChannelTypes(ChannelType.GuildText)
      ),
      new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId("pc_cfg_log_channel")
          .setPlaceholder("Chọn kênh gửi log tra cứu")
          .addChannelTypes(ChannelType.GuildText)
      ),
      new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId("pc_cfg_staff_roles")
          .setPlaceholder("Chọn role Staff")
          .setMinValues(0)
          .setMaxValues(10)
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("pc_cfg_edit_meta")
          .setLabel("Sửa Ticket / Màu / Cooldown")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("pc_cfg_save_github")
          .setLabel("Lưu lên GitHub")
          .setStyle(ButtonStyle.Success)
      ),
    ],
  };
}

module.exports = { buildSettingsPanel };
