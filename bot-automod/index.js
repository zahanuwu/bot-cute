try {
  require("dotenv").config();
} catch (_) {}

const fs = require("fs");
const path = require("path");
const http = require("http");
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  SlashCommandBuilder,
  REST,
  Routes,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ChannelType,
  MessageFlags,
  AutoModerationRuleTriggerType,
  AutoModerationRuleEventType,
  AutoModerationActionType
} = require("discord.js");
const { findAllKeywordMatches } = require("./detector");

const configPath = path.join(__dirname, "config.json");
const keywordsPath = path.join(__dirname, "keywords.json");

const defaultConfig = {
  brandName: "Gain & I",
  logChannelId: "",
  embedColors: { warn1: 16750266, warn2: 16733525, warn3: 13369344 },
  delivery: { replyInChannel: true, autoDeleteEmbedSec: 12, deleteOriginalIfPresent: true },
  escalation: { windowMinutes: 30, warn2TimeoutSec: 300, warn3TimeoutSec: 1800 },
  bypass: { channelIds: [], roleIds: [] },
  toggles: { checkMessageUpdate: true, checkAutoModExecution: true }
};

const defaultKeywords = {
  whitelistPhrases: ["combo gain & i", "voucher g&i"],
  rules: [{ banned: "youtube", allowed: "yt / ytb", aliases: ["y0utube", "y.t", "y-t", "ytb"] }]
};

const config = fs.existsSync(configPath)
  ? { ...defaultConfig, ...JSON.parse(fs.readFileSync(configPath, "utf8")) }
  : { ...defaultConfig };
let keywords = fs.existsSync(keywordsPath)
  ? { ...defaultKeywords, ...JSON.parse(fs.readFileSync(keywordsPath, "utf8")) }
  : { ...defaultKeywords };

const strikeMap = new Map();

