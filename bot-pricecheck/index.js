process.on("uncaughtException", (err) => {
  if (err && (err.code === "UND_ERR_CONNECT_TIMEOUT" || err.name === "ConnectTimeoutError")) {
    console.warn("[bot-pricecheck] network timeout ignored:", err.message);
    return;
  }
  console.error("[bot-pricecheck] fatal uncaughtException:", err);
});
const fs = require("fs");
const path = require("path");
const { Client, GatewayIntentBits, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, REST, Routes, LabelBuilder, FileUploadBuilder } = require("discord.js");
require("dotenv").config();

const settings = require("./config/settings");
const catalogStore = require("./services/catalogStore");
const changelogStore = require("./services/changelogStore");
const { saveSettingsToGitHub } = require("./services/githubSync");
const {matchByName, matchByLink, matchByImageBuffer, computeAHash, visionPickCandidateMulti} = require("./services/matcher");

function extractLinkKeys(raw) {
  const text = String(raw || "").trim();
  const clean = text.split("?")[0].toLowerCase();
  const skus = [...clean.matchAll(/(\d{16,22})/g)].map((m) => m[1]);
  const hashes = [...clean.matchAll(/([a-f0-9]{16,32})/gi)].map((m) => m[1].toLowerCase());
  const slug = clean.split("/").pop() || "";
  return { clean, skus, hashes, slug };
}
function googleLikeRank(query, items) {
  const q = String(query || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").trim();
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  if (!tokens.length) return [];
  return (Array.isArray(items) ? items : [])
    .map((it) => {
      if (!it) return null;
      const name = String(it.displayName || it.name || it.id || "").toLowerCase();
      const aliases = Array.isArray(it.aliases) ? it.aliases.join(" ").toLowerCase() : "";
      const cat = String(it.category || "").toLowerCase();
      let score = 0;
      if (name === q) score += 100;
      if (name.includes(q)) score += 45;
      for (const t of tokens) {
        if (name.includes(t)) score += 14;
        else if (aliases.includes(t)) score += 10;
        else if (cat.includes(t)) score += 5;
      }
      if (it.isCombo) score -= 8;
      return score > 0 ? { it, score } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.it);
}
function matchLinkWithFallback(rawUrl, catalogItems, primaryMatches) {
  if (Array.isArray(primaryMatches) && primaryMatches.length > 0) return primaryMatches;
  const { clean, skus, hashes, slug } = extractLinkKeys(rawUrl);
  if (!clean) return [];
  const list = Array.isArray(catalogItems) ? catalogItems : [];
  const direct = list.filter((it) => {
    if (!it) return false;
    const hay = [it.id, it.skuId, it.shopUrl, it.discordUrl, it.url, it.imageUrl, ...(Array.isArray(it.urls) ? it.urls : [])]
      .filter(Boolean).join(" ").toLowerCase();
    if (hay.includes(clean)) return true;
    if (skus.some((s) => String(it.skuId || it.id || "").includes(s))) return true;
    if (hashes.some((h) => hay.includes(h))) return true;
    return false;
  }).slice(0, 5);
  if (direct.length) return direct;
  return googleLikeRank(slug.replace(/[-_]+/g, " "), list);
}
const { buildPanelMessage } = require("./ui/panel");
const { buildQuoteResponse } = require("./ui/quoteEmbed");
const { buildSettingsPanel } = require("./ui/settingsPanel");

const SETTINGS_FILE = path.join(__dirname, "config", "settings.json");
const PENDING_HASH_FILE = path.join(__dirname, "data", "pending-hash.json");

process.on("unhandledRejection", (err) => {
  console.error("[bot-pricecheck] unhandledRejection:", err);
});
process.on("uncaughtException", (err) => {
  console.error("[bot-pricecheck] uncaughtException:", err);
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const cooldowns = new Map();
const draftConfigs = new Map();
const pendingImageThreads = new Map(); // threadId -> { userId, expiresAt }

function isSnowflake(v) {
  return /^\d{17,20}$/.test(String(v || "").trim());
}

function readCurrentSettingsJson(guildIdFallback = "") {
  let base = {
    guildId: isSnowflake(guildIdFallback) ? String(guildIdFallback).trim() : "",
    panelChannelId: settings.panelChannelId || "",
    ticketChannelUrl: settings.ticketChannelUrl || "https://discord.com",
    auditLogChannelId: settings.auditLogChannelId || "",
    staffRoleIds: Array.isArray(settings.staffRoleIds) ? [...settings.staffRoleIds] : [],
    cooldownSeconds: Math.max(0, Math.round((settings.cooldownMs || 5000) / 1000)),
    embedColor: `#${(settings.embedColor ?? 0xff7eb6).toString(16).padStart(6, "0").toUpperCase()}`,
  };

  if (fs.existsSync(SETTINGS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")) || {};
      base = { ...base, ...parsed };
    } catch {}
  }

  if (!isSnowflake(base.guildId)) {
    base.guildId = isSnowflake(guildIdFallback) ? String(guildIdFallback).trim() : "";
  }
  return base;
}

function getDraft(userId, guildId) {
  if (!draftConfigs.has(userId)) {
    draftConfigs.set(userId, readCurrentSettingsJson(guildId));
  }
  return draftConfigs.get(userId);
}

function applySettingsToRuntime(cfg) {
  if (isSnowflake(cfg.guildId)) settings.guildId = String(cfg.guildId).trim();
  settings.panelChannelId = cfg.panelChannelId || "";
  settings.ticketChannelUrl = cfg.ticketChannelUrl || "https://discord.com";
  settings.auditLogChannelId = cfg.auditLogChannelId || "";
  settings.staffRoleIds = Array.isArray(cfg.staffRoleIds) ? [...cfg.staffRoleIds] : [];
  const cd = Number(cfg.cooldownSeconds);
  settings.cooldownMs = (Number.isFinite(cd) && cd >= 0 ? cd : 5) * 1000;
  const hex = String(cfg.embedColor || "#FF7EB6").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    settings.embedColor = Number.parseInt(hex, 16);
  }
}

function savePendingHash(entry) {
  try {
    fs.mkdirSync(path.dirname(PENDING_HASH_FILE), { recursive: true });
    let queue = [];
    if (fs.existsSync(PENDING_HASH_FILE)) {
      queue = JSON.parse(fs.readFileSync(PENDING_HASH_FILE, "utf8")) || [];
    }
    queue.push(entry);
    fs.writeFileSync(PENDING_HASH_FILE, JSON.stringify(queue.slice(-500), null, 2), "utf8");
  } catch (err) {
    console.warn("[bot-pricecheck] savePendingHash failed:", err.message);
  }
}

const PRICECHECK_COMMANDS = [
  new SlashCommandBuilder()
    .setName("price-config")
    .setDescription("Mở bảng cài đặt kênh/role/ticket & lưu lên GitHub"),
  new SlashCommandBuilder()
    .setName("price-panel")
    .setDescription("Đăng bảng check giá 3 nút vào kênh hiện tại"),
  new SlashCommandBuilder()
    .setName("price-reload")
    .setDescription("Reload catalog.json + tiers.json không cần restart"),
  new SlashCommandBuilder()
    .setName("price-history")
    .setDescription("Xem 5 thay đổi gần nhất của kho giá"),
].map((c) => c.toJSON());

function isStaff(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  const current = readCurrentSettingsJson(member.guild?.id);
  const roles = current.staffRoleIds || settings.staffRoleIds || [];
  return roles.some((id) => member.roles?.cache?.has(id));
}

function checkCooldown(userId) {
  const now = Date.now();
  const exp = cooldowns.get(userId) || 0;
  if (now < exp) return Math.ceil((exp - now) / 1000);
  cooldowns.set(userId, now + settings.cooldownMs);
  return 0;
}

async function sendAuditLog(guild, text) {
  const current = readCurrentSettingsJson(guild?.id);
  const logId = current.auditLogChannelId || settings.auditLogChannelId;
  if (!logId || !guild) return;
  const ch = await guild.channels.fetch(logId).catch(() => null);
  if (ch?.isTextBased()) {
    await ch.send({ content: text }).catch(() => {});
  }
}

client.once("ready", async () => {
  console.log(`[bot-pricecheck] Online: ${client.user.tag}`);

  return; // Disabled: use scripts/sync-commands.js

  const cfg = readCurrentSettingsJson();
  const rest = new REST({ version: "10" }).setToken(settings.token);

  try {
    const body = PRICECHECK_COMMANDS.map((c) => (typeof c.toJSON === "function" ? c.toJSON() : c));
    const existingCmds = await rest.get(Routes.applicationCommands(client.user.id)).catch(() => []);
    const entryPointCmd = Array.isArray(existingCmds) ? existingCmds.find((cmd) => cmd && cmd.type === 4) : null;
    const mergedBody = entryPointCmd ? [...body, entryPointCmd] : body;
    await rest.put(Routes.applicationCommands(client.user.id), { body: mergedBody });
    console.log("[bot-pricecheck] Global commands synced.");
  } catch (err) {
    console.error("[bot-pricecheck] register commands failed:", err?.rawError || err);
  }
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const handled = ["price-config", "price-panel", "price-reload", "price-history"];
      if (!handled.includes(interaction.commandName)) return;

      if (!isStaff(interaction.member)) {
        return interaction.reply({ content: "Chỉ Staff/Admin mới dùng được lệnh này.", flags: MessageFlags.Ephemeral });
      }

      if (interaction.commandName === "price-config") {
        const draft = readCurrentSettingsJson(interaction.guildId);
        draftConfigs.set(interaction.user.id, { ...draft });
        return interaction.reply({
          ...buildSettingsPanel(draft),
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.commandName === "price-panel") {
        await interaction.channel.send(buildPanelMessage());
        return interaction.reply({ content: "Đã đăng bảng check giá.", flags: MessageFlags.Ephemeral });
      }

      if (interaction.commandName === "price-reload") {
        const data = catalogStore.reload(interaction.user.tag);
        return interaction.reply({
          content: `Đã reload ${data.items.length} món & ghi lịch sử.`,
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.commandName === "price-history") {
        const recent = changelogStore.getRecent(5);
        const text = recent.length
          ? recent.map((e) => `• \`${e.timestamp}\` **${e.action}** \`${e.target || "-"}\` — ${e.summary}`).join("\n")
          : "Chưa có lịch sử thay đổi.";
        return interaction.reply({ content: text, flags: MessageFlags.Ephemeral });
      }
    }

    if (interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu()) {
      if (!interaction.customId.startsWith("pc_cfg_")) return;
      if (!isStaff(interaction.member)) {
        return interaction.reply({ content: "Chỉ Staff/Admin mới được đổi cài đặt.", flags: MessageFlags.Ephemeral });
      }

      const draft = getDraft(interaction.user.id, interaction.guildId);
      if (isSnowflake(interaction.guildId)) draft.guildId = String(interaction.guildId).trim();

      if (interaction.customId === "pc_cfg_panel_channel") {
        draft.panelChannelId = interaction.values[0] || "";
      } else if (interaction.customId === "pc_cfg_log_channel") {
        draft.auditLogChannelId = interaction.values[0] || "";
      } else if (interaction.customId === "pc_cfg_staff_roles") {
        draft.staffRoleIds = interaction.values || [];
      }

      return interaction.update(buildSettingsPanel(draft));
    }

    if (interaction.isButton()) {
      if (interaction.customId === "pc_cfg_edit_meta") {
        if (!isStaff(interaction.member)) {
          return interaction.reply({ content: "Chỉ Staff/Admin mới được sửa.", flags: MessageFlags.Ephemeral });
        }
        const draft = getDraft(interaction.user.id, interaction.guildId);
        const modal = new ModalBuilder().setCustomId("pc_cfg_modal_meta").setTitle("Sửa Ticket / Màu / Cooldown");
        const ticketInput = new TextInputBuilder()
          .setCustomId("ticket_url")
          .setLabel("Link kênh Ticket")
          .setStyle(TextInputStyle.Short)
          .setValue(String(draft.ticketChannelUrl || "https://discord.com"))
          .setRequired(true);
        const colorInput = new TextInputBuilder()
          .setCustomId("embed_color")
          .setLabel("Màu Embed Hex (VD: #FF7EB6)")
          .setStyle(TextInputStyle.Short)
          .setValue(String(draft.embedColor || "#FF7EB6"))
          .setRequired(true);
        const cdInput = new TextInputBuilder()
          .setCustomId("cooldown_sec")
          .setLabel("Cooldown (giây)")
          .setStyle(TextInputStyle.Short)
          .setValue(String(draft.cooldownSeconds ?? 5))
          .setRequired(true);

        modal.addComponents(
          new ActionRowBuilder().addComponents(ticketInput),
          new ActionRowBuilder().addComponents(colorInput),
          new ActionRowBuilder().addComponents(cdInput)
        );
        return interaction.showModal(modal);
      }

      if (interaction.customId === "pc_cfg_save_github") {
        if (!isStaff(interaction.member)) {
          return interaction.reply({ content: "Chỉ Staff/Admin mới được lưu.", flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const draft = getDraft(interaction.user.id, interaction.guildId);
        if (isSnowflake(interaction.guildId)) draft.guildId = String(interaction.guildId).trim();

        const res = await saveSettingsToGitHub(
          draft,
          `chore(pricecheck): update settings via /price-config by ${interaction.user.tag}`
        );
        applySettingsToRuntime(res.settings || draft);

        const msg = res.savedGitHub
          ? "✅ Đã lưu `settings.json`, áp dụng ngay & đẩy lên GitHub thành công."
          : `⚠️ Đã lưu & áp dụng local nhưng chưa đẩy GitHub (${res.reason}).`;
        return interaction.editReply({ content: msg });
      }

      if (!interaction.customId.startsWith("pc_")) return;

      const waitSec = checkCooldown(interaction.user.id);
      if (waitSec > 0 && !interaction.customId.startsWith("pc_confirm_")) {
        return interaction.reply({
          content: `Đợi ${waitSec}s rồi bấm lại nhé.`,
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.customId === "pc_open_image") {
        const fileUpload = new FileUploadBuilder()
          .setCustomId("decor_file")
          .setRequired(true);
        const label = new LabelBuilder()
          .setLabel("Ảnh/file decor Discord")
          .setFileUploadComponent(fileUpload);
        const modal = new ModalBuilder()
          .setCustomId("pc_modal_image")
          .setTitle("Check giá bằng ảnh decor")
          .addLabelComponents(label);
        return interaction.showModal(modal);
      }

      if (interaction.customId === "pc_open_name") {
        const modal = new ModalBuilder().setCustomId("pc_modal_name").setTitle("Tìm giá theo tên");
        const input = new TextInputBuilder()
          .setCustomId("query_name")
          .setLabel("Tên / từ khóa món")
          .setStyle(TextInputStyle.Short)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return interaction.showModal(modal);
      }

      if (interaction.customId === "pc_open_link") {
        const modal = new ModalBuilder().setCustomId("pc_modal_link").setTitle("Tìm giá theo link");
        const input = new TextInputBuilder()
          .setCustomId("query_link")
          .setLabel("Dán link ảnh hoặc link món")
          .setStyle(TextInputStyle.Short)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return interaction.showModal(modal);
      }

      if (interaction.customId.startsWith("pc_confirm_yes:")) {
        const itemId = interaction.customId.split(":")[1];
        catalogStore.boostTrust(itemId, 1, interaction.user.tag);
        await sendAuditLog(interaction.guild, `✅ <@${interaction.user.id}> xác nhận đúng món \`${itemId}\``);
        return interaction.reply({ content: "Đã ghi nhận xác nhận đúng.", flags: MessageFlags.Ephemeral });
      }

      if (interaction.customId.startsWith("pc_confirm_no:")) {
        const itemId = interaction.customId.split(":")[1];
        catalogStore.boostTrust(itemId, -1, interaction.user.tag);
        const modal = new ModalBuilder().setCustomId("pc_modal_name").setTitle("Sửa tên món cần tìm");
        const input = new TextInputBuilder()
          .setCustomId("query_name")
          .setLabel("Nhập lại tên món")
          .setStyle(TextInputStyle.Short)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return interaction.showModal(modal);
      }
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId === "pc_cfg_modal_meta") {
        const draft = getDraft(interaction.user.id, interaction.guildId);
        if (isSnowflake(interaction.guildId)) draft.guildId = String(interaction.guildId).trim();
        draft.ticketChannelUrl = interaction.fields.getTextInputValue("ticket_url").trim();
        const hexRaw = interaction.fields.getTextInputValue("embed_color").trim().replace(/^#/, "");
        draft.embedColor = /^[0-9a-fA-F]{6}$/.test(hexRaw) ? `#${hexRaw.toUpperCase()}` : "#FF7EB6";
        const cd = Number(interaction.fields.getTextInputValue("cooldown_sec").trim());
        draft.cooldownSeconds = Number.isFinite(cd) && cd >= 0 ? cd : 5;

        return interaction.reply({
          ...buildSettingsPanel(draft),
          content: "Đã cập nhật bản nháp — bấm **Lưu lên GitHub** để ghi file.",
          flags: MessageFlags.Ephemeral,
        });
      }

      if (!interaction.customId.startsWith("pc_modal_")) return;

      const items = catalogStore.getItems();
      const tiers = catalogStore.getTiers();

      if (interaction.customId === "pc_modal_name") {
        const q = interaction.fields.getTextInputValue("query_name");
        const matches = matchByName(q, items);
        await sendAuditLog(interaction.guild, `🔎 <@${interaction.user.id}> tìm tên: "${q}"`);
        return interaction.reply({
          ...buildQuoteResponse(matches, "tên", tiers),
          flags: MessageFlags.Ephemeral,
        });
      }


      if (interaction.customId === "pc_modal_image") {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const rawFiles =
          interaction.fields?.fields?.get("decor_file")?.attachments ||
          interaction.fields?.getUploadedFiles?.("decor_file");
        const attachment =
          rawFiles?.first?.() || (Array.isArray(rawFiles) ? rawFiles[0] : null);
        if (!attachment?.url) {
          return interaction.editReply({ content: "Chưa nhận được file ảnh từ modal." });
        }
        const res = await fetch(attachment.url);
        const buf = Buffer.from(await res.arrayBuffer());
        let matches = await matchByImageBuffer(buf, catalogStore.getItems());
        if (typeof visionPickCandidateMulti === 'function' && (!matches || matches.length === 0 || (matches[0]?.dist ?? 99) >= Number(process.env.VISION_MIN_DIST || 14))) {
          const pool = (matches && matches.length ? matches : catalogStore.getItems().slice(0, 8));
          const picked = await visionPickCandidateMulti(buf, pool).catch(() => null);
          if (picked?.candidate) {
            const chosen = picked.candidate.item || picked.candidate;
            matches = [chosen, ...matches.filter((m) => (m?.id || m?.skuId) !== (chosen?.id || chosen?.skuId))].slice(0, 5);
          }
        }
        if (!matches.length && typeof computeAHash === "function" && typeof savePendingHash === "function") {
          const phash = await computeAHash(buf).catch(() => "");
          savePendingHash({
            id: `pending-${Date.now()}`,
            name: attachment.name || "decor-pending",
            imageUrl: attachment.url,
            url: attachment.url,
            phash,
            userId: interaction.user.id,
            createdAt: new Date().toISOString(),
          });
        }
        await sendAuditLog(interaction.guild, `🖼 <@${interaction.user.id}> check ảnh (modal)`);
        return interaction.editReply(buildQuoteResponse(matches, "ảnh", catalogStore.getTiers()));
      }
      if (interaction.customId === "pc_modal_link") {
        const url = interaction.fields.getTextInputValue("query_link");
        const matches = matchLinkWithFallback(url, items, matchByLink(url, items));
        await sendAuditLog(interaction.guild, `🔗 <@${interaction.user.id}> tìm link: ${url}`);
        return interaction.reply({
          ...buildQuoteResponse(matches, "link", tiers),
          flags: MessageFlags.Ephemeral,
        });
      }
    }
  } catch (err) {
    console.error("[bot-pricecheck] error:", err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction
        .reply({
          content: "Có lỗi tạm thời khi xử lý yêu cầu, thử lại sau nhé.",
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }
  }
});

client.on("messageCreate", async (message) => {
  try {
    if (message.author.bot) return;
    const session = pendingImageThreads.get(message.channel.id);
    if (!session) return;

    if (Date.now() > session.expiresAt) {
      pendingImageThreads.delete(message.channel.id);
      return;
    }
    if (message.author.id !== session.userId) return;

    const attachment = message.attachments.find(
      (a) => (a.contentType || "").startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(a.name || "")
    );
    if (!attachment) {
      await message.reply("Chưa thấy file ảnh — hãy gửi kèm ảnh decor nhé.");
      return;
    }

    const res = await fetch(attachment.url);
    const buf = Buffer.from(await res.arrayBuffer());
    const items = catalogStore.getItems();
    const tiers = catalogStore.getTiers();
    let matches = await matchByImageBuffer(buf, items);
    if (typeof visionPickCandidateMulti === 'function' && (!matches || matches.length === 0 || (matches[0]?.dist ?? 99) >= Number(process.env.VISION_MIN_DIST || 14))) {
      const pool519 = (matches && matches.length ? matches : items.slice(0, 8));
      const picked = await visionPickCandidateMulti(buf, pool519).catch(() => null);
      if (picked?.candidate) {
        const chosen = picked.candidate.item || picked.candidate;
        matches = [chosen, ...matches.filter((m) => (m?.id || m?.skuId) !== (chosen?.id || chosen?.skuId))].slice(0, 5);
      }
    }

    if (!matches || matches.length === 0) {
      const phash = await computeAHash(buf).catch(() => "");
      savePendingHash({
        id: `pending-${Date.now()}`,
        name: attachment.name || "decor-pending",
        imageUrl: attachment.url,
        url: attachment.url,
        phash,
        userId: message.author.id,
        createdAt: new Date().toISOString(),
      });
    }

    await sendAuditLog(message.guild, `🖼 <@${message.author.id}> check ảnh decor trong <#${message.channel.id}>`);
    await message.reply(buildQuoteResponse(matches, "ảnh", tiers));

    pendingImageThreads.delete(message.channel.id);
    setTimeout(() => {
      message.channel.setArchived(true).catch(() => {});
    }, 30_000);
  } catch (err) {
    console.error("[bot-pricecheck] image thread error:", err);
    await message.reply("Có lỗi khi đọc/so khớp ảnh, thử gửi lại ảnh khác nhé.").catch(() => {});
  }
});

if (!settings.token) {
  console.error("[bot-pricecheck] Missing DISCORD_TOKEN / PRICECHECK_TOKEN");
  process.exit(1);
}

client.login(settings.token);
