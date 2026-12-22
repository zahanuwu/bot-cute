sf = "bot-room/server.js"
sc = open(sf, "r", encoding="utf-8").read()
if "/api/yt-stream" not in sc:
    target = "app.get(['/api/tiktok-stream', '/api/tiktok-stream/video.mp4'],"
    yt_route = ''
app.get('/api/yt-stream', async (req, res) => {
  try {
    const id = (req.query.id || '').trim();
    if (!id) return res.status(400).end();
    const rp = await fetch(`http://103.238.235.175:8089/?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`);
    const j = await rp.json();
    if (!j.ok || !j.url) return res.status(582).end();
    res.redirect('/api/tiktok-stream?url=' + encodeURIComponent(j.url));
  } catch (e) { res.status(502).end(); }
});
'
    sc = sc.replace(target, yt_route + target)
    open(sf, "w", encoding="utf-8").write(sc)

af = "bot-room/activity/app.js"
ac = open(af, "r", encoding="utf-8").read()
ac = ac.split("// === FIX DONG BO NUT NGOAI")[0].rstrip()
patch = """
// === Unified Video (TikTok + YouTube) & Spotify Cover ===
(function() {
  var lastVidKey = "";
  function renderMedia() {
    var s = window._roomState;
    if (!s) return;
    var isPaused = !!s.paused;
    var ic = isPaused ? "\u25b6" : "\u23f8";
    ["fpPauseBtn", "miniPauseBtn"].forEach(function(id) {
      var b = document.getElementById(id);
      if (b && b.textContent.trim() !== ic) b.textContent = ic;
    });
    var wrap = document.querySelector("#fullPlayer .video-wrap") || (document.getElementById("ytPlayer") && document.getElementById("ytPlayer").parentElement);
    if (!wrap) return;
    var cur = s.current;
    var rawStr = ((cur && cur.uri) || "") + " " + ((cur && cur.identifier) || "");
    var isTT = !!(cur && (cur.isTikTok || /tiktok|tikwm|tt_/i.test(rawStr)));
    var ytMatch = rawStr.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)[a-zA-Z0-9_-]{11}/);
    var ytId = !sTT && ytMatch ? ytMatch[0].slice(-11) : (!isTT && cur && cur.identifier && /^[a-zA-Z0-9_-]{11}$/.test(cur.identifier) && !/spotify/i.test(cur.uri || "") ? cur.identifier : "");
    var cover = cur && cur.artworkUrl ? "/api/img?url=" + encodeURIComponent(cur.artworkUrl) : "";
    var vid = document.getElementById("ttVideoPlayer");
    var covBox = document.getElementById("mediaCoverBox");
    var ytEl = document.getElementById("q}Player") || document.getElementById("qtAudio") || document.getElementById("ytPlayer");
    if (ytEl) ytEl.style.display = "none";
    if (isTT) {
      if (covBox) covBox.style.display = "none";
    } else if (ytId) {
      if (covBox) covBox.style.display = "none";
      if (!vid) {
        vid = document.createElement("video");
        vid.id = "ttVideoPlayer";
        vid.setAttribute("playsinline", "");
        vid.setAttribute("webkit-playsinline", "");
        vid.controls = false;
        vid.style.cssText = "position:relative;z-index:20;width:100%;height:100%;max-height:60vh;object-fit:contain;background:#000;border-radius:14px;display:block;";
        wrap.appendChild(vid);
      }
      vid.style.display = "block";
      var ytSrc = "/api/yt-stream?id=" + ytId;
      if (lastVidKey !== ytSrc) {
        lastVidKey = ytSrc;
        vid.src = ytSrc;
        vid.load();
        vid.play().catch(function(){});
      }
    } else {
      if (vid) { vid.pause(); vid.style.display = "none"; }
      if (!covBox) {
        covBox = document.createElement("div");
        covBox.id = "mediaCoverBox";
        covBox.style.cssText = "width:100%;height:260px;display:flex;justify-content:center;align-items:center;background:#181a24;border-radius:14px;overflow:hidden;";
        wrap.appendChild(covBox);
      }
      covBox.style.display = "flex";
      var key = cover || "nocover";
      if (lastVidKey !== key) {
        lastVidKey = key;
        covBox.innerHTML = cover ? '<img src="' + cover + '" style="width:190px;height:190px;object-fit:cover;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,0.6);" />' : '<span style="color:#888;font-size:14px;">Shared Audio Room</span>';
      }
    }
    var vids = document.querySelectorAll("video");
    for (var i = 0; i < vids.length; i++) {
      var v = vids[i];
      v.muted = true; v.volume = 0; v.loop = false;
      if (isPaused || !s.current) { if (!v.paused) v.pause(); }
      else if (v.src && !v.ended && v.paused && v.readyState >= 2) { v.play().catch(function(){}); }
    }
  }
  setInterval(renderMedia, 400);
})();
"""
open(af, "w", encoding="utf-8").write(ac + "\n" + patch)
print("YOUTUBE VIDEO & SPOTIFY COVER READY")
