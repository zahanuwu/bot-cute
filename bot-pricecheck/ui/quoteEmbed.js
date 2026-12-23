const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const settings = require("../config/settings");

function formatPrice(val, fallbackUrl) {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    return `${val.toLocaleString("vi-VN")} VN\u0110`;
  }
  return `[T\u1ea1o Ticket](${fallbackUrl})`;
}

function resolveItemLink(item) {
  const direct = String(item?.url || "").trim();
  if (/^https?:\/\//i.test(direct)) return direct;
  const skuMatch = String(item?.id || "").match(/(\d{17,20})/);
  if (skuMatch) return `https://discord.com/shop#itemSkuId=${skuMatch[1]}`;
  const img = String(item?.imageUrl || "").trim();
  return /^https?:\/\//i.test(img) ? img : "";
}

function buildQuoteResponse(matches, modeLabel, tiers = []) {
  const ticketUrl = settings.ticketChannelUrl || "https://discord.com";

  if (!Array.isArray(matches) || matches.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(settings.embedColor)
          .setTitle(`Kh\u00f4ng t\u00ecm th\u1ea5y m\u00f3n kh\u1edbp (${modeLabel})` )
          .setDescription("Th\u1eed b\u1ea5m **Nh\u1eadp t\u00ean**, g\u1eedi \u1ea3nh c\u1eaft s\u00e1t h\u01a1n, ho\u1eb7c m\u1edf ticket \u0111\u1ec3 Staff b\u00e1o gi\u00e1."),
      ],
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel("Mua (T\u1ea1o Ticket)").setStyle(ButtonStyle.Link).setURL(ticketUrl)
        ),
      ],
    };
  }

  const top = matches[0];
  const item = top.item || top;
  const tierObj =
    typeof item.tier === "number" ? tiers.find((t) => t.tier === item.tier || t.id === item.tier) : null;
  const prices = item.prices || tierObj?.prices || {};
  const itemLink = resolveItemLink(item);
  const thumbUrl =
    typeof item.imageUrl === "string" && /^https?:\/\//i.test(item.imageUrl.trim())
      ? item.imageUrl.trim()
      : "";

  const embed = new EmbedBuilder()
    .setColor(settings.embedColor)
    .setTitle(item.name || item.id || "Decor Discord")
    .setDescription(
      [
        item.tier ? `**B\u1eadc gi\u00e1:** Tier ${item.tier}/17` : null,
        typeof top.score === "number" ? `**\u0110\u1ed9 kh\u1edbp (${modeLabel}):** ${Math.round(top.score * 100)}%` : null,
        itemLink ? `**Link m\u00f3n:** ${itemLink}` : null,
        `\u2022 **Log c\u00f3 Nitro:** ${formatPrice(prices.logNitro, ticketUrl)}` ,
        `\u2022 **Log kh\u00f4ng Nitro:** ${formatPrice(prices.logNoNitro, ticketUrl)}` ,
        `\u2022 **Gift gi\u1eef trong acc:** ${formatPrice(prices.giftAccount, ticketUrl)}` ,
        `\u2022 **Gift nh\u1eadn link v\u1ec1 tk:** ${formatPrice(prices.giftLink, ticketUrl)}` ,
      ]
        .filter(Boolean)
        .join("\n")
    );

  if (thumbUrl) {
    embed.setThumbnail(thumbUrl);
  }

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`pc_confirm_yes:${item.id}`).setLabel("\u0110\u00fang m\u00f3n").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`pc_confirm_no:${item.id}`).setLabel("Sai m\u00f3n / T\u00ecm l\u1ea1i").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setLabel("Mua (T\u1ea1o Ticket)").setStyle(ButtonStyle.Link).setURL(ticketUrl)
      ),
    ],
  };
}

module.exports = { buildQuoteResponse };