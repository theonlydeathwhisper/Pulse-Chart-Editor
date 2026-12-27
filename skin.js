// The editor uses local PNGs only. Time stays linear for editing and snapping.
const TrackSkin=(()=>{
  const images={},frames=[]
  let ready=false
  for(const [id,b64] of Object.entries(window.PULSE_SKIN||{})){
    const img=new Image()
    img.src='data:image/png;base64,'+b64
    images[id]=img
    frames.push(img.decode())
  }
  // The supplied note faces have lane-dependent slants baked into the PNGs.
  // Center their straight sides once, keeping the bevels at the top and bottom.
  function straighten(id){
    const img=images[id],src=document.createElement('canvas')
    src.width=img.width;src.height=img.height
    const c=src.getContext('2d')
    c.drawImage(img,0,0)
    const pixels=c.getImageData(0,0,img.width,img.height).data
    function bounds(y){
      const alpha=x=>pixels[(y*img.width+x)*4+3]
      let l=0,r=img.width-1
      while(l<r&&alpha(l)<100)l++
      while(r>l&&alpha(r)<100)r--
      return [l,r+1]
    }
    const a=bounds(30),b=bounds(70)
    c.clearRect(0,0,img.width,img.height)
    for(let y=0;y<img.height;y++){
      const t=(Math.min(75,Math.max(12,y))-30)/40
      const left=a[0]+(b[0]-a[0])*t,right=a[1]+(b[1]-a[1])*t
      const s=img.width/(right-left)
      c.drawImage(img,0,y,img.width,1,-left*s,y,img.width*s,1)
    }
    images[id]=src
  }
  // Locate each key face before scaling. The packed skin has uneven gaps
  // between keys, so resizing the whole strip would offset the outer lanes.
  const keyFaces={}
  function measureKeys(k){
    const img=images['keys'+k],src=document.createElement('canvas')
    src.width=img.width;src.height=img.height
    const c=src.getContext('2d')
    c.drawImage(img,0,0)
    const pixels=c.getImageData(0,0,img.width,img.height).data
    return Array.from({length:img.height},(_,row)=>{
      const y=Math.min(108,Math.max(12,row))
      const opaque=x=>pixels[(y*img.width+x)*4+3]>=128
      return Array.from({length:k},(_,i)=>{
        let l=Math.floor((i+.5)*img.width/k),r=l
        while(l>0&&opaque(l-1))l--
        while(r<img.width&&opaque(r))r++
        return [l,r-l]
      })
    })
  }
  const loaded=Promise.all(frames).then(()=>{
    Object.keys(images).filter(id=>/^[456]notel?\d$/.test(id)).forEach(straighten)
    if(frames.length)for(const k of [4,5,6])keyFaces[k]=measureKeys(k)
    ready=frames.length>0
  })
  const lit={
    4:['1706101153827','1706101153552','1706101153552','1706101153827'],
    5:['rym-k3','rym-k4','rym-k5','rym-k4','rym-k3'],
    6:['rym-k6','rym-k7','rym-k8','rym-k8','rym-k7','rym-k6']
  }
  function geometry(w,h,cols,wave,scale){
    const available=w-(wave?202:w>390?146:82)
    const lane=Math.max(1,Math.floor(Math.min(552,available,h*1.4)/cols))
    const width=lane*cols,l=Math.round((w-width)/2+(wave?20:0)),r=l+width,cx=l+width/2
    const X=i=>l+lane*(i+.5)
    const noteW=lane-2*Math.max(2,Math.round(lane*.03)),noteH=Math.min(29,Math.round(width*.061))
    const rail=Math.min(17,width*.035),waveX=l-rail-51
    const keyH=Math.min(46,Math.max(27,Math.round(width*.085)))
    const keyTop=h-keyH-9,base=keyTop-Math.ceil(noteH/2)-6
    return {w,h,width,cx,l,r,lane,base,wave,waveX,rail,keyTop,keyH,X,noteH,noteW,...timeAxis(base,scale,cursor)}
  }
  function sprite(c,id,x,y,w,h){
    c.drawImage(images[id],x-w/2,y-h/2,w,h)
  }
  // Remove the original artwork's perspective while keeping the track rims.
  const cache={}
  function layer(c,g,name,state,paint){
    const w=c.canvas.width,h=c.canvas.height
    const id=[w,h,g.cx,g.width,g.base,g.keyH,state].join('/')
    if(cache[name]?.id!==id){
      const surface=document.createElement('canvas')
      surface.width=w;surface.height=h
      const ctx=surface.getContext('2d'),dx=w/g.w,dy=h/g.h
      paint(ctx,dx,dy)
      cache[name]={id,surface}
    }
    c.save();c.resetTransform();c.drawImage(cache[name].surface,0,0);c.restore()
  }
  function paintStage(ctx,g,dx,dy){
    const {base,l,r,rail}=g
    const sourceStep=600/base,left=l*dx,right=r*dx
    for(let row=0;row<ctx.canvas.height;row++){
      const y=(row+.5)/dy,sy=870+(y-base)*sourceStep
      const inner=100+.724*sy,outer=110+.81*sy
      const srcY=sy-.5*sourceStep/dy
      const strip=(sx,sw,x,w)=>ctx.drawImage(images.stage,sx,srcY,sw,sourceStep/dy,x,row,w,1)
      strip(1100-inner,2*inner,left-.5,right-left+1)
      strip(1100-outer,outer-inner+1,left-rail*dx,rail*dx+1)
      strip(1100+inner-1,outer-inner+1,right-1,rail*dx+1)
    }
  }
  function paintKeys(ctx,g,dx,dy,k,pressed){
    const {keyTop,keyH,X,noteW}=g
    const keys=images['keys'+k],src=document.createElement('canvas')
    src.width=keys.width;src.height=keys.height
    const tmp=src.getContext('2d')
    tmp.drawImage(keys,0,0)
    for(const i of pressed){
      const id=lit[k][i]
      tmp.save()
      tmp.translate(src.width/2+(i+.5-k/2)*1680/k,src.height/2)
      if(i>=k/2)tmp.scale(-1,1)
      sprite(tmp,id,0,0,images[id].width,src.height)
      tmp.restore()
    }
    const start=Math.round(keyTop*dy),end=Math.round((keyTop+keyH)*dy)
    const step=src.height/(end-start)
    for(let row=start;row<end;row++){
      const srcY=(row-start)*step
      const faces=keyFaces[k][Math.floor(srcY+step/2)]
      for(let i=0;i<k;i++){
        const [left,span]=faces[i]
        ctx.drawImage(src,left,srcY,span,step,(X(i)-noteW/2)*dx,row,noteW*dx,1)
      }
    }
  }
  function stage(c,g,line){
    const {cx,base,h,w,width,l,lane}=g,k=doc.lanes
    c.save()
    // Additive hit sprites need an opaque backing across the rails.
    c.fillStyle='#101119';c.fillRect(0,0,w,h)
    c.fillStyle='#222330'
    for(let i=9;i<w;i+=18)for(let j=9;j<h;j+=18)c.fillRect(i,j,1.5,1.5)
    const glow=c.createRadialGradient(cx,base,0,cx,base,Math.max(width,h))
    glow.addColorStop(0,'#8a573c42');glow.addColorStop(1,'#271e2b00')
    c.fillStyle=glow;c.fillRect(0,0,w,h)
    layer(c,g,'panel','',(ctx,dx,dy)=>paintStage(ctx,g,dx,dy))
    for(let i=0;i<k;i++){
      const x=l+i*lane
      if(i%2){c.fillStyle='#ffffff08';c.fillRect(x,0,lane,base)}
      if(!playing&&hover?.x===i){c.fillStyle='#22dbff19';c.fillRect(x,0,lane,base)}
      if(i)line(x+.5,0,x+.5,base,'#cdb5a056',1)
    }
    c.shadowColor='#e7ac68';c.shadowBlur=7
    line(g.l,base,g.r,base,'#ffdfa1a8',1.5)
    c.restore()
  }
  // Stretch only the connector between the two original sprite caps.
  function bridge(c,id,x,xx,y,size){
    const img=images[id],left=Math.min(x,xx),span=Math.abs(x-xx)
    const cap=Math.min(size,span*.94),edge=left-cap/2,top=y-size/2
    c.drawImage(img,0,0,240,240,edge,top,cap,size)
    c.drawImage(img,240,0,40,240,edge+cap-.4,top,span-cap+.8,size)
    c.drawImage(img,280,0,240,240,edge+span,top,cap,size)
  }
  function ribbon(c,g,lane,top,bottom){
    const {X,width,base}=g
    const y1=Math.max(0,top),y2=Math.min(base,bottom)
    if(y2<=y1)return
    const w=width*.21
    c.drawImage(images.body,X(lane)-w/2,y1,w,y2-y1)
  }
  function note(c,g,n,selected,alpha){
    const {X,Y,width,noteH,noteW,base}=g
    const k=doc.lanes,vs=io.vertices(n),first=vs[0]
    c.save();c.globalAlpha=alpha
    const size=width*.125
    for(let i=0;i<n.s.length;i++){
      const a=vs[i],b=vs[i+1]
      if(n.s[i].h)ribbon(c,g,a.x,Y(b.t),Y(a.t))
    }
    for(let i=0;i<n.s.length;i++){
      const a=vs[i],b=vs[i+1],y=Y(b.t),end=i===n.s.length-1
      if(y< -50||y>base+.5)continue
      if(n.s[i].h){
        if(end)sprite(c,'tail',X(b.x),y,size*520/240,size)
      }else{
        bridge(c,end?(a.x>b.x?'left':'right'):'link',X(a.x),X(b.x),y,size)
      }
    }
    const y=Y(first.t),x=X(first.x)
    if(y>=-noteH/2&&y<=base+.5){
      const id=k+(n.s.length?'notel':'note')+(first.x+1)
      sprite(c,id,x,y,noteW,noteH)
    }
    if(selected&&!playing){
      for(let i=0;i<vs.length;i++){
        const pt=vs[i],y=Y(pt.t),x=X(pt.x)
        if(y< -25||y>base+.5)continue
        if(!i){
          const w=Math.min(g.lane-1,noteW+5),h=noteH+7
          c.shadowColor='#ffe99f';c.shadowBlur=6
          rect(c,x-w/2,y-h/2,w,h,6,null,'#fffce6')
          c.shadowBlur=0
        }else{
          rect(c,x-5,y-5,10,10,5,'#fff','#3a6429')
        }
      }
    }
    c.restore()
  }
  function keyboard(c,g,line,label){
    const {base,width,X,wave,waveX,keyTop,keyH}=g
    const k=doc.lanes,keys={4:'DFJK',5:'DFGJK',6:'SDFJKL'}[k]
    const cy=keyTop+keyH/2
    c.save()
    if(wave)line(waveX-38,base,waveX+38,base,'#ffe5a6',1.5)
    const bursts=[]
    if(playing){
      for(const n of doc.notes){
        if(n.t>cursor||io.end(n)<cursor-240)continue
        const vs=io.vertices(n)
        const v=vs.findLast(a=>a.t<=cursor)
        const held=n.s.length>0&&cursor<io.end(n)
        const dt=held?cursor-v.t:cursor-io.end(n)
        const frame=held?1+Math.floor(dt/18)%18:1+Math.floor(dt/14)
        if(!held&&frame>17)continue
        if(v.x>=0&&v.x<k)bursts.push({x:v.x,id:(held?'hold':'hit')+frame})
      }
    }
    const pressed=new Set(bursts.map(b=>b.x))
    layer(c,g,'keys',k+'-'+[...pressed].join(''),(ctx,dx,dy)=>paintKeys(ctx,g,dx,dy,k,pressed))
    for(let i=0;i<k;i++){
      const x=X(i),down=pressed.has(i)
      label(keys[i],x,cy,down?'#35271c':'#f9e8d6','center','600 14px Segoe UI')
    }
    c.globalCompositeOperation='lighter'
    for(const b of bursts)sprite(c,b.id,X(b.x),base,width*.28,width*.28)
    c.restore()
  }
  return {loaded,get ready(){return ready},geometry,stage,note,keyboard}
})()

