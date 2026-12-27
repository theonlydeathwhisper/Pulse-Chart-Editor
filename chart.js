// All chart times are absolute milliseconds. A path is a sequence of vertical
// holds (h, milliseconds) and horizontal slides (d, signed lane displacement).
const ChartIO = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder()
  const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength)
  const check = (ok,msg) => { if(!ok) throw Error(msg) }
  const end = n => n.s.reduce((t,v)=>t+(v.h||0),n.t)
  const kind = n => n.s.length>1?'chain':!n.s.length?'tap':n.s[0].h?'hold':'slide'
  function vertices(n){
    let t=n.t,x=n.x
    return [{t,x}, ...n.s.map(v=>({t:t+=(v.h||0),x:x+=(v.d||0)}))]
  }
  function valid(n,lanes){
    return n.t>=0 && Number.isInteger(n.t) && end(n)<=86400000 &&
      vertices(n).every(v=>Number.isInteger(v.x)&&v.x>=0&&v.x<lanes) &&
      n.s.every(v=>v.h!=null ? Number.isInteger(v.h)&&v.h>0 : Number.isInteger(v.d)&&v.d!==0)
  }
  function readIMD(b,lanes=6){
    check(b.length>=14,'IMD 文件太短')
    const r=view(b),duration=r.getUint32(0,true),count=r.getUint32(4,true), beats=[],notes=[]
    let p=8
    check(count<=500000&&14+count*12<=b.length&&duration<=86400000,'IMD 头部或时长异常')
    for(let i=0;i<count;i++,p+=12) {
      const t=r.getInt32(p,true),bpm=r.getFloat64(p+4,true)
      check(bpm>0&&bpm<=2000,'IMD 节拍数据异常')
      beats.push({t,bpm})
    }
    const mark=r.getUint16(p,true),num=r.getUint32(p+2,true)
    p+=6
    check(p+num*11===b.length&&num<=500000,'IMD 记录数与文件长度不符')
    let open=null,x,t,begin
    // Preserve anomalous legacy records verbatim until this note is edited.
    function finish(incomplete=false,until=p){
      const zeroHold=open.s.length===1&&open.s[0].h===0
      if(zeroHold)open.s=[]
      check(valid(open,6),'IMD 音符时间或轨道非法')
      if(incomplete||zeroHold||!valid(open,lanes)){
        open.legacy=new Uint8Array(b.subarray(begin,until))
        open.warning=[incomplete?'组合键缺尾':'',zeroHold?'零时长长按':'',!valid(open,lanes)?'轨道越界':''].filter(Boolean).join('、')
      }
      notes.push(open)
      open=null
    }
    for(let i=0;i<num;i++,p+=11){
      const type=r.getUint16(p,true),time=r.getInt32(p+2,true),lane=b[p+6],v=r.getInt32(p+7,true)
      check([0,1,2,33,34,97,98,161,162].includes(type),'未知 IMD 键型 0x'+type.toString(16))
      const first=type<32||!!(type&64),last=type<32||!!(type&128)
      if(first){
        if(open)finish(true)
        begin=p
        open={t:time,x:lane,s:[]}
        x=lane;t=time
      }
      check(open&&t===time&&x===lane,'IMD 组合键不连续，记录 '+(i+1))
      if(type&1){open.s.push({d:v});x+=v}
      else if(type&2){open.s.push({h:v});t+=v}
      else check(v===0,'未知的单键参数')
      if(last)finish(false,p+11)
    }
    if(open)finish(true)
    return {duration,beats,notes,mark,bpm:beats[0]?.bpm||120}
  }
  function writeIMD(doc,orig){
    const {duration,bpm,notes,lanes}=doc
    check(duration>0&&duration<=86400000&&bpm>=1&&bpm<=2000,'请检查时长或 BPM')
    const beats=orig&&orig.bpm===bpm&&orig.duration===duration?orig.beats:
      Array.from({length:Math.ceil(duration*bpm/60000)},(_,i)=>({t:Math.floor(i*60000/bpm),bpm}))
    const num=notes.reduce((k,n)=>k+(n.legacy?n.legacy.length/11:Math.max(1,n.s.length)),0)
    check(num<=500000&&beats.length<=500000,'谱面过大')
    let b=new Uint8Array(14+beats.length*12+11*num),w=view(b),p=8
    w.setUint32(0,duration,true);w.setUint32(4,beats.length,true)
    for(const v of beats){w.setInt32(p,v.t,true);w.setFloat64(p+4,v.bpm,true);p+=12}
    w.setUint16(p,orig?.mark??0x303,true);w.setUint32(p+2,num,true);p+=6
    for(const n of notes){
      if(n.legacy){b.set(n.legacy,p);p+=n.legacy.length;continue}
      check(valid(n,lanes),'发现越界音符，请检查轨道或时长')
      let t=n.t,x=n.x
      for(let j=0;j<Math.max(1,n.s.length);j++){
        const v=n.s[j], flag=n.s.length<2?0:j===0?0x60:j===n.s.length-1?0xa0:0x20
        w.setUint16(p,flag+(!v?0:v.h?2:1),true)
        w.setInt32(p+2,t,true);b[p+6]=x;w.setInt32(p+7,v?.h||v?.d||0,true);p+=11
        t+=v?.h||0;x+=v?.d||0
      }
    }
    return b
  }
  const crcTable=Array.from({length:256},(_,i)=>{
    for(let j=0;j<8;j++) i=(i>>>1)^((i&1)?0xedb88320:0)
    return i
  })
  function crc32(b){
    let c=-1
    for(let i=0;i<b.length;i++) c=(c>>>8)^crcTable[(c^b[i])&255]
    return (c^-1)>>>0
  }
  function zip(files){
    const parts=[],dirs=[]
    let offset=0,size=0
    for(const {name,bytes} of files){
      const s=enc.encode(name),b=new Uint8Array(30+s.length),d=new Uint8Array(46+s.length),w=view(b),v=view(d)
      w.setUint32(0,0x04034b50,true);w.setUint16(4,20,true);w.setUint16(6,2048,true)
      w.setUint16(12,0x5821,true);w.setUint32(14,crc32(bytes),true)
      w.setUint32(18,bytes.length,true);w.setUint32(22,bytes.length,true);w.setUint16(26,s.length,true);b.set(s,30)
      v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);d.set(b.subarray(4,30),6)
      v.setUint32(42,offset,true);d.set(s,46)
      parts.push(b,bytes);dirs.push(d);offset+=b.length+bytes.length;size+=d.length
    }
    const tail=new Uint8Array(22),w=view(tail)
    w.setUint32(0,0x06054b50,true);w.setUint16(8,dirs.length,true);w.setUint16(10,dirs.length,true)
    w.setUint32(12,size,true);w.setUint32(16,offset,true)
    return new Blob([...parts,...dirs,tail],{type:'application/zip'})
  }
  async function unzip(b){
    const r=view(b),items=[]
    let i=b.length-22
    while(i>=0&&i>=b.length-65557&&r.getUint32(i,true)!==0x06054b50)i--
    check(i>=0&&i>=b.length-65557,'MCZ 压缩包不完整')
    const count=r.getUint16(i+10,true)
    let p=r.getUint32(i+16,true),total=0
    for(let j=0;j<count;j++){
      check(r.getUint32(p,true)===0x02014b50,'MCZ 目录损坏')
      const flags=r.getUint16(p+8,true),method=r.getUint16(p+10,true),crc=r.getUint32(p+16,true)
      const length=r.getUint32(p+20,true),raw=r.getUint32(p+24,true),n=r.getUint16(p+28,true),o=r.getUint32(p+42,true)
      const path=b.subarray(p+46,p+46+n)
      let name=dec.decode(path)
      if(!(flags&2048)&&name.includes('�'))name=new TextDecoder('gb18030').decode(path)
      p+=46+n+r.getUint16(p+30,true)+r.getUint16(p+32,true)
      if(!/\.(mc|imd|mp3|wav|ogg|m4a|png|jpe?g|webp)$/i.test(name)||name.startsWith('__MACOSX/'))continue
      check(!(flags&1)&&[0,8].includes(method),'该压缩方式不受支持')
      check((total+=raw)<=300*1024*1024,'解压后超过 300 MB')
      const start=o+30+r.getUint16(o+26,true)+r.getUint16(o+28,true)
      let bytes=b.subarray(start,start+length)
      if(method===8){
        const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
        bytes=new Uint8Array(raw)
        let off=0
        while(true){
          const {value,done}=await reader.read()
          if(done) break
          bytes.set(value,off);off+=value.length
        }
        check(off===raw,'MCZ 解压长度错误')
      }
      check(bytes.length===raw&&crc32(bytes)===crc,'文件校验失败 '+name)
      items.push({name:name.split(/[\\/]/).pop(),bytes})
    }
    return items
  }
  function clean(s){
    return String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,120).replace(/[. ]+$/,'')||'Untitled'
  }
  function pack(doc,orig,mc,audio,cover){
    const base=clean(doc.title),stem=base+'_'+doc.lanes+'k_'+doc.diff
    const suffix=f=>f.name.slice(f.name.lastIndexOf('.')).toLowerCase()
    const bg=cover?base+suffix(cover):'',sound=audio?base+suffix(audio):''
    const version='RM_'+doc.lanes+'k_'+doc.diff+(doc.level?' Lv.'+doc.level:'')
    const data=structuredClone(mc||{effect:[],extra:{test:{divide:4,speed:100,save:0,lock:0,edit_mode:0}}})
    data.meta={$ver:0,id:0,time:Math.floor(Date.now()/1000),mode_ext:{},...data.meta,creator:doc.creator,background:bg,mode:7,version,
      song:{id:0,...data.meta?.song,title:doc.title,artist:doc.artist}}
    data.time=data.time?.length?data.time:[{beat:[0,0,1]}]
    data.time[0].bpm=typeof data.time[0].bpm==='string'?String(doc.bpm):doc.bpm
    data.note=(data.note||[{beat:[0,0,4],x:32}]).filter(n=>!n.sound)
    if(audio)data.note.push({beat:[0,0,1],vol:100,type:1,...mc?.note?.find(n=>n.sound),sound})
    const files=[]
    if(audio)files.push({name:sound,bytes:audio.bytes})
    if(cover)files.push({name:bg,bytes:cover.bytes})
    const ordered={...doc,notes:[...doc.notes].sort((a,b)=>a.t-b.t)}
    files.push({name:stem+'.imd',bytes:writeIMD(ordered,orig)},{name:stem+'.mc',bytes:enc.encode(JSON.stringify(data))})
    return {name:stem+'.mcz',blob:zip(files)}
  }
  return {readIMD,writeIMD,kind,end,vertices,valid,zip,unzip,pack,clean,decode:b=>dec.decode(b)}
})()
if(typeof module!=='undefined')module.exports=ChartIO

