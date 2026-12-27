'use strict'
const $=id=>document.getElementById(id), io=ChartIO, clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const icons={
 plus:'M12 5v14M5 12h14',minus:'M5 12h14',x:'m6 6 12 12M18 6 6 18',
 folder:'M3 19V5h7l2 3h8v3M3 19l3-8h16l-3 8Z',
 library:'M4 4v16M9 4v16M14 5l5 15',undo:'m9 5-5 5 5 5M4 10h10a6 6 0 0 1 6 6v3',redo:'m15 5 5 5-5 5M20 10H10a6 6 0 0 0-6 6v3',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.83q-1 .4-1 2M12 17v.2',
 download:'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5',edit:'m4 15 12-12 5 5L9 20l-6 1ZM13 6l5 5',
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
 home:'M5 5v14M19 5 9 12l10 7Z',next:'M19 5v14M5 5l10 7-10 7Z',
 play:'M6 4v16l13-8Z',pause:'M6 5h4v14H6ZM14 5h4v14h-4Z',
 volume:'M3 9h4l5-5v16l-5-5H3ZM16 9q3 3 0 6M19 6q6 6 0 12',mute:'M3 9h4l5-5v16l-5-5H3ZM16 10l5 5M21 10l-5 5',
 select:'M5 3l15 10-7 1.5L9 21Z',tap:'M4 9h16q1 0 1 1v5q0 1-1 1H4q-1 0-1-1v-5q0-1 1-1Z',
 hold:'M7 4h10v16H7ZM7 16h10M7 8h10',slide:'M3 12h17m-7-7 7 7-7 7M4 7v10',
 chain:'M5 20v-9h14V4M2 20h6M16 4h6',erase:'m3 14 11-11 7 7-10 11H9ZM7 10l7 7M11 21h10',
 music:'M9 17V5l11-2v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 15a3 3 0 1 1-6 0 3 3 0 0 1 6 0'
}
const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`
document.querySelectorAll('i[i]').forEach(el=>el.outerHTML=icon(el.getAttribute('i')))
const tools={
 select:['选择','#c7b5ff','点击选择，拖动移动音符。拖动长键末端可调整时长。'],
 tap:['单键','#63acff','点击轨道放置单键。按住 Alt 可临时关闭吸附。'],
 hold:['长按','#46dfc5','在同一轨道上下拖动，松开确定长按时长。'],
 slide:['滑键','#ffb55f','从起始轨横向拖到目标轨，松开确定滑动方向。'],
 chain:['组合','#f490cf','点击起点，再向上或左右点选转折点。回车完成，Esc 取消。'],
 erase:['橡皮擦','#bfc3d6','点击音符即可删除。在任意工具下右键也能删除。']
}
const kinds=['tap','hold','slide','chain'],diffs={ez:'简单',nm:'普通',hd:'困难',cz:'疯狂',sp:'特殊'}
const kindLabel={tap:'单键',hold:'长按键',slide:'滑键',chain:'组合键'}
const col=k=>tools[k][1], names=Object.keys(tools),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const copy=structuredClone, pad=(n,l=2)=>String(n).padStart(l,'0')
const clock=(t,ms=false)=>pad(Math.floor(t/60000))+':'+pad(Math.floor(t/1000)%60)+(ms?'.'+pad(Math.floor(t%1000),3):'')
let doc,source={},music=null,cover=null,sel=null,tool='select',draft=null,drag=null,hover=null
let cursor=0,zoom=1,past=[],future=[],dirty=false,library=[],timer,clip=null,loading=0
const desktop=window.pulseDesktop&&window.chrome?.webview
let revision=0,saving=false
const canvas=$('chart'),overview=$('overview'),dialog=$('dialog')
function toast(msg){clearTimeout(timer);$('toast').textContent=msg;$('toast').hidden=false;timer=setTimeout(()=>$('toast').hidden=true,3300)}
function modal(title,html){
  pause()
  $('heading').textContent=title;$('content').innerHTML=html
  if(!dialog.open)dialog.showModal()
}
$('close').onclick=()=>dialog.close()
const fail=e=>{if(dialog.open)dialog.close();toast(e.message||String(e));console.error(e)}
const blank=()=>({title:'新建谱面',artist:'',creator:'',lanes:4,diff:'hd',level:'',duration:120000,bpm:120,offset:0,notes:[]})
const beat=()=>60000/doc.bpm
const step=()=>beat()/(+$('snap').value||4)
const quant=(t,free=false)=>Math.round(clamp(free||!+$('snap').value?t:doc.offset+Math.round((t-doc.offset)/step())*step(),0,doc.duration))
function selectTool(k){
  tool=k;draft=drag=hover=null
  for(const el of $('tools').children) el.classList.toggle('active',el.dataset.k===tool)
  canvas.style.cursor=tool==='select'?'default':tool==='erase'?'cell':'crosshair'
  $('hint').textContent=tools[k][2];$('chainControls').hidden=k!=='chain';draw()
}
names.forEach((k,j)=>{
  const b=document.createElement('button')
  b.style.setProperty('--c',col(k));b.dataset.k=k
  b.innerHTML=icon(k)+tools[k][0]+'<small>'+(j+1)+'</small>'
  b.onclick=()=>selectTool(k);$('tools').append(b)
})
function snapshot(){return {doc:copy(doc),idx:doc.notes.indexOf(sel),music,cover}}
function before(){
  revision++
  past.push(snapshot());if(past.length>70)past.shift()
  future=[];dirty=true
}
function restore(from,to){
  if(!from.length)return
  revision++
  pause();draft=drag=null;to.push(snapshot())
  const last=from.pop();doc=last.doc;sel=doc.notes[last.idx]||null;dirty=true
  if(cover!==last.cover)setCover(last.cover)
  if(music!==last.music)setMusic(last.music)
  cursor=Math.min(doc.duration,cursor);refresh()
}
$('undo').onclick=()=>restore(past,future)
$('redo').onclick=()=>restore(future,past)
function setCover(file){
  if(coverURL)URL.revokeObjectURL(coverURL)
  cover=file;coverURL=file?URL.createObjectURL(new Blob([file.bytes])):''
  $('cover').style.backgroundImage=file?'url('+coverURL+')':''
  $('cover').innerHTML=file?'':icon('music')
}
function refresh(){
  if(desktop)document.title=(dirty?'* ':'')+doc.title+'  ·  Pulse 谱面工坊'
  $('title').textContent=doc.title;$('artist').textContent=doc.artist||'未知艺术家'
  $('lanes').textContent=doc.lanes+'K'
  $('level').textContent=doc.diff.toUpperCase()+(doc.level?' Lv.'+doc.level:'')
  $('tempo').textContent=+doc.bpm.toFixed(3)+' BPM'
  $('offset').value=doc.offset;$('duration').textContent=clock(doc.duration)
  $('undo').disabled=!past.length;$('redo').disabled=!future.length
  $('state').textContent=dirty?'● 未导出':music?'音频已载入':'无音频'
  $('state').style.color=dirty?'#d5b8ff':''
  const issues=doc.notes.filter(n=>n.legacy)
  $('state').onclick=null;$('state').style.cursor='default';$('state').title=''
  if(issues.length){
    $('state').textContent='⚠ '+issues.length+' 处旧谱异常 · 定位'
    $('state').title='原始异常记录会保留至手动修改，点击依次定位'
    $('state').style.color='#ffbf70';$('state').style.cursor='pointer'
    $('state').onclick=()=>{
      sel=issues[(issues.indexOf(sel)+1)%issues.length]
      pause();seek(Math.max(0,sel.t-beat()));inspect()
    }
  }
  const counts={tap:0,hold:0,slide:0,chain:0}
  doc.notes.forEach(n=>counts[io.kind(n)]++)
  $('total').innerHTML='<strong>'+doc.notes.length.toLocaleString('en-US')+'</strong>个音符'
  $('distribution').innerHTML=kinds.filter(k=>counts[k]).map(k=>`<i style="flex:${counts[k]};background:${col(k)}"></i>`).join('')
  $('stats').innerHTML=kinds.map(k=>`<div class="stat"><i style="background:${col(k)}"></i>${kindLabel[k]}<b>${counts[k]}</b></div>`).join('')
  inspect();draw()
}
function okNote(n,except){
  if(!io.valid(n,doc.lanes)||io.end(n)>doc.duration){toast('请检查轨道、起始时间和键长，音符不能超出谱面');return false}
  if(doc.notes.some(o=>o!==except&&o.x===n.x&&o.t===n.t)){toast('该位置已有音符');return false}
  return true
}
function commit(n,old=null){
  if(!okNote(n,old))return false
  delete n.legacy;delete n.warning
  before()
  if(old)doc.notes[doc.notes.indexOf(old)]=n
  else doc.notes.push(n)
  sel=n;refresh();return true
}
function removeNote(n){
  if(!n)return
  before();doc.notes.splice(doc.notes.indexOf(n),1);if(n===sel)sel=null;refresh()
}
$('delete').onclick=()=>removeNote(sel)
const options=(pairs,current)=>pairs.map(([v,l])=>`<option value="${v}" ${v==current?'selected':''}>${l}</option>`).join('')
const laneOptions=x=>options(Array.from({length:doc.lanes},(_,i)=>[i,'轨道 '+(i+1)]),x)
function inspect(){
  const box=$('inspector')
  $('delete').disabled=!sel
  if(!sel){box.innerHTML='<div class="tip">选择一个音符，即可调整时间、轨道和转折点。</div>';return}
  const k=io.kind(sel),vs=io.vertices(sel)
  box.innerHTML=`<div class="row" style="color:${col(k)}">${icon(k)}<strong>${kindLabel[k]}</strong><button id="locate">定位</button></div>
    <label>时间 (ms)<input type="number" min="0" id="nt" value="${sel.t}"></label>
    <label>起始轨道<select id="nx">${laneOptions(sel.x)}</select></label>
    <div class="segs">${sel.s.map((s,i)=>`<div class="seg"><span>${i+1}</span>${s.h?'<input title="长按时长（毫秒）" type="number" min="1" value="'+s.h+'"><small>ms</small>':'<select title="滑动至">'+laneOptions(vs[i+1].x)+'</select>'}<button title="移除此段">${icon('x')}</button></div>`).join('')}</div>
    <div class="row" style="margin:10px 0 0"><button class="secondary" style="margin:0;flex:1" id="addH">+ 长按</button><button class="secondary" style="flex:1" id="addD">+ 滑动</button></div>`
  $('locate').onclick=()=>seek(sel.t)
  if(sel.legacy)box.insertAdjacentHTML('afterbegin','<p style="color:#ffbf70;margin-bottom:10px">'+esc(sel.warning)+'。未编辑时保留原记录。</p>')
  const update=fn=>{let n=copy(sel);fn(n);if(!commit(n,sel))inspect()}
  $('nt').onchange=e=>update(n=>n.t=Math.round(+e.target.value))
  $('nx').onchange=e=>update(n=>n.x=+e.target.value)
  box.querySelectorAll('.seg').forEach((el,i)=>{
    el.querySelector('input,select').onchange=e=>update(n=>{
      if(n.s[i].h)n.s[i].h=Math.round(+e.target.value)
      else n.s[i].d=+e.target.value-vs[i].x
    })
    el.querySelector('button').onclick=()=>update(n=>n.s.splice(i,1))
  })
  $('addH').onclick=()=>update(n=>n.s.push({h:Math.round(beat())}))
  $('addD').onclick=()=>update(n=>n.s.push({d:vs.at(-1).x===doc.lanes-1?-1:1}))
}
$('offset').onchange=e=>{before();doc.offset=clamp(Math.round(+e.target.value),-60000,60000);refresh()}
$('snap').onchange=$('wave').onchange=()=>draw()


// Use the audio clock for playback. Decoded peaks feed both waveform views.
let actx,output,buffer=null,player=null,peaks=null,peakMax=1,coverURL='',playing=false,anchor=0,anchorTime=0,lastBeat=-1,frame=0
let loopA=null,loopB=null,hits=false,lastHit=-1
function setLoop(a=null,b=null){
  loopA=a;loopB=b
  $('loop').classList.toggle('active',a!==null)
  $('loop').textContent=a===null?'A–B':b===null?'设 B':'循环中'
  $('loop').title=a===null?'设当前时间为循环起点 A':b===null?'起点 '+clock(a,true)+'，在后方点击设终点，原处点击取消':clock(a,true)+' – '+clock(b,true)+'，点击取消循环'
  draw()
}
$('loop').onclick=()=>{
  if(loopA===null){setLoop(Math.round(cursor));toast('已设起点 A，移到结束位置后点击「设 B」')}
  else if(loopB!==null||Math.abs(cursor-loopA)<100)setLoop()
  else{
    const a=Math.min(loopA,Math.round(cursor)),b=Math.max(loopA,Math.round(cursor))
    setLoop(a,b);seek(a)
  }
}
$('hits').onclick=()=>{
  hits=!hits;$('hits').setAttribute('aria-pressed',String(hits))
  toast('音符提示音已'+(hits?'开启':'关闭'))
}
function initAudio(){
  if(!actx){actx=new AudioContext();output=actx.createGain();output.connect(actx.destination);output.gain.value=+$('vol').value/100}
  return actx
}
async function setMusic(file){
  music=file;buffer=peaks=null
  if(!file)return
  try{
    const decoded=await initAudio().decodeAudioData(new Uint8Array(file.bytes).buffer)
    if(file!==music)return
    buffer=decoded
    const data=buffer.getChannelData(0),size=Math.ceil(buffer.duration*200)
    peaks=new Float32Array(size);peakMax=.001
    for(let i=0;i<data.length;i+=3){
      const p=Math.floor(i*200/buffer.sampleRate),v=Math.abs(data[i])
      if(v>peaks[p])peaks[p]=v
      if(v>peakMax)peakMax=v
    }
    if(playing)startPlayer()
    else draw()
  }catch(e){if(file===music)toast('浏览器无法解码音频，请更换为 MP3 或 WAV')}
}
function peak(t,length){
  if(!peaks)return 0
  let v=0
  for(let i=Math.max(0,Math.floor(t/5)),e=Math.min(peaks.length,Math.ceil((t+length)/5));i<e;i++)v=Math.max(v,peaks[i])
  return v/peakMax
}
const rate=()=>parseFloat($('rate').value)
function startPlayer(){
  if(player){player.stop();player=null}
  anchor=cursor;anchorTime=actx.currentTime
  if(buffer&&cursor<buffer.duration*1000){
    player=actx.createBufferSource();player.buffer=buffer;player.playbackRate.value=rate()
    player.connect(output);player.start(0,cursor/1000)
  }
  lastBeat=Math.ceil((cursor-doc.offset)/beat())-1
  lastHit=cursor-.01
}
function clickSound(hz,volume){
  const osc=actx.createOscillator(),g=actx.createGain(),t=actx.currentTime
  osc.frequency.value=hz;g.gain.setValueAtTime(volume,t);g.gain.exponentialRampToValueAtTime(.0001,t+.042)
  osc.connect(g).connect(output);osc.start();osc.stop(t+.05)
}
function tick(){
  if(!playing)return
  cursor=Math.min(doc.duration,anchor+(actx.currentTime-anchorTime)*rate()*1000)
  if(loopB!==null&&cursor>=loopB){cursor=loopA;startPlayer()}
  const i=Math.floor((cursor-doc.offset)/beat())
  if($('metro').checked&&i>lastBeat){
    clickSound(i%4?950:1450,.19)
  }
  if(hits&&doc.notes.some(n=>n.t>lastHit&&n.t<=cursor))clickSound(1950,.25)
  lastHit=cursor
  lastBeat=i;draw()
  if(cursor>=doc.duration)pause()
  else frame=requestAnimationFrame(tick)
}
function play(){
  if(playing)return
  if(cursor>=doc.duration)cursor=0
  initAudio().resume();playing=true;hover=null;startPlayer();$('play').innerHTML=icon('pause');tick()
}
function pause(){
  if(!playing)return
  playing=false;cancelAnimationFrame(frame)
  if(player)player.stop()
  player=null;$('play').innerHTML=icon('play');draw()
}
function seek(t){
  cursor=clamp(t,0,doc.duration)
  if(loopB!==null&&(cursor<loopA||cursor>loopB))setLoop()
  if(playing)startPlayer()
  draw()
}
$('play').onclick=()=>playing?pause():play()
$('home').onclick=()=>seek(0)
$('next').onclick=()=>seek(doc.notes.reduce((v,n)=>n.t>cursor+1?Math.min(v,n.t):v,doc.duration))
$('rate').onchange=()=>{if(playing)startPlayer()}
let unmuted=65
$('vol').oninput=()=>{const v=+$('vol').value;if(output)output.gain.value=v/100;$('mute').innerHTML=icon(v?'volume':'mute')}
$('mute').onclick=()=>{let v=+$('vol').value;if(v)unmuted=v;$('vol').value=v?0:unmuted;$('vol').oninput()}
function scrub(e){seek((e.clientX-overview.getBoundingClientRect().left)/overview.clientWidth*doc.duration)}
overview.onpointerdown=e=>{overview.setPointerCapture(e.pointerId);scrub(e)}
overview.onpointermove=e=>{if(overview.hasPointerCapture(e.pointerId))scrub(e)}
function context(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight,r=devicePixelRatio||1
  if(canvas.width!==Math.round(w*r)||canvas.height!==Math.round(h*r)){canvas.width=Math.round(w*r);canvas.height=Math.round(h*r)}
  const c=canvas.getContext('2d');c.setTransform(r,0,0,r,0,0);c.clearRect(0,0,w,h)
  return {c,w,h}
}
function drawOverview(){
  const {c,w,h}=context(overview),pos=cursor/doc.duration*w
  const unit=doc.duration/w
  if(loopA!==null){
    c.fillStyle='#9d85ff45'
    if(loopB!==null)c.fillRect(loopA/unit,0,(loopB-loopA)/unit,h)
    c.fillStyle='#f6b683';c.fillRect(loopA/unit,0,2,h)
    if(loopB!==null)c.fillRect(loopB/unit,0,2,h)
  }
  if(peaks){
    for(let i=0;i<w;i+=3){
      c.fillStyle=i<pos?'#af98ff':'#56576f'
      const a=Math.max(1,peak(i*unit,unit*3)*(h-5))
      c.fillRect(i,(h-a)/2,2,a)
    }
  }else{
    c.fillStyle='#3f4055';c.fillRect(0,h/2-1,w,2)
    c.fillStyle='#8685ac';for(let n of doc.notes)c.fillRect(n.t/unit,h*.3,1,h*.4)
  }
  c.fillStyle='#eee8ff';c.fillRect(pos-1,0,2,h)
}
TrackSkin.loaded.then(()=>draw()).catch(()=>toast('无法加载轨道图片，请重新构建编辑器'))
// One linear axis, in CSS pixels per millisecond, for every lane and note type.
// BPM determines the editing grid only. Perspective never enters this transform.
const baseScrollSpeed=480
function timeAxis(base,scale,now){
  return {scale,Y:t=>base-(t-now)*scale,timeAt:y=>now+(base-y)/scale}
}
function geometry(){
  const w=canvas.clientWidth,h=canvas.clientHeight,cols=doc.lanes
  const wave=$('wave').checked&&peaks&&w>455
  const scale=zoom*baseScrollSpeed/1000
  return TrackSkin.geometry(w,h,cols,wave,scale)
}
function rect(c,x,y,w,h,r,fill,border){
  c.beginPath();c.roundRect(x,y,w,h,r);if(fill){c.fillStyle=fill;c.fill()}if(border){c.strokeStyle=border;c.lineWidth=1;c.stroke()}
}
function draw(){
  if(!doc||!TrackSkin.ready)return
  const {c}=context(canvas),g=geometry(),{w,h,l,r,width,lane,base,scale,wave,X,Y}=g
  if(!w||!h)return
  const label=(txt,x,y,color='#87899e',align='center',font='12px Consolas,monospace')=>{
    c.fillStyle=color;c.font=font;c.textAlign=align;c.textBaseline='middle';c.fillText(txt,x,y)
  }
  const line=(x,y,x2,y2,color,size=1)=>{
    c.strokeStyle=color;c.lineWidth=size;c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.stroke()
  }
  const start=g.timeAt(h+20),stop=g.timeAt(-20)
  TrackSkin.stage(c,g,line)
  if(wave){
    const center=g.waveX
    c.fillStyle='#10111bec';c.fillRect(center-39,0,78,h)
    line(center,0,center,h,'#414059')
    for(let y=0;y<h;y+=2){
      const t=g.timeAt(y)
      const a=peak(t,2/scale)*33
      c.fillStyle=y>base?'#474058':'#7165a1';c.fillRect(center-a,y,a*2,1.25)
    }
  }
  const div=+$('snap').value||1,interval=beat()/div
  for(let i=Math.ceil((Math.max(0,start)-doc.offset)/interval);i<=(Math.min(stop,doc.duration)-doc.offset)/interval;i++){
    const t=doc.offset+i*interval,y=Math.floor(Y(t))+.5,bar=i%(div*4)===0,strong=i%div===0
    if(!strong&&interval*scale<5)continue
    if(y>base)continue
    const left=l,right=r,ruler=r+g.rail
    line(left,y,right,y,bar?'#e8c79f77':strong?'#d6b59544':'#bd9c861e',bar?1.5:1)
    if(strong){
      line(ruler+2,y,ruler+(bar?13:8),y,bar?'#a49aca':'#565872')
      if(bar||scale*beat()>48)label(bar?pad(Math.floor(i/div/4)+1,3):String(((i/div)%4+4)%4+1),ruler+(bar?20:15),y,bar?'#d1c5ff':'#82839a','left',bar?'bold 13px Consolas':'11px Consolas')
      if(!wave&&w>400&&bar)label(clock(t),left-g.rail-12,y,'#85869d','right')
    }
  }
  c.save();c.beginPath();c.rect(0,0,w,base+g.noteH/2+4);c.clip()
  const visible=n=>n.t<=stop&&io.end(n)>=start
  const note=(n,selected=false,alpha=1)=>TrackSkin.note(c,g,n,selected,alpha)
  for(const n of doc.notes)if(n!==sel&&visible(n))note(n)
  if(sel&&visible(sel)&&!drag?.moving)note(sel,true)
  if(drag?.preview)note(drag.preview,true,.8)
  if(draft)note(draft,true)
  if(!playing&&hover&&!drag&&!draft&&['tap','hold','slide','chain'].includes(tool)){
    note({x:hover.x,t:hover.t,s:tool==='tap'?[]:[{h:1}]},false,.48)
  }
  c.restore()
  TrackSkin.keyboard(c,g,line,label)
  $('time').textContent=clock(cursor,true)
  $('measure').textContent='小节 '+pad(Math.floor((cursor-doc.offset)/beat()/4)+1,3)
  $('elapsed').textContent=clock(cursor)
  drawOverview()
}
function setZoom(v){
  zoom=clamp(Math.round(v*10)/10,.3,4)
  $('zoom').textContent=zoom.toFixed(1)+'×'
  $('zoom').title='每秒谱面时间移动 '+Math.round(baseScrollSpeed*zoom)+' 像素，点击重置流速'
  draw()
}
$('zoomOut').onclick=()=>setZoom(zoom-.1);$('zoomIn').onclick=()=>setZoom(zoom+.1);$('zoom').onclick=()=>setZoom(1)
window.addEventListener('resize',draw)


function point(e){
  const {l,r,lane,base,timeAt,ex,noteH}=geometry(),box=canvas.getBoundingClientRect()
  const px=e.clientX-box.left,py=e.clientY-box.top,raw=timeAt(ex?Math.min(py,base):py)
  if(ex&&py>base+noteH/2)return {px,py,raw:cursor,t:quant(cursor,e.altKey),inside:false}
  return {px,py,raw,t:quant(raw,e.altKey),x:clamp(Math.floor((px-l)/lane),0,doc.lanes-1),inside:px>=l&&px<r}
}
function hit(p){
  const {X,Y,noteW,noteH}=geometry()
  const rowWidth=noteW
  const radius=Math.max(7,noteH*.55)
  let result=null,best=Infinity
  for(const n of doc.notes){
    if(Y(n.t)<p.py-radius-1||Y(io.end(n))>p.py+radius+1)continue
    const vs=io.vertices(n)
    for(let i=0;i<vs.length;i++){
      const v=vs[i],prev=vs[i-1]||v,y=Y(v.t),x=X(v.x)
      let distance=Math.abs(p.py-y)
      const head=Math.abs(x-p.px)<noteW*.5+2&&distance<=radius
      if(!head){
        if(v.x===prev.x&&Math.abs(X(v.x)-p.px)<rowWidth*.34&&p.py>=y&&p.py<=Y(prev.t))distance=radius+2
        else if(v.x!==prev.x&&distance<=radius&&(x-p.px)*(X(prev.x)-p.px)<=0)distance+=1
        else continue
      }
      if(distance<best){result={n,tail:head&&i>0&&i===vs.length-1&&!!n.s[i-1].h};best=distance}
    }
  }
  return result
}
function finishChain(){
  if(!draft?.s.length){toast('请先添加长按或滑动段');return}
  if(commit(draft)){draft=null;draw()}
}
$('finish').onclick=finishChain
$('cancelChain').onclick=()=>{draft=null;draw()}
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onpointerdown=e=>{
  if(e.button>2)return
  pause();canvas.focus()
  const p=point(e),target=p.inside&&hit(p)
  if(e.button===2){if(draft){draft=null;draw()}else if(target)removeNote(target.n);return}
  if(e.button===1||!p.inside){
    drag={pan:true,p,origin:cursor};canvas.setPointerCapture(e.pointerId);return
  }
  if(tool==='erase'){if(target)removeNote(target.n);return}
  if(tool==='select'){
    sel=target?.n||null;inspect();draw()
    if(sel){drag={moving:true,n:sel,p,tail:target.tail};canvas.setPointerCapture(e.pointerId)}
    return
  }
  const n={t:p.t,x:p.x,s:[]}
  if(tool==='tap'){commit(n);return}
  if(tool==='chain'){
    if(!draft)draft=n
    else{
      const v=io.vertices(draft).at(-1)
      if(p.x!==v.x)draft.s.push({d:p.x-v.x})
      else if(p.t>v.t)draft.s.push({h:p.t-v.t})
      else toast('长按段需向上延伸，换轨时请直接点目标轨')
    }
    draw();return
  }
  drag={p,n};canvas.setPointerCapture(e.pointerId)
}
function preview(e,p){
  const a=drag.p,n=copy(drag.n)
  if(drag.moving){
    if(drag.tail){
      const v=io.vertices(n).at(-2)
      n.s.at(-1).h=Math.max(1,p.t-v.t)
    }else{
      n.x+=p.x-a.x
      n.t=Math.abs(p.py-a.py)<3?n.t:quant(n.t+p.raw-a.raw,e.altKey)
    }
  }else if(tool==='hold'){
    if(a.t===p.t)return null
    n.t=Math.min(a.t,p.t);n.s=[{h:Math.abs(p.t-a.t)}]
  }else{
    if(p.x===a.x)return null
    n.s=[{d:p.x-a.x}]
  }
  return n
}
canvas.onpointermove=e=>{
  const p=point(e)
  if(drag?.pan){seek(drag.origin+(p.py-drag.p.py)/geometry().scale);return}
  if(drag)drag.preview=preview(e,p)
  hover=p.inside?p:null
  $('pos').textContent=hover?'轨道 '+(p.x+1)+'   ·   '+clock(p.t,true)+'   ·   '+p.t+' ms':'拖动移动时间轴'
  if(!playing)draw()
}
canvas.onpointerup=e=>{
  if(!drag)return
  const a=drag.p,p=point(e)
  if(!drag.pan&&Math.hypot(p.px-a.px,p.py-a.py)>3){
    const n=preview(e,p)
    if(n)commit(n,drag.moving?drag.n:null)
    else toast(tool==='hold'?'请纵向拖出长按时长':'请横向拖到另一轨道')
  }
  drag=null;draw()
}
canvas.onpointercancel=()=>{drag=null;draw()}
canvas.onpointerleave=()=>{hover=null;$('pos').textContent='滚轮移动时间轴';draw()}
canvas.addEventListener('wheel',e=>{
  e.preventDefault()
  if(e.ctrlKey||e.metaKey)setZoom(zoom-Math.sign(e.deltaY)*.1)
  else{pause();seek(cursor-Math.sign(e.deltaY)*step()*(e.shiftKey?4:1))}
},{passive:false})
$('time').onclick=()=>{
  modal('跳转到时间','<form><label>时间（毫秒）<input type="number" min="0" max="'+doc.duration+'" id="at" value="'+Math.round(cursor)+'" autofocus required></label><div class="end"><button class="primary">跳转</button></div></form>')
  $('at').select()
  $('at').form.onsubmit=e=>{e.preventDefault();seek(+$('at').value);dialog.close()}
}
window.addEventListener('keydown',e=>{
  if(dialog.open||!doc)return
  if(e.target.matches('input,select')&&!(e.ctrlKey&&['s','o'].includes(e.key.toLowerCase()))){
    if(e.key==='Enter'||e.key==='Escape')e.target.blur()
    if(e.key!==' '||e.target.type==='checkbox')return
  }
  const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase()
  if(mod){
    if(k==='z')$(e.shiftKey?'redo':'undo').click()
    else if(k==='y')$('redo').click()
    else if(k==='c'&&sel)clip=copy(sel)
    else if(k==='v'&&clip)commit({...copy(clip),t:quant(cursor)})
    else if(k==='s')$('export').click()
    else if(k==='o')$('open').click()
    else return
  }else if(k===' '){if(!e.repeat)$('play').click()}
  else if(k==='escape'){draft=drag=sel=null;inspect();draw()}
  else if(k==='enter'&&draft)finishChain()
  else if(k==='delete'||k==='backspace'){
    if(draft){if(draft.s.length)draft.s.pop();else draft=null;draw()}
    else if(sel)removeNote(sel)
  }else if(k==='home')seek(0)
  else if(k==='end')seek(doc.duration)
  else if(['arrowup','arrowdown','arrowleft','arrowright'].includes(k)){
    const dir=['arrowup','arrowright'].includes(k)?1:-1
    if(e.shiftKey&&sel){
      let n=copy(sel)
      if(k==='arrowleft'||k==='arrowright')n.x+=dir
      else n.t+=dir*Math.round(step())
      commit(n,sel)
    }else seek(cursor+dir*step())
  }else if(/^[1-6]$/.test(k))selectTool(names[+k-1])
  else{
    const index={4:'dfjk',5:'dfgjk',6:'sdfjkl'}[doc.lanes].indexOf(k)
    if(index<0||e.altKey||e.repeat)return
    commit({x:index,t:quant(cursor),s:[]})
  }
  e.preventDefault()
})
if(!desktop)window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})


// File import, folder library and project settings
const is=(f,re)=>f&&re.test(f.name)
const reAudio=/\.(mp3|m4a|ogg|wav)$/i,reCover=/\.(png|webp|jpe?g)$/i
const stem=f=>f.name.replace(/\.[^.]+$/,'')
const baseName=f=>stem(f).replace(/_[456]k_[a-z0-9]+$/i,'')
const parseName=f=>stem(f).match(/_([456])k_([a-z0-9]+)$/i)
const lookup=f=>window.SONGS?.[baseName(f).toLowerCase()]
async function read(f){
  if(!f||f.bytes instanceof Uint8Array)return f
  if(f.size>300*1024*1024)throw Error('单个文件不能超过 300 MB')
  return {name:f.name,bytes:new Uint8Array(await f.arrayBuffer())}
}
function reset(next,src,a,c,sample=false){
  revision++
  pause();doc=next;source=src;dirty=false;past=[];future=[];sel=null
  loopA=loopB=null;$('loop').classList.remove('active');$('loop').textContent='A–B';$('loop').title='设当前时间为循环起点 A'
  cursor=sample?33960:Math.max(0,(doc.notes[0]?.t||0)-beat())
  if(sample)sel=doc.notes.find(n=>n.t===34541&&n.s[0]?.h)
  setCover(c);setMusic(a);selectTool('select');setZoom(zoom);refresh()
}
function checkReplace(){return !dirty||confirm('当前有未导出的编辑，继续将放弃这些更改。确定继续吗？')}
async function openFiles(files,sample=false){
  if(!files.length)return
  const token=++loading
  try{
    const packages=files.filter(f=>is(f,/\.mcz$/i))
    if(packages.length>1){catalog(files);return}
    if(packages.length)files=await io.unzip((await read(packages[0])).bytes)
    const imds=files.filter(f=>is(f,/\.imd$/i))
    if(imds.length>1){catalog(files);return}
    const imd=imds[0],mcs=files.filter(f=>is(f,/\.mc$/i))
    const mcf=mcs.find(f=>imd&&stem(f).toLowerCase()===stem(imd).toLowerCase())||(mcs.length===1?mcs[0]:null)
    const mc=mcf?JSON.parse(io.decode((await read(mcf)).bytes)):null
    if(mc&&(+mc.meta?.mode!==7||!Array.isArray(mc.note)))throw Error('此编辑器支持节奏大师模式（mode 7）的 MC')
    if(mc&&mc.note.some(n=>n.column!=null||n.endbeat!=null||n.seg!=null))throw Error('该 MC 含内嵌音符，无法按 IMD 配套格式读取')
    const find=(re,name)=>files.find(f=>f.name===name&&is(f,re))||files.find(f=>is(f,re))
    const a=await read(find(reAudio,mc?.note.find(n=>n.sound)?.sound)),c=await read(find(reCover,mc?.meta.background))
    if(token!==loading)return
    if(!imd&&!mcf){
      if(!a&&!c)throw Error('请选择 MCZ、IMD 或配套的 MC、音频、封面文件')
      if(packages.length)throw Error('MCZ 中没有配套谱面')
      pause();before()
      if(a){await setMusic(a);syncDuration()}
      if(c)setCover(c)
      refresh();toast('已更新当前谱面素材');return
    }
    const orig=imd?io.readIMD((await read(imd)).bytes,Number(parseName(imd)?.[1]||6)):null
    if(token!==loading)return
    if(!imd&&!confirm('这个 MC 仅包含歌曲资料。缺少同名 IMD 将打开空谱，是否继续？'))return
    if(!sample&&!checkReplace())return
    const f=imd||mcf,info=lookup(f),meta=mc?.meta,version=meta?.version||'',parts=parseName(f)||version.match(/_([456])k_([a-z0-9]+)/i)
    const d=blank()
    d.notes=orig?.notes||[];d.duration=orig?.duration||120000;d.bpm=orig?.bpm||+mc?.time?.[0]?.bpm||120
    const needed=d.notes.reduce((m,n)=>n.legacy?m:io.vertices(n).reduce((r,v)=>Math.max(r,v.x+1),m),4)
    d.lanes=Math.max(needed,+(parts?.[1]||4))
    d.diff=parts?.[2].toLowerCase()||'hd'
    d.title=meta?.song?.title||info?.[0]||baseName(f)
    d.creator=meta?.creator||info?.[2]||'';d.artist=meta?.song?.artist||info?.[1]||''
    d.level=version.match(/Lv\.?\s*(\d+(?:\.\d+)?)/i)?.[1]||info?.[3]?.[d.lanes+d.diff]||''
    if(d.bpm<1||d.bpm>2000||!Number.isFinite(d.bpm))throw Error('BPM 超出可用范围')
    reset(d,{orig,mc},a,c,sample)
    if(!sample)toast('已打开 '+d.title+' · '+d.notes.length+' 个音符'+(a?'':' · 可拖入音频'))
  }catch(e){fail(e)}
}
function syncDuration(){
  if(buffer)doc.duration=Math.max(Math.round(buffer.duration*1000),doc.notes.reduce((m,n)=>Math.max(m,io.end(n)),0))
  cursor=Math.min(cursor,doc.duration)
}
function catalog(files){
  const groups=new Map(),entries=[]
  for(let f of files){
    if(!is(f,/\.(mc|imd|mcz|ogg|wav|mp3|m4a|png|webp|jpe?g)$/i))continue
    const folder=(f.webkitRelativePath||f.name).slice(0,-f.name.length)
    if(!groups.has(folder))groups.set(folder,[])
    groups.get(folder).push(f)
  }
  for(const [folder,list] of groups){
    const charts=list.filter(f=>is(f,/\.(imd|mcz)$/i))
    for(const f of charts){
      const pkg=is(f,/\.mcz$/i),parts=parseName(f),info=lookup(f)
      const matches=ff=>baseName(ff).toLowerCase()===baseName(f).toLowerCase()
      const group=pkg?[f]:[f,...list.filter(ff=>is(ff,/\.mc$/i)&&stem(ff)===stem(f)||((is(ff,reAudio)||is(ff,reCover))&&(matches(ff)||list.length<25)))]
      const tag=pkg?'MCZ':parts?parts[1]+'K · '+parts[2].toUpperCase():'IMD'
      entries.push({name:info?.[0]||baseName(f),tag,group,q:[f.name,folder,tag,info?.[0],info?.[1]].join(' ').toLowerCase()})
    }
  }
  if(!entries.length){toast('未找到 IMD 或 MCZ 文件');return}
  entries.sort((a,b)=>Number(b.tag==='MCZ')-Number(a.tag==='MCZ')||a.name.localeCompare(b.name,'zh-CN'))
  library=entries;showCatalog()
}
function showCatalog(){
  modal('本地谱库',`<div class="row"><input id="search" placeholder="搜索曲名、文件名、4K、HD…" autofocus><button class="secondary" id="folder">选择文件夹</button></div><p class="tip" id="result"></p><div id="catalog"></div><div class="end"><button id="sample" class="secondary">打开示例《Sthenno》</button></div>`)
  $('folder').onclick=()=>$('directory').click()
  $('sample').hidden=!window.DEMO
  $('sample').onclick=()=>{dialog.close();loadSample(false)}
  function search(){
    const q=$('search').value.trim().toLowerCase().split(/\s+/)
    const list=library.filter(e=>q.every(k=>e.q.includes(k)))
    $('result').textContent=library.length?'共 '+list.length+' 个谱面'+(list.length>150?'，显示前 150 个，请搜索缩小范围。':''):'选择 malody 文件夹，即可浏览 MCZ 和各难度的 IMD。文件只在本地读取，刷新后需重新选择。'
    $('catalog').replaceChildren()
    for(let item of list.slice(0,150)){
      const b=document.createElement('button')
      b.innerHTML='<span>'+esc(item.name)+'</span><span class="tag">'+esc(item.tag)+'</span>'
      b.title=item.group[0].webkitRelativePath||item.group[0].name
      b.onclick=()=>{dialog.close();openFiles(item.group)}
      $('catalog').append(b)
    }
  }
  $('search').oninput=search;search()
}
$('library').onclick=showCatalog
$('directory').onchange=e=>{const list=Array.from(e.target.files);e.target.value='';catalog(list)}
$('open').onclick=()=>{pause();$('files').click()}
$('files').onchange=e=>{const list=Array.from(e.target.files);e.target.value='';openFiles(list)}
window.ondragover=e=>{e.preventDefault();if(!dialog.open)$('drop').hidden=false}
window.ondragleave=e=>{if(!e.relatedTarget)$('drop').hidden=true}
window.ondrop=e=>{e.preventDefault();$('drop').hidden=true;if(!dialog.open)openFiles(Array.from(e.dataTransfer.files))}
function settings(fresh){
  const d=fresh?blank():doc
  const field=(name,title,attrs='',wide=false)=>`<label class="${wide?'wide':''}">${title}<input name="${name}" value="${esc(d[name])}" ${attrs}></label>`
  const select=(name,title,items)=>`<label>${title}<select name="${name}">${options(items,d[name])}</select></label>`
  modal(fresh?'新建谱面':'曲目信息',`<form id="settings"><div class="formgrid">
    ${field('title','曲名','required maxlength="120"',true)}
    ${field('artist','艺术家')}${field('creator','谱师')}
    ${field('bpm','BPM','type="number" required min="1" max="2000" step="any"')}
    ${field('duration','总时长 (ms)','type="number" required min="1" max="86400000"')}
    ${select('lanes','轨道数',[[4,'4K'],[5,'5K'],[6,'6K']])}
    <label>版本标记<input value="RM" readonly></label>
    ${select('diff','难度',[...new Set([...Object.keys(diffs),d.diff])].map(v=>[v,v.toUpperCase()+' '+(diffs[v]||'')]))}
    ${field('level','等级','type="number" min="0" max="999" step="any" placeholder="可留空"')}
    <label class="wide">音频 · ${!fresh&&music?esc(music.name):'可稍后拖入'}<input type="file" accept=".mp3,.wav,.ogg,.m4a" id="newAudio"></label>
    <label class="wide">封面 · ${!fresh&&cover?esc(cover.name):'可选'}<input type="file" accept=".jpg,.jpeg,.png,.webp" id="newCover"></label>
    </div><p class="tip">更换音频时自动匹配时长。调整 BPM 只改变网格和节拍表，音符保留原始毫秒位置。</p>
    <div class="end"><button class="primary">${fresh?'创建谱面':'保存修改'}</button></div></form>`)
  $('settings').onsubmit=async e=>{
    e.preventDefault()
    const values=Object.fromEntries(new FormData(e.target))
    for(const key of ['duration','lanes','bpm'])values[key]=+values[key]
    values.title=values.title.trim()
    if(!values.title){alert('请填写曲名');return}
    if(d.notes.some(n=>(!n.legacy||d.lanes!==values.lanes)&&!io.valid(n,values.lanes)||io.end(n)>values.duration)){alert('现有音符超出新时长或轨道范围，请先调整音符。');return}
    if(fresh&&!checkReplace())return
    try{
      const a=await read($('newAudio').files[0]),c=await read($('newCover').files[0])
      dialog.close()
      if(fresh){reset({...d,...values},{},null,c);dirty=true}
      else{before();Object.assign(d,values);if(c)setCover(c)}
      if(a){await setMusic(a);syncDuration()}
      cursor=Math.min(cursor,doc.duration);draft=drag=null;refresh()
    }catch(err){fail(err)}
  }
}
$('meta').onclick=()=>settings(false)
$('new').onclick=()=>settings(true)


$('export').onclick=()=>{
  if(saving)return
  pause()
  if(draft){toast('请先完成或取消正在绘制的组合键');return}
  if(!doc.notes.length&&!confirm('当前是空谱，继续导出吗？'))return
  if(!music&&!confirm('没有音频，导出的 MCZ 仅含谱面和现有素材，无法播放歌曲。仍要导出吗？'))return
  try{
    const {name,blob}=io.pack(doc,source.orig,source.mc,music,cover)
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name
    if(desktop){
      const savedRevision=revision
      saving=true;$('export').disabled=true
      const finish=event=>{
        if(!['saved','failed','cancelled'].includes(event.data))return
        desktop.removeEventListener('message',finish)
        URL.revokeObjectURL(a.href)
        saving=false;$('export').disabled=false
        if(event.data==='saved'){
          if(savedRevision===revision)dirty=false
          refresh();toast('MCZ 已保存')
        }else toast(event.data==='cancelled'?'已取消保存':'保存失败，请重新导出')
      }
      desktop.addEventListener('message',finish)
    }
    document.body.append(a);a.click();a.remove()
    if(desktop)return
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
    dirty=false;refresh();toast('已生成 '+name+' · '+doc.notes.length+' 个音符')
  }catch(e){fail(e)}
}
$('moreHelp').onclick=$('help').onclick=()=>modal('使用帮助',`
  <p><b>打开与新建</b>　将 MCZ 拖入窗口，或同时选择同名 IMD、MC、音频与封面。单独拖入音频或图片会替换当前素材。点击左上角的铅笔修改歌曲资料。</p>
  <p><b>音符流速</b>　顶部 ＋ / − 或 Ctrl + 滚轮调整音符间距，点击倍率恢复 1.0×。同样的时间间隔对应相同的纵向中心距，与 BPM 和键型无关。底部倍率单独调整音乐播放速度。</p>
  <p><b>时间轴</b>　滚轮、方向键或中键拖动浏览，点击上方时间码精确跳转。底部波形可拖动定位。细分 1 / 4 表示一拍四格，起拍偏移只移动编辑网格。按 Alt 暂停吸附。</p>
  <p><b>键型</b>　数字 1–6 切换工具。单击放置单键，纵向拖出长按，横向拖出滑键。组合键依次点击起点、同轨上方的延伸点或其他轨道的滑动目标。Enter 完成，退格退一步，Esc 取消。</p>
  <p><b>精修</b>　选择后拖动，或在右栏调整每一段。Shift + 方向键微调音符。右键删除，Ctrl + C 复制，Ctrl + V 粘贴到判定线。Ctrl + Z / Y 撤销与重做。</p>
  <p><b>循环试听</b>　点击 A–B 设起点，移动至少 100 毫秒后点「设 B」，再播放。点击「循环中」取消。音符图标开关按键提示音。</p>
  <p><b>键盘录入</b>　空格播放与暂停，按轨道字母可在判定线写入单键。4K 用 DFJK，5K 用 DFGJK，6K 用 SDFJKL。</p>
  <p><b>导出</b>　Ctrl + S 保存当前难度的 MCZ。仅支持本地样本所用的 mode 7 配套格式。导入多难度时一次编辑一个难度。请在关闭前导出保存。</p>`)
function loadSample(sample=true){
  const bytes=Uint8Array.from(atob(window.DEMO),ch=>ch.charCodeAt(0))
  return openFiles([{name:'Sthenno.mcz',bytes}],sample)
}
async function launch(){
  if(desktop&&window.pulseDesktop.files.length){
    reset(blank(),{},null,null)
    const files=await Promise.all(window.pulseDesktop.files.map(async(name,i)=>{
      const response=await fetch('/input/'+i)
      if(!response.ok)throw Error('无法打开 '+name)
      return {name,bytes:new Uint8Array(await response.arrayBuffer())}
    }))
    await openFiles(files)
  }else if(window.DEMO)await loadSample()
  else reset(blank(),{},null,null)
}
launch().catch(fail)