function saveJsonWithBackup(filePath, prefix, data) {
  const backupDir = path.join(__dirname, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const serialized = JSON.stringify(data, null, 2);
  fs.writeFileSync(path.join(backupDir, `${prefix}-${Date.now()}.json`), serialized);
  fs.writeFileSync(filePath, serialized);
}

function saveConfig() {
  saveJsonWithBackup(configPath, "config", config);
  saveConfigToGitHub();
}

async function saveKeywords() {
  saveJsonWithBackup(keywordsPath, "keywords", keywords);
}

const { createAntiRaidModule } = require("./antiRaid");
const antiRaid = createAntiRaidModule({
  config,
  saveConfig,
  getLogChannelId: () => config.logChannelId,
  getBypassChannelIds: () => config.bypass?.channelIds || [],
  getBypassRoleIds: () => config.bypass?.roleIds || [],
});
antiRaid.ensureConfig();

function getAuthEnv() {
  return {
    token: process.env.AUTOMOD_DISCORD_TOKEN || process.env.DISCORD_TOKEN,
    clientId: process.env.AUTOMOD_CLIENT_ID || process.env.CLIENT_ID,
    guildId: process.env.AUTOMOD_GUILD_ID || process.env.GUILD_ID
  };
}

function getStrike(userId) {
  const windowMs = (config.escalation?.windowMinutes || 30) * 60 * 1000;
  const now = Date.now();
  const prev = strikeMap.get(userId);
  const count = prev && now - prev.lastAt <= windowMs ? prev.count + 1 : 1;
  strikeMap.set(userId, { count, lastAt: now });
  return count;
}

function splitWordItems(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  return String(value || "")
    .split(/[\/,|]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function formatWordBlock(label, value) {
  const items = Array.from(new Set(splitWordItems(value)));
  if (items.length === 0) return `${label} \`không xác định\``;
  if (items.length >= 3) {
    return `${label}\n${items.map((item) => `\`${item}\``).join("\n")}`;
  }
  return `${label} ${items.map((item) => `\`${item}\``).join(", ")}`;
}

function buildGainEmbed({ bannedWords, allowedWords, strike }) {
  const color =
    strike >= 3
      ? config.embedColors.warn3
      : strike === 2
        ? config.embedColors.warn2
        : config.embedColors.warn1;

  const bannedBlock = formatWordBlock("✘ **Từ bị cấm:**", bannedWords);
  const allowedBlock = formatWordBlock("♡ **Từ được phép:**", allowedWords);

  return new EmbedBuilder()
    .setColor(color)
    .setDescription(
      [
        "<a:mochi:1584958514869313566>・**THÔNG BÁO TỪ KHÓA**",
        "Từ bạn vừa sử dụng hiện **không được phép** xuất hiện trong server G&I",
        bannedBlock,
        allowedBlock,
        "Vui lòng sử dụng từ thay thế khác để tiếp tục trò chuyện nhé<a:gi_tim_xoay:1584971937896071390>"
      ].join("\n")
    )
    .setFooter({ text: `${config.brandName} • Lần vi phạm: ${strike}` });
}

function buildPanelPayload() {
  const logCh = config.logChannelId ? `<#${config.logChannelId}>` : "Chưa đặt";
  const bypassChs = config.bypass?.channelIds?.length
    ? config.bypass.channelIds.map((id) => `<#${id}>`).join(", ")
    : "Chưa đặt";
  const bypassRoles = config.bypass?.roleIds?.length
    ? config.bypass.roleIds.map((id) => `<@&${id}>`).join(", ")
    : "Chưa đặt";

  const embed = new EmbedBuilder()
    .setColor(config.embedColors.warn1)
    .setTitle("⚙️ BẢNG CÀI ĐẶT • GAIN & I AUTOMOD")
    .setDescription("Chọn kênh, role bypass và bật/tắt tính năng. Mọi thay đổi tự lưu vào `config.json`.")
    .addFields(
      { name: "🧾 Kênh Log từ khóa", value: logCh, inline: false },
      { name: "📢 Kênh Bypass", value: bypassChs, inline: false },
      { name: "🛡️ Role Bypass", value: bypassRoles, inline: false },
      {
        name: "🔧 Công tắc",
        value: [
          `• Check sửa tin nhắn: **${config.toggles.checkMessageUpdate ? "BẬT" : "TẮT"}**`,
          `• Hook AutoMod đỏ: **${config.toggles.checkAutoModExecution ? "BẬT" : "TẮT"}**`,
          `• Reply embed: **${config.delivery.replyInChannel ? "BẬT" : "TẮT"}**`
        ].join("\n"),
        inline: false
      }
    )
    .setFooter({ text: `${config.brandName} • Auto-save config.json` });

  const rowLog = new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId("am_set_log_channel")
      .setPlaceholder("Chọn kênh Log từ khóa")
      .setChannelTypes(ChannelType.GuildText)
      .setMinValues(1)
      .setMaxValues(1)
  );

  const rowBypassCh = new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId("am_set_bypass_channels")
      .setPlaceholder("Chọn các kênh Bypass")
      .setChannelTypes(ChannelType.GuildText)
      .setMinValues(0)
      .setMaxValues(10)
  );

  const rowBypassRole = new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder()
      .setCustomId("am_set_bypass_roles")
      .setPlaceholder("Chọn các Role Bypass")
      .setMinValues(0)
      .setMaxValues(10)
  );

  const rowButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("am_toggle_update")
      .setLabel(`Sửa tin: ${config.toggles.checkMessageUpdate ? "BẬT" : "TẮT"}`)
      .setStyle(config.toggles.checkMessageUpdate ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("am_toggle_automod")
      .setLabel(`AutoMod đỏ: ${config.toggles.checkAutoModExecution ? "BẬT" : "TẮT"}`)
      .setStyle(config.toggles.checkAutoModExecution ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("am_toggle_reply")
      .setLabel(`Reply embed: ${config.delivery.replyInChannel ? "ON" : "OFF"}`)
      .setStyle(config.delivery.replyInChannel ? ButtonStyle.Success : ButtonStyle.Secondary),
    antiRaid.buildPanelButton()
  );

  return { embeds: [embed], components: [rowLog, rowBypassCh, rowBypassRole, rowButtons] };
}

function isBypassed(member, channelId) {
  if (config.bypass?.channelIds?.includes(channelId)) return true;
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  return (config.bypass?.roleIds || []).some((rId) => member.roles?.cache?.has(rId));
}

