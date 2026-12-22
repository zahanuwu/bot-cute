const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  RoleSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
} = require("discord.js");

const DEFAULT_ANTI_RAID = Object.freeze({
  enabled: false,
  joinLimit: 5,
  windowSec: 10,
  minAccountDays: 7,
  action: "quarantine", // "quarantine" | "kick" | "lockdown"
  quarantineRoleId: null,
  lockedChannels: [],
});

const ACTION_ORDER = ["quarantine", "kick", "lockdown"];

function createAntiRaidModule({ client, config, saveConfig, getLogChannelId, getBypassChannelIds }) {
  const joinTracker = new Map(); // guildId -> number[]

  function ensureConfig() {
    config.antiRaid = {
      ...DEFAULT_ANTI_RAID,
      ...(config.antiRaid || {}),
      lockedChannels: Array.isArray(config.antiRaid?.lockedChannels)
        ? [...config.antiRaid.lockedChannels]
        : [],
    };
    return config.antiRaid;
  }

  function getBypassSet(guild) {
    const ids = new Set();
    const logId = typeof getLogChannelId === "function" ? getLogChannelId() : config.logChannelId;
    const bypassList =
      typeof getBypassChannelIds === "function"
        ? getBypassChannelIds()
        : config.bypassChannelIds || [];

    if (logId) ids.add(logId);
    for (const id of bypassList) {
      if (id) ids.add(id);
    }
    if (guild?.publicUpdatesChannelId) ids.add(guild.publicUpdatesChannelId);
    if (guild?.rulesChannelId) ids.add(guild.rulesChannelId);
    return ids;
  }

  function buildPanelPayload(guild) {
    const ar = ensureConfig();
    const embed = new EmbedBuilder()
      .setColor(ar.enabled ? 0xff70a6 : 0x95a5a6)
      .setTitle("🛡️ CÀI ĐẶT ANTI-RAID • GAIN & I")
      .setDescription(
        [
          `• **Trạng thái:** ${ar.enabled ? "BẬT" : "TẮT"}`,
          `• **Ngưỡng join:** ${ar.joinLimit} người / ${ar.windowSec}s`,
          `• **Tuổi acc tối thiểu:** ${ar.minAccountDays} ngày`,
          `• **Hành động:** \`${ar.action}\``,
          `• **Role cách ly:** ${ar.quarantineRoleId ? `<@&${ar.quarantineRoleId}>` : "Chưa đặt"}`,
          `• **Kênh đang khóa:** ${ar.lockedChannels.length}`,
        ].join("\n")
      )
      .setFooter({ text: "Gain & I • Đồng bộ config.json (bot-state)" });

    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("ar_toggle")
        .setLabel(ar.enabled ? "Tắt Anti-Raid" : "Bật Anti-Raid")
        .setStyle(ar.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("ar_modal_thresholds")
        .setLabel("Sửa ngưỡng")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("ar_cycle_action")
        .setLabel("Đổi hành động")
        .setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
      new RoleSelectMenuBuilder()
        .setCustomId("ar_quarantine_role")
        .setPlaceholder("Chọn Role cách ly (quarantine)")
        .setMinValues(1)
        .setMaxValues(1)
    );

    const row3 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("ar_lockdown")
        .setLabel("Lockdown")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("ar_unlock")
        .setLabel("Unlock")
        .setStyle(ButtonStyle.Success)
    );

    return { embeds: [embed], components: [row1, row2, row3] };
  }

  async function applyLockdown(guild) {
    const ar = ensureConfig();
    const bypass = getBypassSet(guild);
    const locked = [];

    for (const [, ch] of guild.channels.cache) {
      if (
        !ch.isTextBased() ||
        ch.isThread?.() ||
        ch.type === ChannelType.GuildCategory ||
        bypass.has(ch.id)
      ) {
        continue;
      }
      const ok = await ch.permissionOverwrites
        .edit(guild.roles.everyone, { SendMessages: false })
        .then(() => true)
        .catch(() => false);
      if (ok) locked.push(ch.id);
    }

    ar.lockedChannels = locked;
    saveConfig();
    return locked.length;
  }

  async function releaseLockdown(guild) {
    const ar = ensureConfig();
    let unlocked = 0;

    for (const id of ar.lockedChannels) {
      const ch = guild.channels.cache.get(id);
      if (!ch?.permissionOverwrites) continue;
      const ok = await ch.permissionOverwrites
        .edit(guild.roles.everyone, { SendMessages: null })
        .then(() => true)
        .catch(() => false);
      if (ok) unlocked++;
    }

    ar.lockedChannels = [];
    saveConfig();
    return unlocked;
  }

  async function sendLog(guild, text) {
    const logId = typeof getLogChannelId === "function" ? getLogChannelId() : config.logChannelId;
    if (!logId) return;
    const ch = guild.channels.cache.get(logId);
    if (ch?.isTextBased()) {
      await ch.send(text).catch(() => null);
    }
  }

  function buildPanelButton() {
    return new ButtonBuilder()
      .setCustomId("ar_panel")
      .setLabel("Anti-Raid")
      .setStyle(ButtonStyle.Primary);
  }

  async function handleInteraction(interaction) {
    if (interaction.isButton() && interaction.customId === "ar_panel") {
      await interaction.reply({
        ...buildPanelPayload(interaction.guild),
        ephemeral: true,
      });
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_toggle") {
      const ar = ensureConfig();
      ar.enabled = !ar.enabled;
      saveConfig();
      await interaction.update(buildPanelPayload(interaction.guild));
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_cycle_action") {
      const ar = ensureConfig();
      const idx = ACTION_ORDER.indexOf(ar.action);
      ar.action = ACTION_ORDER[(idx + 1) % ACTION_ORDER.length];
      saveConfig();
      await interaction.update(buildPanelPayload(interaction.guild));
      return true;
    }

    if (interaction.isRoleSelectMenu() && interaction.customId === "ar_quarantine_role") {
      const ar = ensureConfig();
      ar.quarantineRoleId = interaction.values[0] || null;
      saveConfig();
      await interaction.update(buildPanelPayload(interaction.guild));
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_modal_thresholds") {
      const ar = ensureConfig();
      const modal = new ModalBuilder()
        .setCustomId("ar_thresholds_modal")
        .setTitle("Ngưỡng Anti-Raid");

      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("joinLimit")
            .setLabel("Số người join (vd: 5)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setValue(String(ar.joinLimit))
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("windowSec")
            .setLabel("Trong bao nhiêu giây (vd: 10)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setValue(String(ar.windowSec))
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("minAccountDays")
            .setLabel("Tuổi tài khoản tối thiểu (ngày)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setValue(String(ar.minAccountDays))
        )
      );

      await interaction.showModal(modal);
      return true;
    }

    if (interaction.isModalSubmit() && interaction.customId === "ar_thresholds_modal") {
      const ar = ensureConfig();
      ar.joinLimit = Math.max(2, Number(interaction.fields.getTextInputValue("joinLimit")) || 5);
      ar.windowSec = Math.max(3, Number(interaction.fields.getTextInputValue("windowSec")) || 10);
      ar.minAccountDays = Math.max(
        0,
        Number(interaction.fields.getTextInputValue("minAccountDays")) || 7
      );
      saveConfig();
      await interaction.reply({
        content: `✅ Đã lưu ngưỡng: **${ar.joinLimit} người / ${ar.windowSec}s**, acc ≥ **${ar.minAccountDays} ngày**.`,
        ephemeral: true,
      });
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_lockdown") {
      await interaction.deferUpdate();
      const count = await applyLockdown(interaction.guild);
      await sendLog(interaction.guild, `🔒 **Lockdown thủ công** bởi <@${interaction.user.id}> — đã khóa **${count}** kênh.`);
      await interaction.editReply(buildPanelPayload(interaction.guild));
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_unlock") {
      await interaction.deferUpdate();
      const count = await releaseLockdown(interaction.guild);
      await sendLog(interaction.guild, `🔓 **Unlock thủ công** bởi <@${interaction.user.id}> — đã mở **${count}** kênh.`);
      await interaction.editReply(buildPanelPayload(interaction.guild));
      return true;
    }

    return false;
  }

  client.on("guildMemberAdd", async (member) => {
    const ar = ensureConfig();
    if (!ar.enabled || member.user.bot) return;

    const now = Date.now();
    const windowMs = ar.windowSec * 1000;
    const recent = (joinTracker.get(member.guild.id) || []).filter((t) => now - t <= windowMs);
    recent.push(now);
    joinTracker.set(member.guild.id, recent);

    const accountAgeDays = (now - member.user.createdTimestamp) / 86_400_000;
    const isSpike = recent.length >= ar.joinLimit;
    const isYoung = ar.minAccountDays > 0 && accountAgeDays < ar.minAccountDays;
    if (!isSpike && !isYoung) return;

    let resultText = `\`${ar.action}\``;
    if (ar.action === "kick") {
      const ok = await member.kick("Anti-Raid auto kick").then(() => true).catch(() => false);
      resultText = ok ? "đã kick" : "kick thất bại (kiểm tra role bot)";
    } else if (ar.action === "quarantine") {
      if (ar.quarantineRoleId) {
        const ok = await member.roles.set([ar.quarantineRoleId]).then(() => true).catch(() => false);
        resultText = ok ? `đã cách ly (<@&${ar.quarantineRoleId}>)` : "cách ly thất bại (kiểm tra thứ tự role)";
      } else {
        resultText = "chưa chọn role cách ly";
      }
    } else if (ar.action === "lockdown" && isSpike) {
      const lockedCount = await applyLockdown(member.guild);
      resultText = `đã lockdown **${lockedCount}** kênh`;
    }

    await sendLog(
      member.guild,
      `🛡️ **Anti-Raid** phát hiện <@${member.id}> (acc ${accountAgeDays.toFixed(1)} ngày, join ${recent.length}/${ar.joinLimit} trong ${ar.windowSec}s) → ${resultText}.`
    );
  });

  return {
    ensureConfig,
    buildPanelButton,
    buildPanelPayload,
    handleInteraction,
  };
}

module.exports = { createAntiRaidModule };
