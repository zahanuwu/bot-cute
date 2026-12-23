const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const settings = require('../config/settings');

function formatVnd(n) {
  return `${Number(n || 0).toLocaleString('vi-VN')}đ`;
}

function buildQuoteResponse(matches, modeLabel) {
  if (!matches.length) {
    const embed = new EmbedBuilder()
      .setColor(settings.embedColor)
      .setTitle('Gain & I · Không tìm thấy món khớp')
      .setDescription('Thử bấm **Nhập tên** hoặc **Nhập link** để đối chiếu lại.');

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
  const p = top.prices || {};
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
    `**Log có Nitro:** ${formatVnd(p.logNitro)}`,
    `**Log không Nitro:** ${formatVnd(p.logNoNitro)}`,
    `**Gift giữ trong acc:** ${formatVnd(p.giftAccount)}`,
    `**Gift nhận link về tk:** ${formatVnd(p.giftLink)}`,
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
      .setURL(settings.ticketChannelUrl)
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