async function applyEscalation(member, strike) {
  if (!member?.moderatable) return;
  if (strike === 2 && config.escalation?.warn2TimeoutSec) {
    await member.timeout(config.escalation.warn2TimeoutSec * 1000, "Vi phạm từ khóa lần 2").catch(() => {});
  } else if (strike >= 3 && config.escalation?.warn3TimeoutSec) {
    await member.timeout(config.escalation.warn3TimeoutSec * 1000, "Vi phạm từ khóa lần 3+").catch(() => {});
  }
}

async function handleViolation({ guild, channel, author, member, content, source, matches, autoDeleteSec }) {
  if (!guild || !author || author.bot) return;
  if (isBypassed(member, channel?.id)) return;

  const hitList = matches?.length ? matches : findAllKeywordMatches(content, keywords);
  if (hitList.length === 0 && source !== "automod") return;

  const bannedWords =
    hitList.length > 0 ? hitList.map((h) => h.banned_word) : [content || "không xác định"];
  const allowedWords =
    hitList.length > 0
      ? hitList.flatMap((h) => splitWordItems(h.allowed_word))
      : ["viết tắt / lách hợp lệ"];

  const strike = getStrike(author.id);
  await applyEscalation(member, strike);

  const embed = buildGainEmbed({ bannedWords, allowedWords, strike });

let sent = null;
if (config.delivery?.replyInChannel && channel?.isTextBased()) {
  sent = await channel.send({
    content: `<@${author.id}>`,
    embeds: [embed]
  }).catch(() => null);
}

const deleteSec = Number(
  autoDeleteSec ?? config.delivery?.autoDeleteEmbedSec ?? 5
);
if (sent && deleteSec > 0) {
  setTimeout(() => {
    sent.delete().catch(() => null);
  }, deleteSec * 1000);
}

  const logChannelId = config.logChannelId || process.env.KEYWORD_LOG_CHANNEL_ID;
  if (logChannelId) {
    const logCh = await guild.channels.fetch(logChannelId).catch(() => null);
    if (logCh?.isTextBased()) {
      await logCh
        .send({
          content: `🧾 **Keyword Log (${source})** • User: <@${author.id}> (\`${author.id}\`) • Kênh: <#${channel?.id}> • Mức: **${strike}** • Từ: \`${bannedWords.join(", ")}\``
        })
        .catch(() => {});
    }
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.AutoModerationExecution
  ]
});

const commands = [
  new SlashCommandBuilder()
    .setName("automod-panel")
    .setDescription("Mở bảng Embed cài đặt kênh & công tắc AutoMod (tự lưu)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("keyword")
    .setDescription("Quản lý bộ lọc từ khóa Gain & I")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Thêm cặp từ cấm - từ được phép")
        .addStringOption((o) => o.setName("banned").setDescription("Từ cấm").setRequired(true))
        .addStringOption((o) => o.setName("allowed").setDescription("Từ được phép").setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName("remove")
        .setDescription("Xóa từ cấm")
        .addStringOption((o) => o.setName("banned").setDescription("Từ cấm").setRequired(true))
    )
    .addSubcommand((s) => s.setName("list").setDescription("Xem danh sách từ khóa"))
    .addSubcommand((s) =>
      s.setName("sync-automod").setDescription("Đồng bộ danh sách từ cấm lên Discord AutoMod")
    )
];
const GH_TOKEN = process.env.GITHUB_TOKEN;
const GH_REPO = process.env.GITHUB_REPO || "zahanuwu/bot-cute";
const GH_BRANCH = process.env.GITHUB_BRANCH || "bot-state";
const GH_CONFIG_PATH =
  process.env.GITHUB_CONFIG_PATH || "bot-automod/state/config.json";

let githubConfigSha = null;
let saveTimer = null;

async function loadConfigFromGitHub() {
  if (!GH_TOKEN) return;
  const url = `https://api.github.com/repos/${GH_REPO}/contents/${GH_CONFIG_PATH}?ref=${GH_BRANCH}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "bot-automod",
    },
  }).catch(() => null);

  if (!res || !res.ok) return;
  const data = await res.json();
  githubConfigSha = data.sha;

  const decoded = Buffer.from(data.content, "base64").toString("utf8");
  const remoteConfig = JSON.parse(decoded);
  config = { ...config, ...remoteConfig };
  console.log("[bot-automod] Đã tải config từ GitHub branch:", GH_BRANCH);
}

function saveConfigToGitHub() {
  if (!GH_TOKEN) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const url = `https://api.github.com/repos/${GH_REPO}/contents/${GH_CONFIG_PATH}`;
    const content = Buffer.from(
      JSON.stringify(config, null, 2),
      "utf8"
    ).toString("base64");

    const res = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${GH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "bot-automod",
      },
      body: JSON.stringify({
        message: "chore(automod): save config state",
        content,
        branch: GH_BRANCH,
        ...(githubConfigSha ? { sha: githubConfigSha } : {}),
      }),
    }).catch(() => null);

    if (res && res.ok) {
      const data = await res.json();
      githubConfigSha = data.content?.sha || githubConfigSha;
      console.log("[bot-automod] Đã lưu config lên GitHub.");
    } else {
      console.error("[bot-automod] Lưu config lên GitHub thất bại.");
    }
  }, 1500);
}
const GH_KEYWORDS_PATH =
  process.env.GITHUB_KEYWORDS_PATH || "bot-automod/state/keywords.json";
