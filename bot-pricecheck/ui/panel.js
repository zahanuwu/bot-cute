const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const settings = require("../config/settings");

function buildPanelMessage() {
  const embed = new EmbedBuilder()
    .setColor(settings.embedColor)
    .setTitle("Gain & I · Bảng Check Giá Decor Discord")
    .setDescription(
      [
        "Chọn 1 trong 3 cách bên dưới để kiểm tra giá theo bảng 17 bậc:",
        "• **Tải ảnh:** mở thread riêng để gửi trực tiếp ảnh decor.",
        "• **Nhập tên:** tìm theo tên hoặc mã món.",
        "• **Nhập link:** đối chiếu theo URL ảnh/món.",
      ].join("\n")
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("pc_open_image")
      .setLabel("Tải ảnh")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("pc_open_name")
      .setLabel("Nhập tên")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("pc_open_link")
      .setLabel("Nhập link")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

module.exports = { buildPanelMessage };
