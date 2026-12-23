const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const settings = require("../config/settings");

function formatPrice(val, fallbackUrl) {
  if (typeof val === "number" && Number.isFinite(val)) {
    return `${val.toLocaleString("vi-VN")} VNĐ`;
  }
  return `[Tạo Ticket](${fallbackUrl})`;
}

function buildQuoteResponse(matches, modeLabel, tiers = []) {
  const ticketUrl = settings.ticketChannelUrl || "https://discord.com";

  if (!Array.isArray(matches) || matches.length === 0) {
    const embed = new EmbedBuilder()
      .setColor(settings.embedColor)
      .setTitle(`Không tìm thấy món khớp (${modeLabel})`)
      .setDescription(`Thử bấm **Nhập tên**, gửi lại ảnh rõ hơn, hoặc mở ticket để Staff báo giá.`);

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel("Mua (Tạo Ticket)").setStyle(ButtonStyle.Link).setURL(ticketUrl)
    );
    return { embeds: [embed], components: [row] };
  }

  const top = matches[0];
  const item = top.item || top;
  const tierObj =
    typeof item.tier === "number"
      ? tiers.find((t) => t.tier === item.tier || t.id === item.tier)
      : null;

  const prices = item.prices || tierObj?.prices || {};
  const embed = new EmbedBuilder()
    .setColor(settings.embedColor)
    .setTitle(item.name || item.id || "Decor Discord")
    .setDescription(
      [
        item.tier ? `**Bậc giá:** Tier ${item.tier}/17` : null,
        typeof top.score === "number" ? `**Độ khớp (${modeLabel}):** ${Math.round(top.score * 100)}%` : null,
        `• **Log có Nitro:** ${formatPrice(prices.logNitro, ticketUrl)}`,
        `• **Log không Nitro:** ${formatPrice(prices.logNoNitro, ticketUrl)}`,
        `• **Gift giữ trong acc:** ${formatPrice(prices.giftAccount, ticketUrl)}`,
        `• **Gift nhận link về tk:** ${formatPrice(prices.giftLink, ticketUrl)}`,
      ]
        .filter(Boolean)
        .join("\n")
    );

  if (item.imageUrl && /^https?:\/\//i.test(item.imageUrl)) {
    embed.setThumbnail(item.imageUrl);
  }

  const confirmRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`pc_confirm_yes:${item.id}`)
      .setLabel("Đúng món")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`pc_confirm_no:${item.id}`)
      .setLabel("Sai món / Tìm lại")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setLabel("Mua (Tạo Ticket)").setStyle(ButtonStyle.Link).setURL(ticketUrl)
  );

  return { embeds: [embed], components: [confirmRow] };
}

module.exports = { buildQuoteResponse };
