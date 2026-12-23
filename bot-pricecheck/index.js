const fs = require("fs");
const path = require("path");
const {
  Client,
  GatewayIntentBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  REST,
  Routes,
} = require("discord.js");
require("dotenv").config();

const settings = require("./config/settings");
const catalogStore = require("./services/catalogStore");
const changelogStore = require("./services/changelogStore");
const { saveSettingsToGitHub } = require("./services/githubSync");
const { matchByName, matchByLink, matchByImageBuffer, computeAHash } = require("./services/matcher");
const { buildPanelMessage } = require("./ui/panel");
const { buildQuoteResponse } = require("./ui/quoteEmbed");
const { buildSettingsPanel } = require("./ui/settingsPanel");

const SETTINGS_FILE = path.join(__dirname, "config", "settings.json");

process.on("unhandledRejection", (err) => {
  console.error("[bot-pricecheck] unhandledRejection:", err);
});
process.on("uncaughtException", (err) => {
  console.error("[bot-pricecheck] uncaughtException:", err);
});

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const cooldowns = new Map();
const draftConfigs = new Map();

function readCurrentSettingsJson(guildIdFallback = "") {
  let base = {
    guildId: guildIdFallback || settings.guildId || "",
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

  if (guildIdFallback && !/^\d{17,20}$/.test(String(base.guildId || ""))) {
    base.guildId = guildIdFallback;
  }
  return base;
}

function getDraft(userId, guildId) {
  if (!draftConfigs.has(userId)) {
    draftConfigs.set(userId, readCurrentSettingsJson(guildId));
  }
  return draftConfigs.get(userId);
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
  new SlashCommandBuilder()
    .setName("price-add")
    .setDescription("Thêm/cập nhật món & tự tính pHash ảnh")
    .addStringOption((o) => o.setName("id").setDescription("Mã món").setRequired(true))
    .addStringOption((o) => o.setName("name").setDescription("Tên món").setRequired(true))
    .addIntegerOption((o) => o.setName("log_nitro").setDescription("Giá Log có Nitro").setRequired(true))
    .addIntegerOption((o) => o.setName("log_no_nitro").setDescription("Giá Log không Nitro").setRequired(true))
    .addIntegerOption((o) => o.setName("gift_acc").setDescription("Giá Gift giữ trong acc").setRequired(true))
    .addIntegerOption((o) => o.setName("gift_link").setDescription("Giá Gift nhận link về tk").setRequired(true))
    .addIntegerOption((o) => o.setName("tier").setDescription("Bậc giá 1-17 (tùy chọn)").setRequired(false))
    .addAttachmentOption((o) => o.setName("image").setDescription("Ảnh mẫu").setRequired(false)),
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

  const cfg = readCurrentSettingsJson();
  const validGuildId = /^\d{17,20}$/.test(String(cfg.guildId || "")) ? String(cfg.guildId).trim() : "";

  if (process.env.SKIP_COMMAND_REGISTER !== "true" && settings.token && validGuildId) {
    try {
      const rest = new REST({ version: "10" }).setToken(settings.token);
      await rest.put(Routes.applicationGuildCommands(client.user.id, validGuildId), {
        body: PRICECHECK_COMMANDS,
      });
      console.log("[bot-pricecheck] Slash commands synced.");
    } catch (err) {
      console.error("[bot-pricecheck] register commands failed:", err);
    }
  } else if (!validGuildId) {
    console.warn("[bot-pricecheck] Skip command sync: guildId chưa hợp lệ, dùng /price-config trong server để lưu.");
  }
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const handled = ["price-config", "price-panel", "price-reload", "price-history", "price-add"];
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

      if (interaction.commandName === "price-add") {
        const att = interaction.options.getAttachment("image");
        const tier = interaction.options.getInteger("tier");
        let phash = "";
        let imageUrl = att?.url || "";
        if (att?.url) {
          const res = await fetch(att.url);
          const buf = Buffer.from(await res.arrayBuffer());
          phash = await computeAHash(buf);
        }

        const item = {
          id: interaction.options.getString("id"),
          name: interaction.options.getString("name"),
          imageUrl,
          phash,
          prices: {
            logNitro: interaction.options.getInteger("log_nitro"),
            logNoNitro: interaction.options.getInteger("log_no_nitro"),
            giftAccount: interaction.options.getInteger("gift_acc"),
            giftLink: interaction.options.getInteger("gift_link"),
          },
        };
        if (typeof tier === "number") item.tier = tier;

        catalogStore.upsertItem(item, interaction.user.tag);
        return interaction.reply({ content: "Đã lưu món, cập nhật hash & ghi changelog.", flags: MessageFlags.Ephemeral });
      }
    }

    if (interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu()) {
      if (!interaction.customId.startsWith("pc_cfg_")) return;
      if (!isStaff(interaction.member)) {
        return interaction.reply({ content: "Chỉ Staff/Admin mới được đổi cài đặt.", flags: MessageFlags.Ephemeral });
      }

      const draft = getDraft(interaction.user.id, interaction.guildId);
      draft.guildId = interaction.guildId || draft.guildId;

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
        draft.guildId = interaction.guildId || draft.guildId;

        const res = await saveSettingsToGitHub(
          draft,
          `chore(pricecheck): update settings via /price-config by ${interaction.user.tag}`
        );

        const msg = res.savedGitHub
          ? "✅ Đã lưu `settings.json` local và đẩy lên GitHub thành công."
          : `⚠️ Đã lưu local nhưng chưa đẩy GitHub (${res.reason}).`;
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

      if (interaction.customId === "pc_open_image") {
        const modal = new ModalBuilder().setCustomId("pc_modal_image").setTitle("Tải ảnh check giá");
        const input = new TextInputBuilder()
          .setCustomId("query_image_url")
          .setLabel("Dán URL ảnh (hoặc dùng /price-add để test)")
          .setStyle(TextInputStyle.Short)
          .setRequired(false);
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
        draft.guildId = interaction.guildId || draft.guildId;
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

      if (interaction.customId === "pc_modal_link") {
        const url = interaction.fields.getTextInputValue("query_link");
        const matches = matchByLink(url, items);
        await sendAuditLog(interaction.guild, `🔗 <@${interaction.user.id}> tìm link: ${url}`);
        return interaction.reply({
          ...buildQuoteResponse(matches, "link", tiers),
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.customId === "pc_modal_image") {
        const url = interaction.fields.getTextInputValue("query_image_url")?.trim();
        if (!url) {
          return interaction.reply({
            content: "Chưa có ảnh/URL — hãy dán link ảnh hoặc bấm **Nhập tên**.",
            flags: MessageFlags.Ephemeral,
          });
        }
        const res = await fetch(url);
        const buf = Buffer.from(await res.arrayBuffer());
        const matches = await matchByImageBuffer(buf, items);
        await sendAuditLog(interaction.guild, `🖼 <@${interaction.user.id}> check ảnh`);
        return interaction.reply({
          ...buildQuoteResponse(matches, "ảnh", tiers),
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

if (!settings.token) {
  console.error("[bot-pricecheck] Missing DISCORD_TOKEN / PRICECHECK_TOKEN");
  process.exit(1);
}

client.login(settings.token);