let githubKeywordsSha = null;

async function getGitHubFileSha(filePath) {
  if (!GH_TOKEN) return null;
  const url = `https://api.github.com/repos/${GH_REPO}/contents/${filePath}?ref=${GH_BRANCH}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "bot-automod",
    },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const data = await res.json().catch(() => null);
  return data?.sha || null;
}

async function saveKeywordsToGitHub(commitMessage = "chore(automod): save keywords") {
  if (!GH_TOKEN) return;
  const url = `https://api.github.com/repos/${GH_REPO}/contents/${GH_KEYWORDS_PATH}`;
  const content = Buffer.from(JSON.stringify(keywords, null, 2), "utf8").toString("base64");

  if (!githubKeywordsSha) {
    githubKeywordsSha = await getGitHubFileSha(GH_KEYWORDS_PATH);
  }

  let res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "bot-automod",
    },
    body: JSON.stringify({
      message: commitMessage,
      content,
      branch: GH_BRANCH,
      ...(githubKeywordsSha ? { sha: githubKeywordsSha } : {}),
    }),
  }).catch(() => null);

  if (res && res.status === 409) {
    githubKeywordsSha = await getGitHubFileSha(GH_KEYWORDS_PATH);
    res = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${GH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "bot-automod",
      },
      body: JSON.stringify({
        message: commitMessage,
        content,
        branch: GH_BRANCH,
        ...(githubKeywordsSha ? { sha: githubKeywordsSha } : {}),
      }),
    }).catch(() => null);
  }

  if (res && res.ok) {
    const data = await res.json().catch(() => null);
    githubKeywordsSha = data?.content?.sha || githubKeywordsSha;
    console.log("[bot-automod] Đã lưu keywords lên GitHub.");
  } else {
    console.error("[bot-automod] Lưu keywords lên GitHub thất bại:", res?.status);
  }
}

