const fs=require('node:fs'),assert=require('node:assert/strict'),io=require('./chart.js')
process.chdir(process.argv.includes('--library')?__dirname+'/..':__dirname)
let total=0,failed=0
function checkFile(bytes,name){
  const lanes=Number(name.match(/_([456])k/i)?.[1]||6)
  let d=io.readIMD(bytes,lanes)
  d.lanes=lanes
  const packed=io.writeIMD(d,d)
  assert.equal(Buffer.compare(bytes,packed),0,name)
  return d
}
async function test(){
  const packages=fs.readdirSync('.').filter(n=>n.endsWith('.mcz'))
  assert.ok(packages.length>0)
  let count=0
  for(const name of packages){
    const files=await io.unzip(fs.readFileSync(name)),find=re=>files.find(f=>re.test(f.name))
    const imd=find(/\.imd$/),mc=JSON.parse(io.decode(find(/\.mc$/).bytes))
    const d=checkFile(imd.bytes,imd.name)
    count+=d.notes.length
    const [,,diff,level]=mc.meta.version.match(/^(\w+)_\dk_(\w+)(?: Lv\.(.+))?$/)
    mc.meta.version=mc.meta.version.replace(/^[^_]+_/, "RM_")
    Object.assign(d,{diff,level,creator:mc.meta.creator,...mc.meta.song})
    const {blob}=io.pack(d,d,mc,find(/\.mp3$/),find(/\.(png|jpg)$/))
    const back=await io.unzip(new Uint8Array(await blob.arrayBuffer()))
    for(const f of files){
      let out=back.find(g=>f.name===g.name)
      assert.ok(out,'Missing '+f.name)
      if(f.name.endsWith('.mc'))assert.deepEqual(JSON.parse(io.decode(out.bytes)),mc)
      else assert.equal(Buffer.compare(out.bytes,f.bytes),0,f.name)
    }
  }
  console.log(packages.length,'packages verified,',count,'notes')
  if(!process.argv.includes('--library'))return
  const root=fs.readdirSync('.').find(n=>n.startsWith('节奏大师全曲imd'))
  for(const folder of ['songs',root]){
    for(const d of fs.readdirSync(folder,{withFileTypes:true})){
      if(!d.isDirectory())continue
      const dir=folder+'/'+d.name+'/'
      for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.imd'))){
        if(!process.argv.includes('--all')&&total>=125)break
        total++
        try{checkFile(fs.readFileSync(dir+f),f)}
        catch(e){if(++failed<=10)console.log(f,e.message)}
      }
    }
  }
  console.log(total,'IMDs tested,',failed,'failed')
  if(failed)process.exitCode=1
}
test().catch(e=>{console.error(e);process.exitCode=1})
