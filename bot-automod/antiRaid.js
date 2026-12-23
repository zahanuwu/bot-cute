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
  AuditLogEvent,
  MessageFlags,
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

const DEFAULT_ANTI_NUKE = Object.freeze({
  enabled: false,
  actionLimit: 3, // số hành động phá hoại trong cửa sổ thời gian
  windowSec: 15,
  punishment: "strip", // "strip" | "kick" | "ban"
  whitelistIds: [],
});

const ACTION_ORDER = ["quarantine", "kick", "lockdown"];
const NUKE_PUNISH_ORDER = ["strip", "kick", "ban"];

function createAntiRaidModule({
  client: initialClient = null,
  config,
  saveConfig,
  getLogChannelId,
  getBypassChannelIds,
  getBypassRoleIds,
}) {
  let client = initialClient;
  let listenersAttached = false;

  const joinTracker = new Map(); // guildId -> number[]
  const nukeTracker = new Map(); // `${guildId}:${executorId}` -> number[]

  function ensureConfig() {
    config.antiRaid = {
      ...DEFAULT_ANTI_RAID,
      ...(config.antiRaid || {}),
      lockedChannels: Array.isArray(config.antiRaid?.lockedChannels)
        ? [...config.antiRaid.lockedChannels]
        : [],
    };
    config.antiNuke = {
      ...DEFAULT_ANTI_NUKE,
      ...(config.antiNuke || {}),
      whitelistIds: Array.isArray(config.antiNuke?.whitelistIds)
        ? [...config.antiNuke.whitelistIds]
        : [],
    };
    return { ar: config.antiRaid, an: config.antiNuke };
  }

  function getBypassChannelSet(guild) {
    const ids = new Set();
    const logId =
      typeof getLogChannelId === "function" ? getLogChannelId() : config.logChannelId;
    const bypassList =
      typeof getBypassChannelIds === "function"
        ? getBypassChannelIds()
        : config.bypass?.channelIds || config.bypassChannelIds || [];

    if (logId) ids.add(logId);
    for (const id of bypassList) if (id) ids.add(id);
    if (guild?.publicUpdatesChannelId) ids.add(guild.publicUpdatesChannelId);
    if (guild?.rulesChannelId) ids.add(guild.rulesChannelId);
    return ids;
  }

  function isWhitelistedMember(guild, member) {
    if (!member) return false;
    if (member.id === guild.ownerId || member.id === client?.user?.id) return true;
    const { an } = ensureConfig();
    if (an.whitelistIds.includes(member.id)) return true;

    const bypassRoles =
      typeof getBypassRoleIds === "function"
        ? getBypassRoleIds()
        : config.bypass?.roleIds || config.bypassRoleIds || [];
    return bypassRoles.some((rId) => member.roles?.cache?.has(rId));
  }

  async function sendLog(guild, text) {
    const logId =
      typeof getLogChannelId === "function" ? getLogChannelId() : config.logChannelId;
    if (!logId || !guild) return;
    const ch = guild.channels.cache.get(logId);
    if (ch?.isTextBased()) {
      await ch.send(text).catch(() => null);
    }
  }

  function buildPanelPayload() {
    const { ar, an } = ensureConfig();
    const embed = new EmbedBuilder()
      .setColor(ar.enabled || an.enabled ? 0xff70a6 : 0x95a5a6)
      .setTitle("🛡️ ANTI-RAID & ANTI-NUKE • GAIN & I")
      .setDescription(
        [
          "**[Anti-Raid]**",
          `• Trạng thái: **${ar.enabled ? "BẬT" : "TẮT"}**`,
          `• Ngưỡng join: **${ar.joinLimit}** người / **${ar.windowSec}s**`,
          `• Tuổi acc tối thiểu: **${ar.minAccountDays}** ngày`,
          `• Hành động: \`${ar.action}\``,
          `• Role cách ly: ${ar.quarantineRoleId ? `<@&${ar.quarantineRoleId}>` : "Chưa đặt"}`,
          `• Kênh đang khóa: **${ar.lockedChannels.length}**`,
          "",
          "**[Anti-Nuke]**",
          `• Trạng thái: **${an.enabled ? "BẬT" : "TẮT"}**`,
          `• Ngưỡng phá hoại: **${an.actionLimit}** thao tác / **${an.windowSec}s**`,
          `• Hình phạt: \`${an.punishment}\``,
          "• Bảo vệ: xóa/tạo kênh, xóa/tạo role, tạo webhook, ban/kick hàng loạt",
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
        .setLabel("Ngưỡng Raid")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("ar_cycle_action")
        .setLabel("Đổi xử lý Raid")
        .setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("an_toggle")
        .setLabel(an.enabled ? "Tắt Anti-Nuke" : "Bật Anti-Nuke")
        .setStyle(an.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("an_modal_thresholds")
        .setLabel("Ngưỡng Nuke")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("an_cycle_punish")
        .setLabel("Đổi phạt Nuke")
        .setStyle(ButtonStyle.Secondary)
    );

    const row3 = new ActionRowBuilder().addComponents(
      new RoleSelectMenuBuilder()
        .setCustomId("ar_quarantine_role")
        .setPlaceholder("Chọn Role cách ly (quarantine)")
        .setMinValues(1)
        .setMaxValues(1)
    );

    const row4 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("ar_lockdown")
        .setLabel("Lockdown")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("ar_unlock")
        .setLabel("Unlock")
        .setStyle(ButtonStyle.Success)
    );

    return { embeds: [embed], components: [row1, row2, row3, row4] };
  }

  function buildPanelButton() {
    return new ButtonBuilder()
      .setCustomId("ar_panel")
      .setLabel("Anti-Raid/Nuke")
      .setStyle(ButtonStyle.Primary);
  }

  async function applyLockdown(guild) {
    const { ar } = ensureConfig();
    const bypass = getBypassChannelSet(guild);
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
    const { ar } = ensureConfig();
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

  async function recordNukeAction(guild, auditType, label) {
    const { an } = ensureConfig();
    if (!an.enabled || !guild) return;

    const logs = await guild.fetchAuditLogs({ type: auditType, limit: 1 }).catch(() => null);
    const entry = logs?.entries?.first();
    if (!entry) return;

    if (Date.now() - entry.createdTimestamp > 5000) return;

    const executor = entry.executor;
    if (!executor) return;

    const member = await guild.members.fetch(executor.id).catch(() => null);
    if (isWhitelistedMember(guild, member)) return;

    const key = `${guild.id}:${executor.id}`;
    const now = Date.now();
    const windowMs = an.windowSec * 1000;
    const recent = (nukeTracker.get(key) || []).filter((t) => now - t <= windowMs);
    recent.push(now);
    nukeTracker.set(key, recent);

    if (recent.length < an.actionLimit) return;

    nukeTracker.delete(key);

    let resultText = `\`${an.punishment}\``;
    if (an.punishment === "ban") {
      const ok = await guild.members
        .ban(executor.id, { reason: `Anti-Nuke: ${label}` })
        .then(() => true)
        .catch(() => false);
      resultText = ok ? "đã BAN" : "BAN thất bại (kiểm tra thứ tự role bot)";
    } else if (an.punishment === "kick" && member) {
      const ok = await member
        .kick(`Anti-Nuke: ${label}`)
        .then(() => true)
        .catch(() => false);
      resultText = ok ? "đã KICK" : "KICK thất bại (kiểm tra thứ tự role bot)";
    } else if (member) {
      const safeRoles = member.roles.cache.filter(
        (r) =>
          !r.permissions.has("Administrator") &&
          !r.permissions.has("ManageChannels") &&
          !r.permissions.has("ManageRoles") &&
          !r.permissions.has("ManageWebhooks") &&
          !r.permissions.has("BanMembers") &&
          !r.permissions.has("KickMembers")
      );
      const ok = await member.roles
        .set([...safeRoles.keys()], `Anti-Nuke: ${label}`)
        .then(() => true)
        .catch(() => false);
      resultText = ok ? "đã tước role nguy hiểm" : "tước role thất bại (kiểm tra thứ tự role bot)";
    }

    await sendLog(
      guild,
      `🚨 **Anti-Nuke** phát hiện <@${executor.id}> (\`${label}\` ${recent.length}/${an.actionLimit} lần trong ${an.windowSec}s) → ${resultText}.`
    );
  }

  async function handleInteraction(interaction) {
    if (interaction.isButton() && interaction.customId === "ar_panel") {
      await interaction.reply({ ...buildPanelPayload(), flags: MessageFlags.Ephemeral });
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_toggle") {
      const { ar } = ensureConfig();
      ar.enabled = !ar.enabled;
      saveConfig();
      await interaction.update(buildPanelPayload());
      return true;
    }

    if (interaction.isButton() && interaction.customId === "an_toggle") {
      const { an } = ensureConfig();
      an.enabled = !an.enabled;
      saveConfig();
      await interaction.update(buildPanelPayload());
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_cycle_action") {
      const { ar } = ensureConfig();
      ar.action = ACTION_ORDER[(ACTION_ORDER.indexOf(ar.action) + 1) % ACTION_ORDER.length];
      saveConfig();
      await interaction.update(buildPanelPayload());
      return true;
    }

    if (interaction.isButton() && interaction.customId === "an_cycle_punish") {
      const { an } = ensureConfig();
      an.punishment =
        NUKE_PUNISH_ORDER[(NUKE_PUNISH_ORDER.indexOf(an.punishment) + 1) % NUKE_PUNISH_ORDER.length];
      saveConfig();
      await interaction.update(buildPanelPayload());
      return true;
    }

    if (interaction.isRoleSelectMenu() && interaction.customId === "ar_quarantine_role") {
      const { ar } = ensureConfig();
      ar.quarantineRoleId = interaction.values[0] || null;
      saveConfig();
      await interaction.update(buildPanelPayload());
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_modal_thresholds") {
      const { ar } = ensureConfig();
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

    if (interaction.isButton() && interaction.customId === "an_modal_thresholds") {
      const { an } = ensureConfig();
      const modal = new ModalBuilder()
        .setCustomId("an_thresholds_modal")
        .setTitle("Ngưỡng Anti-Nuke");
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("actionLimit")
            .setLabel("Số thao tác tối đa (vd: 3)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setValue(String(an.actionLimit))
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId("windowSec")
            .setLabel("Trong bao nhiêu giây (vd: 15)")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setValue(String(an.windowSec))
        )
      );
      await interaction.showModal(modal);
      return true;
    }

        if (interaction.isModalSubmit() && interaction.customId === "ar_thresholds_modal") {
      const { ar } = ensureConfig();
      ar.joinLimit = Math.max(2, Number(interaction.fields.getTextInputValue("joinLimit")) || 5);
      ar.windowSec = Math.max(3, Number(interaction.fields.getTextInputValue("windowSec")) || 10);
      ar.minAccountDays = Math.max(
        0,
        Number(interaction.fields.getTextInputValue("minAccountDays")) || 7
      );
      await saveConfig();
      await interaction.reply({
        content: `✅ Đã lưu Anti-Raid: **${ar.joinLimit} người / ${ar.windowSec}s**, acc ≥ **${ar.minAccountDays} ngày**.`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    if (interaction.isModalSubmit() && interaction.customId === "an_thresholds_modal") {
      const { an } = ensureConfig();
      an.actionLimit = Math.max(2, Number(interaction.fields.getTextInputValue("actionLimit")) || 3);
      an.windowSec = Math.max(5, Number(interaction.fields.getTextInputValue("windowSec")) || 15);
      await saveConfig();
      await interaction.reply({
        content: `✅ Đã lưu Anti-Nuke: **${an.actionLimit} thao tác / ${an.windowSec}s**.`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_lockdown") {
      await interaction.deferUpdate();
      const count = await applyLockdown(interaction.guild);
      await sendLog(
        interaction.guild,
        `🔒 **Lockdown thủ công** bởi <@${interaction.user.id}> — đã khóa **${count}** kênh.`
      );
      await interaction.editReply(buildPanelPayload());
      return true;
    }

    if (interaction.isButton() && interaction.customId === "ar_unlock") {
      await interaction.deferUpdate();
      const count = await releaseLockdown(interaction.guild);
      await sendLog(
        interaction.guild,
        `🔓 **Unlock thủ công** bởi <@${interaction.user.id}> — đã mở **${count}** kênh.`
      );
      await interaction.editReply(buildPanelPayload());
      return true;
    }

    return false;
  }

  function attachClient(discordClient) {
    client = discordClient;
    if (!client || listenersAttached) return;
    listenersAttached = true;

    client.on("guildMemberAdd", async (member) => {
      const { ar } = ensureConfig();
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
        resultText = ok ? "đã kick" : "kick thất bại";
      } else if (ar.action === "quarantine") {
        if (ar.quarantineRoleId) {
          const ok = await member.roles.set([ar.quarantineRoleId]).then(() => true).catch(() => false);
          resultText = ok ? `đã cách ly (<@&${ar.quarantineRoleId}>)` : "cách ly thất bại";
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

    client.on("channelDelete", (ch) =>
      recordNukeAction(ch.guild, AuditLogEvent.ChannelDelete, "xóa kênh")
    );
    client.on("channelCreate", (ch) =>
      recordNukeAction(ch.guild, AuditLogEvent.ChannelCreate, "tạo kênh")
    );
    client.on("roleDelete", (role) =>
      recordNukeAction(role.guild, AuditLogEvent.RoleDelete, "xóa role")
    );
    client.on("roleCreate", (role) =>
      recordNukeAction(role.guild, AuditLogEvent.RoleCreate, "tạo role")
    );
    client.on("webhookUpdate", (ch) =>
      recordNukeAction(ch.guild, AuditLogEvent.WebhookCreate, "tạo webhook")
    );
    client.on("guildBanAdd", (ban) =>
      recordNukeAction(ban.guild, AuditLogEvent.MemberBanAdd, "ban thành viên")
    );
    client.on("guildMemberRemove", (member) =>
      recordNukeAction(member.guild, AuditLogEvent.MemberKick, "kick thành viên")
    );
  }

  // Nếu có truyền sẵn client lúc khởi tạo thì gắn luôn
  if (client) {
    attachClient(client);
  }

  return {
    ensureConfig,
    attachClient,
    buildPanelButton,
    buildPanelPayload,
    handleInteraction,
  };
}

module.exports = { createAntiRaidModule };
