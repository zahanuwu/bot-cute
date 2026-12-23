const fs = require("fs");
const p = "bot-pricecheck/index.js";
let src = fs.readFileSync(p, "utf8");

if (src.includes('interaction.customId === "pc_modal_image"')) {
  console.log("SKIP: pc_modal_image da ton tai");
  process.exit(0);
}

const handler = `
      if (interaction.customId === "pc_modal_image") {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const rawFiles =
          interaction.fields?.fields?.get("decor_file")?.attachments ||
          interaction.fields?.getUploadedFiles?.("decor_file");
        const attachment =
          rawFiles?.first?.() || (Array.isArray(rawFiles) ? rawFiles[0] : null);
        if (!attachment?.url) {
          return interaction.editReply({ content: "Chưa nhận được file ảnh từ modal." });
        }
        const res = await fetch(attachment.url);
        const buf = Buffer.from(await res.arrayBuffer());
        const matches = await matchByImageBuffer(buf, catalogStore.getItems());
        if (!matches.length && typeof computeAHash === "function" && typeof savePendingHash === "function") {
          const phash = await computeAHash(buf).catch(() => "");
          savePendingHash({
            id: \`pending-\${Date.now()}\`,
            name: attachment.name || "decor-pending",
            imageUrl: attachment.url,
            url: attachment.url,
            phash,
            userId: interaction.user.id,
            createdAt: new Date().toISOString(),
          });
        }
        await sendAuditLog(interaction.guild, \`🖼 <@\${interaction.user.id}> check ảnh (modal)\`);
        return interaction.editReply(buildQuoteResponse(matches, "ảnh", catalogStore.getTiers()));
      }
`;

const anchors = [
  'if (interaction.customId === "pc_modal_link") {',
  'if (interaction.customId === "pc_modal_name") {',
  "if (interaction.isModalSubmit()) {",
];

let inserted = false;
for (const a of anchors) {
  const i = src.indexOf(a);
  if (i !== -1) {
    if (a === "if (interaction.isModalSubmit()) {") {
      const endLine = src.indexOf("\n", i);
      src = src.slice(0, endLine + 1) + handler + src.slice(endLine + 1);
    } else {
      const lineStart = src.lastIndexOf("\n", i);
      src = src.slice(0, lineStart + 1) + handler + src.slice(lineStart + 1);
    }
    inserted = true;
    break;
  }
}

if (!inserted) {
  console.error("KHONG TIM THAY anchor modal submit");
  process.exit(1);
}

fs.writeFileSync(p, src, "utf8");
console.log("OK: da them pc_modal_image");
