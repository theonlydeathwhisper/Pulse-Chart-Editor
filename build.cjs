const fs=require('node:fs'),path=require('node:path')
process.chdir(__dirname)
const read=f=>fs.readFileSync(f,'utf8')
const songs=JSON.parse(read('songs.json'))
const sample='window.SONGS='+JSON.stringify(songs).replaceAll('<','\\u003c')+';window.DEMO="'+fs.readFileSync('Sthenno.mcz').toString('base64')+'";'
let html=read('index.html').replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+read('style.css')+'</style>')
for(const name of ['chart','skin-data','skin','sample','app']){
  const target=name==='sample'?'<!-- embedded sample -->':'<script src="'+name+'.js"></script>'
  html=html.replace(target,()=>'<script>\n'+(name==='sample'?sample:read(name+'.js'))+'\n</script>')
}
fs.mkdirSync('dist',{recursive:true})
fs.writeFileSync(path.resolve('dist/Pulse 谱面工坊.html'),html)
console.log('Built',Object.keys(songs).length,'song entries')
