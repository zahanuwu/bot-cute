const {
  Client,
  GatewayIntentBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  MessageFlags,
  SlashCommandBuilder,
  REST,
  Routes,
} = require("discord.js");
require("dotenv").config();

const settings = require("./config/settings");
const catalogStore = require("./services/catalogStore");
const changelogStore = require("./services/changelogStore");
const { matchByName, matchByLink, matchByImageBuffer, computeAHash } = require("./services/matcher");
const { buildPanelMessage } = require("./ui/panel");
const { buildQuoteResponse } = require("./ui/quoteEmbed");

process.on("unhandledRejection", (err) => {
  console.error("[bot-pricecheck] unhandledRejection:", err);
});
process.on("uncaughtException", (err) => {
  console.error("[bot-pricecheck] uncaughtException:", err);
});

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const cooldowns = new Map();

const PRICECHECK_COMMANDS = [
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
  return settings.staffRoleIds.some((id) => member.roles?.cache?.has(id));
}

function checkCooldown(userId) {
  const now = Date.now();
  const exp = cooldowns.get(userId) || 0;
  if (now < exp) return Math.ceil((exp - now) / 1000);
  cooldowns.set(userId, now + settings.cooldownMs);
  return 0;
}

async function sendAuditLog(guild, text) {
  if (!settings.auditLogChannelId || !guild) return;
  const ch = await guild.channels.fetch(settings.auditLogChannelId).catch(() => null);
  if (ch?.isTextBased()) {
    await ch.send({ content: text }).catch(() => {});
  }
}

client.once("ready", async () => {
  console.log(`[bot-pricecheck] Online: ${client.user.tag}`);

  if (process.env.SKIP_COMMAND_REGISTER === "true" || !settings.guildId || !settings.token) {
    return;
  }

  try {
    const rest = new REST({ version: "10" }).setToken(settings.token);
    await rest.put(Routes.applicationGuildCommands(client.user.id, settings.guildId), {
      body: PRICECHECK_COMMANDS,
    });
    console.log("[bot-pricecheck] Slash commands synced.");
  } catch (err) {
    console.error("[bot-pricecheck] register commands failed:", err);
  }
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const handled = ["price-panel", "price-reload", "price-history", "price-add"];
      if (!handled.includes(interaction.commandName)) return;

      if (!isStaff(interaction.member)) {
        return interaction.reply({ content: "Chỉ Staff mới dùng được lệnh này.", flags: MessageFlags.Ephemeral });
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

    if (interaction.isButton()) {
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
