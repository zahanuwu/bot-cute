const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const settings = require("../config/settings");

function formatPrice(val, fallbackUrl) {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    return `\`${val.toLocaleString("vi-VN")}\u0111\``;
  }
  return `[T\u1ea1o Ticket](${fallbackUrl})`;
}

function cleanDecorName(item) {
  if (item?.displayName) return String(item.displayName).trim();
  let name = String(item?.name || item?.id || "Decor Discord").trim();
  name = name
    .replace(/_/g, " ")
    .replace(/\b(animated|static|image|path)\b/gi, "")
    .replace(/\b\d{17,20}\b/g, "")
    .replace(/\b[0-9a-f]{32}\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return name || String(item?.name || item?.id || "Decor Discord");
}

function resolveItemLink(item) {
  const sku = String(item?.skuId || "").trim();
  if (/^\d{15,22}$/.test(sku)) {
    return `https://discord.com/shop#itemSkuId=${sku}`;
  }
  const direct = [item?.shopUrl, item?.discordUrl, item?.productUrl, item?.itemLink, item?.url];
  for (const raw of direct) {
    if (typeof raw !== "string") continue;
    const u = raw.trim();
    if (/^https:\/\/(discord\.com\/shop|canary\.discord\.com\/shop|ptb\.discord\.com\/shop)#itemSkuId=\d{15,22}$/i.test(u)) {
      return u;
    }
  }
  return null;
}

function resolveThumb(item) {
  const candidates = [
    item?.imageUrl,
    Array.isArray(item?.urls) ? item.urls[0] : "",
    /^https?:\/\/cdn\.discordapp\.com\//i.test(String(item?.url || "")) ? item.url : "",
  ];
  const hit = candidates.find((u) => {
    if (typeof u !== "string") return false;
    const t = u.trim();
    if (!/^https?:\/\//i.test(t)) return false;
    if (/\/attachments\/example\//i.test(t)) return false;
    return true;
  });
  return hit ? hit.trim() : "";
}

function buildQuoteResponse(matches, modeLabel, tiers = []) {
  const ticketUrl = settings.ticketChannelUrl || "https://discord.com";
  const serverName = settings.serverName || "Gain & I";

  if (!Array.isArray(matches) || matches.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(settings.embedColor || "#FF7EB6")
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
    typeof item.tier === "number" ?
      (Array.isArray(tiers) ? tiers : Object.entries(tiers || {}).map(([k, v]) => ({ tier: Number(k), id: Number(k), ...(v || {}) })))
        .find((t) => t.tier === item.tier || t.id === item.tier) : null;
  const prices = item.prices || tierObj?.prices || {};
  const decorName = cleanDecorName(item);
  const itemLink = resolveItemLink(item);
  const thumbUrl = resolveThumb(item);
  const { baseNitro, baseNoNitro } = resolveBasePrices(item, tierObj);
  const baseNitroLine = `> \u00b7 Gi\u00e1 g\u1ed1c (C\u00f3 Nitro): **${formatBaseVnd(baseNitro)}**`;
  const baseNoNitroLine = `> \u00b7 Gi\u00e1 g\u1ed1c (Kh\u00f4ng Nitro): **${formatBaseVnd(baseNoNitro)}**`;

  const desc = [
    `\u0b68\u0b67\u30fb**${decorName.toUpperCase()}**`,
    `> \u2317\u30fbServer: \`${serverName}\``,
    "",
    `\u208a\u02da\u22b9 **PRICE LIST**`,
    "",
    `\u30fbLog c\u00f3 Nitro\u3000\u3000${formatPrice(prices.logNitro, ticketUrl)}`,
    `\u30fbLog kh\u00f4ng Nitro ${formatPrice(prices.logNoNitro, ticketUrl)}`,
    `\u30fbGift nh\u1eadn link\u3000${formatPrice(prices.giftLink, ticketUrl)}`,
    `\u30fbGift gi\u1eef trong acc ${formatPrice(prices.giftAccount, ticketUrl)}`,
    "",
    `\u0b68\u0b67\u30fb**GAIN & I**`,
    `*choose your favorite decor \u2661*`,
    itemLink ? `\n**Link:** [M\u1edf tr\u00ean Discord Shop](${itemLink})` : null,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const embed = new EmbedBuilder()
    .setColor(settings.embedColor || "#FF7EB6")
    .setDescription(desc);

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

function formatBaseVnd(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "Li?n h?";
  return `${n.toLocaleString("en-US").replace(/,/g, ".")}?`;
}

function resolveBasePrices(item, tierObj) {
  const baseNitro = item?.baseNitro ?? tierObj?.baseNitro ?? tierObj?.nitro?.base ?? null;
  const baseNoNitro = item?.baseNoNitro ?? tierObj?.baseNoNitro ?? tierObj?.noNitro?.base ?? null;
  return { baseNitro, baseNoNitro };
}
module.exports = { buildQuoteResponse };