async function loadKeywordsFromGitHub() {
  if (!GH_TOKEN) return;
  const url = `https://api.github.com/repos/${GH_REPO}/contents/${GH_KEYWORDS_PATH}?ref=${GH_BRANCH}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "bot-automod",
    },
  }).catch(() => null);

  if (!res || !res.ok) return;
  const data = await res.json().catch(() => null);
  if (!data?.content) return;
  githubKeywordsSha = data.sha || githubKeywordsSha;

  const decoded = Buffer.from(data.content, "base64").toString("utf8");
  const remoteKeywords = JSON.parse(decoded);
  keywords = { ...keywords, ...remoteKeywords };
  console.log("[bot-automod] Đã tải keywords từ GitHub branch:", GH_BRANCH);
}
client.once("clientReady", async () => {
  await loadConfigFromGitHub();
  await loadKeywordsFromGitHub();
  antiRaid.attachClient(client);
const { token, clientId, guildId } = getAuthEnv();
  if (token && clientId && guildId) {
    const rest = new REST({ version: "10" }).setToken(token);
    await rest
      .put(Routes.applicationGuildCommands(clientId, guildId), {
        body: commands.map((c) => c.toJSON())
      })
      .catch((err) => console.error("[bot-automod] Register slash error:", err));
  }
  console.log(`[bot-automod] Online: ${client.user.tag}`);
});

client.on("messageCreate", async (message) => {
  if (!message.guild || message.author?.bot) return;
  const matches = findAllKeywordMatches(message.content, keywords);
  if (matches.length === 0) return;
  if (config.delivery?.deleteOriginalIfPresent) await message.delete().catch(() => {});
  await handleViolation({
    guild: message.guild,
    channel: message.channel,
    author: message.author,
    member: message.member,
    content: message.content,
    source: "messageCreate",
    matches,
    autoDeleteSec: Number(config.delivery?.autoDeleteEmbedSec ?? 5),
  });
});

client.on("messageUpdate", async (_oldMsg, newMsg) => {
  if (!config.toggles?.checkMessageUpdate || !newMsg.guild || newMsg.author?.bot) return;
  const content = newMsg.content || (await newMsg.fetch().catch(() => null))?.content;
  if (!content) return;
  const matches = findAllKeywordMatches(content, keywords);
  if (matches.length === 0) return;
  if (config.delivery?.deleteOriginalIfPresent) await newMsg.delete().catch(() => {});
  await handleViolation({
    guild: newMsg.guild,
    channel: newMsg.channel,
    author: newMsg.author,
    member: newMsg.member,
    content,
    source: "messageUpdate",
    matches,
    autoDeleteSec: Number(config.delivery?.autoDeleteEmbedSec ?? 5),
  });
});

client.on("autoModerationActionExecution", async (execution) => {
  if (!config.toggles?.checkAutoModExecution || !execution.guild) return;
  const guild = execution.guild;
  const member = await guild.members.fetch(execution.userId).catch(() => null);
  const channel = execution.channelId
    ? await guild.channels.fetch(execution.channelId).catch(() => null)
    : null;
  await handleViolation({
    guild,
    channel,
    author: member?.user || { id: execution.userId, bot: false },
    member,
    autoDeleteSec: Number(config.delivery?.autoDeleteEmbedSec ?? 5),
    content: execution.content || execution.matchedContent || "",
    source: "automod"
  });
});

client.on("interactionCreate", async (interaction) => {
  if (await antiRaid.handleInteraction(interaction)) return;
  if (interaction.isChatInputCommand() && interaction.commandName === "automod-panel") {
    return interaction.reply({ ...buildPanelPayload(), flags: MessageFlags.Ephemeral });
  }
  if (interaction.isChannelSelectMenu()) {
    if (interaction.customId === "am_set_log_channel") {
      config.logChannelId = interaction.values[0];
      await saveConfig();
      return interaction.update(buildPanelPayload());
    }
    if (interaction.customId === "am_set_bypass_channels") {
      config.bypass = config.bypass || { channelIds: [], roleIds: [] };
      config.bypass.channelIds = interaction.values;
      await saveConfig();
      return interaction.update(buildPanelPayload());
    }
  }
  if (interaction.isRoleSelectMenu() && interaction.customId === "am_set_bypass_roles") {
    config.bypass = config.bypass || { channelIds: [], roleIds: [] };
    config.bypass.roleIds = interaction.values;
    await saveConfig();
    return interaction.update(buildPanelPayload());
  }
  if (interaction.isButton()) {
    if (interaction.customId === "am_toggle_update") {
      config.toggles = config.toggles || {};
      config.toggles.checkMessageUpdate = !config.toggles.checkMessageUpdate;
      await saveConfig();
      return interaction.update(buildPanelPayload());
    }
    if (interaction.customId === "am_toggle_automod") {
      config.toggles = config.toggles || {};
      config.toggles.checkAutoModExecution = !config.toggles.checkAutoModExecution;
      await saveConfig();
      return interaction.update(buildPanelPayload());
    }
    if (interaction.customId === "am_toggle_reply") {
      config.delivery = config.delivery || {};
      config.delivery.replyInChannel = !config.delivery.replyInChannel;
      await saveConfig();
      return interaction.update(buildPanelPayload());
    }
  }
  if (!interaction.isChatInputCommand() || interaction.commandName !== "keyword") return;
  const sub = interaction.options.getSubcommand();
    if (sub === "add") {
    const banned = interaction.options.getString("banned", true).trim().toLowerCase();
    const allowedRaw = interaction.options.getString("allowed", true).trim();
    const newItems = splitWordItems(allowedRaw);

    const existing = keywords.rules.find((r) => r.banned === banned);
    let finalAllowed = newItems;
    if (existing) {
      const oldItems = splitWordItems(existing.allowed);
      finalAllowed = Array.from(new Set([...oldItems, ...newItems]));
      existing.allowed = finalAllowed;
    } else {
      keywords.rules.push({ banned, allowed: finalAllowed, aliases: [] });
    }

    await saveKeywords();
    if (typeof saveKeywordsToGitHub === "function") {
      await saveKeywordsToGitHub(`chore(automod): add keyword ${banned}`).catch((err) =>
        console.error("[bot-automod] saveKeywordsToGitHub add error:", err)
      );
    }
    return interaction.reply({
      content: `Đã lưu \`${banned}\` → \`${finalAllowed.join(", ")}\`.`,
      flags: MessageFlags.Ephemeral,
    });
  }
  if (sub === "remove") {
    const banned = interaction.options.getString("banned", true).trim().toLowerCase();
    keywords.rules = keywords.rules.filter((r) => r.banned !== banned);
    await saveKeywords();
    if (typeof saveKeywordsToGitHub === "function") {
      await saveKeywordsToGitHub(`chore(automod): remove keyword ${banned}`).catch((err) =>
        console.error("[bot-automod] saveKeywordsToGitHub remove error:", err)
      );
    }
    return interaction.reply({ content: `Đã xóa \`${banned}\`.`, flags: MessageFlags.Ephemeral });
  }
  if (sub === "list") {
    const lines =
      keywords.rules
        .map((r) => {
          const allowedText = Array.isArray(r.allowed) ? r.allowed.join(", ") : r.allowed;
          return `• \`${r.banned}\` → \`${allowedText}\``;
        })
        .join("\n") || "Trống";
    return interaction.reply({ content: lines.slice(0, 1900), flags: MessageFlags.Ephemeral });
  }
  if (sub === "sync-automod") {
    const guild = interaction.guild;
    if (!guild) return;

    const rawTerms = keywords.rules.flatMap((r) => [
      r.banned,
      ...(Array.isArray(r.aliases) ? r.aliases : []),
    ]);

    const keywordFilter = Array.from(
      new Set(
        rawTerms
          .map((t) => String(t || "").trim().toLowerCase())
          .filter((t) => t.length >= 2 && t.length <= 60)
      )
    ).slice(0, 100);

    const ruleName = "G&I Keyword Guard";
    const customMessage =
      "Vui lòng viết tắt hoặc lách tên mặt hàng theo quy định G&I.";

    const rules = await guild.autoModerationRules.fetch().catch(() => null);
    const customRules = rules
      ? rules.filter((r) => r.triggerType === AutoModerationRuleTriggerType.Keyword)
      : [];

  let target = customRules.find((r) => r.name === ruleName) || null;

  const actions = [
    {
      type: AutoModerationActionType.BlockMessage,
      metadata: { customMessage }
    }
  ];

  if (keywordFilter.length === 0) {
    return interaction.reply({
      content: "Không có từ khóa hợp lệ (2–60 ký tự) để đồng bộ lên AutoMod.",
      flags: MessageFlags.Ephemeral
    });
  }

  if (target) {
    await target.edit({
      name: ruleName,
      enabled: true,
      triggerMetadata: { keywordFilter },
      actions
    });
  } else {
    target = await guild.autoModerationRules.create({
      name: ruleName,
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: { keywordFilter },
      actions,
      enabled: true,
      reason: "Sync Gain & I custom keywords"
    });
  }

  return interaction.reply({
    content: `Đã đồng bộ ${keywordFilter.length} từ vào rule tùy chỉnh **${target.name}**.`,
    flags: MessageFlags.Ephemeral
  });
}
});

const port = Number(process.env.PORT || 3002);
http.createServer((_req, res) => res.end("ok")).listen(port);

process.on("uncaughtException", (err) => console.error("[bot-automod] uncaughtException:", err));
process.on("unhandledRejection", (err) => console.error("[bot-automod] unhandledRejection:", err));

const { token } = getAuthEnv();
if (!token) {
  console.error("[bot-automod] Missing AUTOMOD_DISCORD_TOKEN / DISCORD_TOKEN");
  process.exit(1);
}
client.login(token);
