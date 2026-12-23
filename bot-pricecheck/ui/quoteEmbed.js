const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const settings = require("../config/settings");

function formatPrice(val, fallbackUrl) {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    return `${val.toLocaleString("vi-VN")} VN?`;
  }
  return `[T?o Ticket](${fallbackUrl})`;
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
          .setTitle(`Kh?ng t?m th?y m?n kh?p (${modeLabel})`)
          .setDescription("Th? b?m **Nh?p t?n**, g?i ?nh c?t s?t h?n, ho?c m? ticket ?? Staff b?o gi?."),
      ],
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel("Mua (T?o Ticket)").setStyle(ButtonStyle.Link).setURL(ticketUrl)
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
  const thumbUrl = typeof item.imageUrl === "string" && /^https?:\/\//i.test(item.imageUrl.trim())
    ? item.imageUrl.trim()
    : "";

  const embed = new EmbedBuilder()
    .setColor(settings.embedColor)
    .setTitle(item.name || item.id || "Decor Discord")
    .setDescription(
      [
        item.tier ? `**B?c gi?:** Tier ${item.tier}/17` : null,
        typeof top.score === "number" ? `**?? kh?p (${modeLabel}):** ${Math.round(top.score * 100)}%` : null,
        itemLink ? `**Link m?n:** [M? link](${itemLink})` : null,
        `? **Log c? Nitro:** ${formatPrice(prices.logNitro, ticketUrl)}`,
        `? **Log kh?ng Nitro:** ${formatPrice(prices.logNoNitro, ticketUrl)}`,
        `? **Gift gi? trong acc:** ${formatPrice(prices.giftAccount, ticketUrl)}`,
        `? **Gift nh?n link v? tk:** ${formatPrice(prices.giftLink, ticketUrl)}`,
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
        new ButtonBuilder().setCustomId(`pc_confirm_yes:${item.id}`).setLabel("??ng m?n").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`pc_confirm_no:${item.id}`).setLabel("Sai m?n / T?m l?i").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setLabel("Mua (T?o Ticket)").setStyle(ButtonStyle.Link).setURL(ticketUrl)
      ),
    ],
  };
}

module.exports = { buildQuoteResponse };
