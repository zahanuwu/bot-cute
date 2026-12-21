const socket = io();
let currentChannelId = null;
let currentUser = { id: 'guest', name: 'Thành viên', avatar: 'https://discordapp.com' };
let ytPlayer = null, lastVideoId = null, lastStateStr = '';

function proxImg(u) {
  if (!u || u.includes('discordapp.com')) return u || 'https://discordapp.com';
  return `/api/img?url=${encodeURIComponent(u)}`;
}
function switchTab(tab) {
  document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('active'));
  
setInterval(() => {
  try {
    const roomImg = document.querySelector('#roomMembers img, #participants img, .member-item img, .avatar-item img');
    const roomName = document.querySelector('#roomMembers span, #participants span, .member-item span, .avatar-item span');
    const pImg = document.getElementById('profileAvatar');
    const pName = document.getElementById('profileName');
    if (roomImg?.src && pImg && pImg.src !== roomImg.src) pImg.src = roomImg.src;
    if (roomName?.textContent && pName && pName.textContent !== roomName.textContent.trim()) pName.textContent = roomName.textContent.trim();

    const isPlaying = document.getElementById('miniTitle')?.textContent && document.getElementById('miniTitle').textContent !== 'Chưa phát nhạc';
    document.querySelectorAll('#miniPlayBtn, #fpPlayBtn, .mini-play').forEach(btn => {
      if (btn && btn.dataset.manual !== '1') {
        btn.addEventListener('click', () => {
          btn.dataset.manual = '1';
          btn.textContent = btn.textContent.includes('⏸') ? '▶️' : '⏸️';
        });
      }
    });
  } catch (e) {}
}, 1000);
