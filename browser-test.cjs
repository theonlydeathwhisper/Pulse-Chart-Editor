const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),io=require('./chart.js'),assert=require('node:assert/strict')
process.chdir(__dirname)
;(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
const p=await browser.newPage({viewport:{width:1380,height:858}})
const errors=[]
p.on('pageerror',e=>errors.push(e))
p.on('dialog',d=>d.accept())
const url=require('url').pathToFileURL(path.resolve('dist/Pulse 谱面工坊.html')).href
await p.goto(url)
await p.waitForFunction(()=>document.getElementById('title').textContent==='Sthenno')
{
p.setDefaultTimeout(4500)
await p.waitForFunction(()=>!!buffer&&TrackSkin.ready)
assert.equal(await p.locator('#skin').count(),0)
assert.deepEqual(await p.evaluate(()=>[doc.notes.length,doc.bpm]),[1769,185])
await p.evaluate(()=>{
  const saved=doc.lanes
  try{
    for(const k of [4,5,6]){
      doc.lanes=k
      for(const [w,h] of [[860,630],[560,710],[1230,510]]){
        const g=TrackSkin.geometry(w,h,k,true,.48)
        for(const y of [0,g.base*.5,g.base,h]){
          for(let i=0;i<=k;i++){
            if(g.X(i-.5,y)!==g.l+i*g.lane)throw Error('Lane boundary moved at '+[i,y])
          }
        }
        const surface=document.createElement('canvas')
        surface.width=w;surface.height=h
        const ctx=surface.getContext('2d',{willReadFrequently:true})
        TrackSkin.keyboard(ctx,g,()=>{},()=>{})
        const edge=y=>{
          const pixels=ctx.getImageData(0,y,w,1).data
          let left=0,right=w-1
          while(left<w&&pixels[left*4+3]<128)left++
          while(right>=0&&pixels[right*4+3]<128)right--
          return [left,right+1]
        }
        // The anti-aliased bevel adds a small inset. Parallel edges keep it
        // constant from the top of the key face to the bottom.
        const insets=[[],[]]
        for(const f of [.16,.46,.75]){
          const y=Math.round(g.keyTop+g.keyH*f)
          const [left,right]=edge(y)
          insets[0].push(left-g.X(-.5,y+.5))
          insets[1].push(g.X(k-.5,y+.5)-right)
        }
        for(const side of insets)if(Math.min(...side)<2||Math.max(...side)>8||Math.max(...side)-Math.min(...side)>1.5)
          throw Error('Key edges diverge at '+[w,h,k,side])
        const checkWidths=y=>{
          const pixels=ctx.getImageData(0,Math.floor(y),w,1).data
          for(let i=0;i<k;i++){
            let l=Math.floor(g.X(i)),r=l
            while(l>0&&pixels[(l-1)*4+3]>=128)l--
            while(r<w&&pixels[r*4+3]>=128)r++
            if(Math.abs(l-g.X(i)+g.noteW/2)>1||Math.abs(r-g.X(i)-g.noteW/2)>1)
              throw Error('Face edges off center at '+[k,i,w,y,l,r])
          }
        }
        checkWidths(g.keyTop+g.keyH/2)
        for(const s of [[],[{h:125}]]){
          ctx.clearRect(0,0,w,h)
          for(let x=0;x<k;x++)TrackSkin.note(ctx,g,{x,t:cursor+500,s},false,1)
          checkWidths(g.Y(cursor+500))
        }
        const drawImage=ctx.drawImage.bind(ctx)
        let head
        ctx.drawImage=(img,left,top,width,height)=>{
          drawImage(img,left,top,width,height)
          if(img.height===102)head={img,left,top,width,height}
        }
        for(const z of [.3,1,4])for(const x of [0,1,k-1]){
          const view=TrackSkin.geometry(w,h,k,true,z*.48)
          for(const y of [view.base*.4,view.base*.85,view.base-1,view.base]){
            const t=cursor+(view.base-y)/view.scale
            for(const s of [[],[{h:350}]]){
              head=null
              TrackSkin.note(ctx,view,{x,t,s},false,1)
              if(!head||head.width!==g.noteW||head.height!==g.noteH||
                 head.left+head.width/2!==g.X(x)||head.top+head.height>view.keyTop)
                throw Error('Note resized, shifted or clipped at '+[k,x,z,y])
            }
          }
        }
      }
    }
  }finally{doc.lanes=saved}
})
// Measure actual rendered bounds over time, including the final frame.
const samples=await p.evaluate(()=>{
  const old=[doc.lanes,doc.bpm,cursor,zoom]
  const close=(a,b)=>{if(Math.abs(a-b)>1e-6)throw Error('Expected '+b+' but got '+a)}
  const samples=[]
  try{
    for(const k of [4,5,6])for(const bpm of [90,120,185])for(const speed of [.5,1,1.5]){
      doc.lanes=k;doc.bpm=bpm;zoom=speed
      let last
      for(const now of [9700,9800,9900,10000]){
        cursor=now
        const g=geometry(),heads=[]
        const ctx={save(){},restore(){},translate(){},transform(){},drawImage(img,x,y,w,h){
          if(img.height===102)heads.push({y:y+h/2,w,h})
        }}
        for(const [i,s] of [[],[{h:125}],[{d:-1}],[{h:125},{d:-1}]].entries()){
          const n={x:i,t:10000+125*i,s}
          TrackSkin.note(ctx,g,n,false,1)
          close(g.timeAt(heads[i].y),n.t)
          if(i){
            close(heads[i-1].y-heads[i].y,60*speed)
            if(heads[i].y+heads[i].h/2>=heads[i-1].y-heads[i-1].h/2)throw Error('Overlapping heads')
          }
          if(last){
            close(heads[i].y-last[i].y,48*speed)
            close(heads[i].w,last[i].w)
            close(heads[i].h,last[i].h)
          }
        }
        if(k===4&&bpm===120&&speed===1)samples.push([now,heads[0].y.toFixed(1),heads[0].h.toFixed(1),(heads[0].y-heads[1].y).toFixed(1)])
        last=heads
      }
    }
    return samples
  }finally{[doc.lanes,doc.bpm,cursor,zoom]=old}
})
console.log('time / center Y / height / spacing',samples)
// Check the visible cyan pixels in the real editor, including any clipping
// or occlusion from the judgement line and the keyboard.
const painted=await p.evaluate(()=>{
  const saved={doc,sel,cursor},result=[]
  try{
    sel=null
    for(const lanes of [4,5,6]){
      doc={...saved.doc,lanes,notes:[{x:1,t:2000,s:[]}]}
      const bounds=[]
      for(const ms of [1000,750,500,250,100,0]){
        cursor=2000-ms;draw()
        const w=canvas.width,h=Math.floor(geometry().keyTop-1)
        const a=canvas.getContext('2d').getImageData(0,0,w,h).data
        let left=w,right=0,top=h,bottom=0
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const i=(y*w+x)*4
          if(a[i]<117&&a[i+1]>160&&a[i+2]>175){
            left=Math.min(left,x);right=Math.max(right,x)
            top=Math.min(top,y);bottom=Math.max(bottom,y)
          }
        }
        bounds.push([right-left+1,bottom-top+1])
      }
      for(const axis of [0,1]){
        const sizes=bounds.map(b=>b[axis])
        if(sizes[0]<=0||Math.max(...sizes)-Math.min(...sizes)>1)
          throw Error('On-screen note changed size: '+lanes+'K '+sizes)
      }
      result.push(bounds)
    }
  }finally{doc=saved.doc;sel=saved.sel;cursor=saved.cursor;draw()}
  return result
})
console.log('Measured visible key sizes in 4K, 5K, 6K:',painted)
assert.ok(await p.evaluate(()=>{
  const old=doc.lanes
  try{
    for(let k of [4,5,6]){
      doc.lanes=k
      const g=geometry(),box=canvas.getBoundingClientRect()
      for(let i=0;i<k;i++)for(let y of [5,g.base*.37,g.base*.76,g.base]){
        const pt=point({clientX:g.X(i,y)+box.x,clientY:y+box.y})
        if(!pt.inside||pt.x!==i)return false
      }
    }
    return true
  }finally{doc.lanes=old}
}))
await p.click('#play');await p.waitForFunction(()=>cursor>34400);await p.keyboard.press('Space')
assert.ok(await p.evaluate(()=>cursor>34400&&!playing))
await p.click('#meta')
assert.equal(await p.locator('#settings input[readonly]').inputValue(),'RM')
await p.fill('[name=title]','回读测试')
await p.fill('[name=bpm]','120')
await p.click('#settings button')
await p.evaluate(()=>{doc.notes=[];sel=null;refresh()})
await p.click('#home')
let pos=async(x,t)=>await p.evaluate(([x,t])=>{let g=geometry(),c=canvas.getBoundingClientRect();return [g.X(x,g.Y(t))+c.x,g.Y(t)+c.y]},[x,t])
async function click(x,t){await p.mouse.click(...await pos(x,t))}
async function drag(x,t,xx,tt){await p.mouse.move(...await pos(x,t));await p.mouse.down();await p.mouse.move(...await pos(xx,tt),{steps:8});await p.mouse.up()}
await p.click('[data-k=tap]');await click(0,250)
await p.click('[data-k=hold]');await drag(1,500,1,1000)
await p.evaluate(()=>seek(1500))
await p.click('[data-k=slide]');await drag(3,2000,1,2000)
await p.click('#home')
await p.click('[data-k=chain]');await click(2,250);await click(2,500);await click(3,500);await click(3,750);await p.keyboard.press('Enter')
let added=await p.evaluate(()=>doc.notes.slice(0))
console.log('added',JSON.stringify(added))
assert.deepEqual(added,[{t:250,x:0,s:[]},{t:500,x:1,s:[{h:500}]},{t:2000,x:3,s:[{d:-2}]},{t:250,x:2,s:[{h:250},{d:1},{h:250}]}])
await p.click('#undo');assert.equal(await p.evaluate(()=>doc.notes.length),3)
await p.click('#redo');assert.equal(await p.evaluate(()=>doc.notes.length),4)
await p.click('[data-k=select]');await drag(0,250,0,500)
assert.equal(await p.evaluate(()=>doc.notes[0].t),500)
await p.fill('#nt','401');await p.keyboard.press('Enter')
assert.equal(await p.evaluate(()=>doc.notes[0].t),401)
const download=p.waitForEvent('download');await p.click('#export')
const file=await download,content=fs.readFileSync(await file.path())
const files=await io.unzip(content)
console.log('exported',file.suggestedFilename(),files.map(f=>f.name))
assert.match(JSON.parse(io.decode(files.find(f=>f.name.endsWith(".mc")).bytes)).meta.version,/^RM_4k_hd/)
const notes=io.readIMD(files.find(f=>f.name.endsWith('.imd')).bytes).notes
assert.deepEqual(notes,await p.evaluate(()=>doc.notes.slice().sort((a,b)=>a.t-b.t)))
await p.setInputFiles('#files',{name:file.suggestedFilename(),buffer:content,mimeType:'application/zip'})
await p.waitForFunction(()=>!sel&&doc.notes.length===4&&doc.title==='回读测试')
await p.click('#new');await p.selectOption('[name=lanes]','6');await p.fill('[name=bpm]','170');await p.click('#settings button')
await p.keyboard.press('s');await p.keyboard.press('l')
assert.deepEqual(await p.evaluate(()=>doc.notes.map(n=>n.x)),[0,5])
await p.setInputFiles('#files','Sthenno.mcz')
await p.waitForFunction(()=>doc.title==='Sthenno'&&doc.notes.length===1769)
console.log('success')
}
await p.goto('about:blank')
await p.goto(url)
{
p.setDefaultTimeout(5000)
await p.waitForFunction(()=>!!buffer)
await p.setViewportSize({width:1280,height:720})
console.log('left',await p.evaluate(()=>[document.querySelector('aside').scrollHeight,document.querySelector('aside').clientHeight]))
await p.click('#loop');await p.keyboard.press('ArrowUp');await p.keyboard.press('ArrowUp');await p.click('#loop');await p.click('#hits')
await p.click('#play');await p.waitForTimeout(850);await p.click('#play')
assert.ok(await p.evaluate(()=>hits&&Math.abs(loopB-loopA-60000/185/2)<2&&cursor>=loopA&&cursor<=loopB))
await p.click('#loop');await p.click('#hits')
await p.click('#new');await p.fill('[name=title]','节奏 测试');await p.fill('[name=creator]','Test');await p.fill('[name=bpm]','128.5')
await p.selectOption('[name=lanes]','5');
const demo=await io.unzip(fs.readFileSync('Sthenno.mcz'))
for(const [field,ext,mimeType] of [['#newAudio','.mp3','audio/mpeg'],['#newCover','.jpg','image/jpeg']]){
  const asset=demo.find(f=>f.name.endsWith(ext))
  await p.setInputFiles(field,{name:asset.name,mimeType,buffer:Buffer.from(asset.bytes)})
}
await p.click('#settings button');await p.waitForFunction(()=>doc.lanes===5&&!!buffer&&music&&cover)
await p.keyboard.press('g');await p.click('#addH');await p.click('#addD');await p.click('#addH')
assert.equal(await p.evaluate(()=>doc.notes.length),1)
const fileP=p.waitForEvent('download');await p.keyboard.press('Control+s')
const f=await fileP,contents=fs.readFileSync(await f.path())
const files=await io.unzip(contents),d=io.readIMD(files.find(f=>f.name.endsWith('.imd')).bytes,5)
console.log('new',f.suggestedFilename(),d.duration,d.bpm,JSON.stringify(d.notes))
assert.equal(d.bpm,128.5);assert.equal(d.notes[0].s.length,3)
await p.setInputFiles('#files',{name:f.suggestedFilename(),mimeType:'application/zip',buffer:contents})
await p.waitForFunction(()=>!sel&&doc.title==='节奏 测试'&&buffer&&doc.lanes===5)
console.log('reloaded',await p.evaluate(()=>[doc.notes.length,doc.lanes,doc.bpm,music.name,cover.name]))

}
assert.deepEqual(errors,[])
console.log('All browser checks passed.')
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
