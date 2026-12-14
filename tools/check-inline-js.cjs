const fs=require('fs');
const vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'..','index.html'),'utf8');
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(x=>x[1]).filter(x=>x.trim());
let failed=0;for(let i=0;i<scripts.length;i++){try{new vm.Script(scripts[i],{filename:`inline-script-${i+1}.js`});console.log(`PASS inline script ${i+1}`)}catch(e){failed++;console.error(`FAIL inline script ${i+1}: ${e.message}`)}}
if(failed)process.exit(1);console.log(`Checked ${scripts.length} inline script(s).`);
