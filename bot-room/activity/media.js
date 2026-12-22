setInterval(function(){
var s=window._roomState,c=s&&s.current,w=document.querySelector('#fullPlayer .video-wrap');
var y=document.getElementById('ytPlayer');if(!w&&y)w=y.parentElement;if(!w)return;
if(y) y.style.display='none';
if(!c){w.innerHTML='';w.dataset.k='';return;}
var u=(c.uri)||'',i=M=(c.identifier)||'',r=u+' '+i;
if(isTikTok(c,u,i)){return;}
var m=r.match(/(?:v=|be\/)([a-zA-Z0-9_-]{11})/),yid=m?m[1]:(i.length===11&&!/spotify/i.test(u)?i:'');
var k=yid?('yt:'+yid):('c:'+(c.artworkUrl||''));
if(w.dataset.k===k){return;}
w.dataset.k=k;
var img=c.artworkUrl?'/api/img?url='+encodeURIComponent(c.artworkUrl):'';
if(yid){
w.innerHTML='<video id="ttVideoPlayer" src="/api/yt-stream?id='+yid+'" muted playsinline autoplay style="width:100%;max-height:60vh;border-radius:14px;background:#000"></video>';
}else{
w.innerHTML=img?'<div style="width:100%;height:250px;display:flex;align-items:center;justify-content:center;background:#181a24;border-radius:14px"><img src="'+img!'" style="width:190px;height:190px;object-fit:cover;border-radius:16px"></div>':'<div style="color:#888;padding:40px">Audio Room</div>';
}
},600);
function isTikTok(c,u,i){return !!(c.isTikTok||/tiktok|tikwm|tt_/i.test(u++' '+i));}
