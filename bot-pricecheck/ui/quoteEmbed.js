const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const settings = require('../config/settings');

function formatVnd(n) {
  return `${Number(n).toLocaleString('vi-VN')}đ`;
}

function buildPriceLine(label, value, ticketUrl) {
  if (typeof value === 'number' && !Number.isNaN(value)) {
    return `**${label}:** ${formatVnd(value)}`;
  }
  return `**${label}:** Cần báo giá — [liên hệ ticket](${ticketUrl})`;
}

function buildQuoteResponse(matches, modeLabel, tierTable = {}) {
  const ticketUrl = settings.ticketChannelUrl;

  if (!matches.length) {
    const embed = new EmbedBuilder()
      .setColor(settings.embedColor)
      .setTitle('Gain & I · Không tìm thấy món khớp')
      .setDescription(
        `Thử bấm **Nhập tên** hoặc **Nhập link**, hoặc [liên hệ ticket](${ticketUrl}).`
      );

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('pc_open_name')
        .setLabel('Nhập tên')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('pc_open_link')
        .setLabel('Nhập link')
        .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row] };
  }

  const top = matches[0].item;
  const tier = top.tier ? tierTable[String(top.tier)] : null;
  const p = top.prices || {};

  const logNitro = p.logNitro ?? tier?.nitro?.log ?? null;
  const logNoNitro = p.logNoNitro ?? tier?.noNitro?.log ?? null;
  const giftAcc = p.giftAccount ?? tier?.nitro?.giftAcc ?? tier?.noNitro?.giftAcc ?? null;
  const giftLink = p.giftLink ?? tier?.nitro?.giftLink ?? tier?.noNitro?.giftLink ?? null;

  const priceLines = [
    buildPriceLine('Log có Nitro', logNitro, ticketUrl),
    buildPriceLine('Log không Nitro', logNoNitro, ticketUrl),
    buildPriceLine('Gift giữ trong acc', giftAcc, ticketUrl),
    buildPriceLine('Gift nhận link về tk', giftLink, ticketUrl),
  ];

  const suggestions = matches
    .slice(0, 3)
    .map((m, i) => {
      const pct = typeof m.similarity === 'number' ? ` · ${m.similarity}%` : '';
      return `${i + 1}. **${m.item.name}**${pct}`;
    })
    .join('\n');

  const lines = [
    top.subtitle ? `*${top.subtitle}*` : null,
    '',
    ...priceLines,
    top.comboNote ? `\n💡 ${top.comboNote}` : null,
    `\n**Gợi ý gần nhất (${modeLabel}):**\n${suggestions}`,
  ]
    .filter((x) => x !== null)
    .join('\n');

  const embed = new EmbedBuilder()
    .setColor(settings.embedColor)
    .setTitle(`Gain & I · ${top.name}`)
    .setDescription(lines);

  if (top.imageUrl) {
    embed.setThumbnail(top.imageUrl);
  }

  const buyRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Mua (Tạo Ticket)')
      .setStyle(ButtonStyle.Link)
      .setURL(ticketUrl)
  );

  const confirmRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`pc_confirm_yes:${top.id}`)
      .setLabel('✅ Đúng rồi')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`pc_confirm_no:${top.id}`)
      .setLabel('❌ Chưa đúng — Sửa tên')
      .setStyle(ButtonStyle.Danger)
  );

  return { embeds: [embed], components: [buyRow, confirmRow] };
}

module.exports = { buildQuoteResponse };
