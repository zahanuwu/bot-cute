const { createCanvas, loadImage } = require('@napi-rs/canvas');
const GIFEncoder = require('gif-encoder-2');
const { AttachmentBuilder } = require('discord.js');

async function getDominantColor(avatarUrl) {
  try {
    const img = await loadImage(avatarUrl);
    const canvas = createCanvas(32, 32);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 32, 32);
    const data = ctx.getImageData(0, 0, 32, 32).data;

    let r = 0, g = 0, b = 0, count = 0;
    for (let i = 0; i < data.length; i += 16) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      count++;
    }
    r = Math.floor(r / count);
    g = Math.floor(g / count);
    b = Math.floor(b / count);
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
  } catch {
    return '#5865F2';
  }
}

async function generateWelcomeCard(member, options = {}) {
    const { bannerUrl, isAnimated = true, isReturning = false, effectType = 'snow' } = options;
  const width = 850;
  const height = 320;

  const avatarUrl = member.user.displayAvatarURL({ extension: 'png', size: 256 });
  const dominantColor = await getDominantColor(avatarUrl);
  const avatarImg = await loadImage(avatarUrl);

  let bgImg = null;
  if (bannerUrl) {
    try {
      bgImg = await loadImage(bannerUrl);
    } catch {
      bgImg = null;
    }
  }

  const badges = [];
  const accountAgeDays = (Date.now() - member.user.createdTimestamp) / (1000 * 60 * 60 * 24);
  if (accountAgeDays >= 365) badges.push('🏅 >1 NĂM');
  if (member.user.avatar?.startsWith('a_') || member.premiumSince) badges.push('💎 NITRO');
  if (isReturning) badges.push('🔄 CỰU THÀNH VIÊN');

  const drawFrame = (ctx, frameIndex, totalFrames, snowflakes) => {
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, width, height);
    } else {
      ctx.fillStyle = '#18191c';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.beginPath();
    ctx.roundRect(22, 22, width - 44, height - 44, 22);
    ctx.fill();

    if (isAnimated) {
      for (const flake of snowflakes) {
        if (effectType === 'sakura') {
          ctx.save();
          ctx.translate(flake.x, flake.y);
          ctx.rotate(flake.angle || 0);
          ctx.fillStyle = 'rgba(255, 183, 197, 0.85)';
          ctx.beginPath();
          ctx.ellipse(0, 0, flake.r * 1.8, flake.r * 1.1, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          flake.x += Math.sin(flake.angle || 0) * 1.5;
          flake.angle = (flake.angle || 0) + 0.08;
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.beginPath();
          ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
          ctx.fill();
        }
        flake.y += flake. speed;
        if (flake.y > height) flake.y = 0;
      }
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(isReturning ? 'CHÀO MỪNG QUAY TRỞ LẠI!' : 'CHÀO MỪNG ĐẾN VỚI SERVER!', 265, 105);

    ctx.fillStyle = dominantColor;
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(member.user.username.toUpperCase(), 265, 155);

    ctx.fillStyle = '#d1d5db';
    ctx.font = '21px sans-serif';
    ctx.fillText('Thành viên thứ #' + member.guild.memberCount + ' • ' + member.guild.name, 265, 198);

    let badgeX = 265;
    ctx.font = 'bold 14px sans-serif';
    for (const badge of badges) {
      const textWidth = ctx.measureText(badge).width + 20;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.beginPath();
      ctx.roundRect(badgeX, 222, textWidth, 28, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.fillText(badge, badgeX + 10, 241);
      badgeX += textWidth + 10;
    }

    const pulse = isAnimated ? Math.sin((frameIndex / totalFrames) * Math.PI * 2) * 5 : 0;
    ctx.save();
    ctx.beginPath();
    ctx.arc(145, 160, 86 + pulse, 0, Math.PI * 2);
    ctx.fillStyle = dominantColor;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(145, 160, 80, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(avatarImg, 65, 80, 160, 160);
    ctx.restore();
  };

  if (isAnimated) {
    const encoder = new GIFEncoder(width, height);
    encoder.start();
    encoder.setRepeat(0);
    encoder.setDelay(90);
    encoder.setQuality(15);

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const totalFrames = 14;
    const snowflakes = Array.from({ length: 28 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 2.5 + 1,
      speed: Math.random() * 6 + 4,
      angle: Math.random() * 6,
    }));

    for (let i = 0; i < totalFrames; i++) {
      drawFrame(ctx, i, totalFrames, snowflakes);
      encoder.addFrame(ctx);
    }
    encoder.finish();

    return {
      attachment: new AttachmentBuilder(encoder.out.getData(), { name: 'welcome.gif' }),
      fileName: 'welcome.gif',
      dominantColor,
    };
  }

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  drawFrame(ctx, 0, 1, []);
  return {
    attachment: new AttachmentBuilder(await canvas.encode('png'), { name: 'welcome.png' }),
    fileName: 'welcome.png',
    dominantColor,
  };
}

async function generateCaptchaImage() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));

  const canvas = createCanvas(260, 90);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, 260, 90);

  for (let i = 0; i < 8; i++) {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(Math.random() * 260, Math.random() * 90);
    ctx.lineTo(Math.random() * 260, Math.random() * 90);
    ctx.stroke();
  }

  ctx.fillStyle = '#00ffcc';
  ctx.font = 'bold 42px monospace';
  ctx.fillText(code, 42, 58);

  const attachment = new AttachmentBuilder(await canvas.encode('png'), { name: 'captcha.png' });
  return { code, attachment };
}

module.exports = { generateWelcomeCard, generateCaptchaImage, getDominantColor };
