const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const settings = require('../config/settings');

function buildPanelMessage() {
  const embed = new EmbedBuilder()
    .setColor(settings.embedColor)
    .setTitle('Gain & I · Check Giá Nhanh')
    .setDescription(
      [
        'Chọn 1 trong 3 nút bên dưới để tra cứu (kết quả chỉ hiện cho mình bạn):',
        '• **Tải ảnh**: so khớp tự động + gợi ý top 2–3 món',
        '• **Nhập tên**: tìm theo tên/từ khóa/alias',
        '• **Nhập link**: đối chiếu link ảnh hoặc link món',
      ].join('\n')
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('pc_open_image')
      .setLabel('Tải ảnh')
      .setStyle(ButtonStyle.Primary),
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

module.exports = { buildPanelMessage };
