
// Pushes docs/STORE_LISTING.md fenced blocks (title, short, full) to Play en-US.
// Usage: node scripts/push_play_listing.js [--commit]
const fs=require('fs'),crypto=require('crypto');
const COMMIT=process.argv.includes('--commit');
const sa=JSON.parse(fs.readFileSync('./.secrets/play-service-account.json','utf8'));
const PKG='com.onyxmoon.marblesgenerations';
const md=fs.readFileSync('./docs/STORE_LISTING.md','utf8');
const blocks=[...md.matchAll(/```\n([\s\S]*?)```/g)].map(m=>m[1].replace(/\n+$/,''));
if(blocks.length<3) throw new Error('expected 3 fenced blocks, got '+blocks.length);
const [title,shortDescription,fullDescription]=blocks;
const lim={title:30,shortDescription:80,fullDescription:4000};
for(const [k,v] of Object.entries({title,shortDescription,fullDescription})){
  if(v.length>lim[k]) throw new Error(`${k} is ${v.length} chars, limit ${lim[k]}`);
  console.log(`${k}: ${v.length}/${lim[k]} ok`);
}
function b64(o){return Buffer.from(typeof o==='string'?o:JSON.stringify(o)).toString('base64url');}
async function token(){
 const now=Math.floor(Date.now()/1000);
 const h=b64({alg:'RS256',typ:'JWT'});
 const c=b64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/androidpublisher',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const s=crypto.createSign('RSA-SHA256');s.update(h+'.'+c);
 const jwt=h+'.'+c+'.'+s.sign(sa.private_key,'base64url');
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion='+encodeURIComponent(jwt)});
 const j=await r.json(); if(!j.access_token) throw new Error(JSON.stringify(j)); return j.access_token;
}
(async()=>{
 const t=await token(); const H={authorization:'Bearer '+t,'content-type':'application/json'};
 const base=`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;
 const ed=await (await fetch(base+'/edits',{method:'POST',headers:H})).json();
 if(!ed.id) throw new Error('could not open edit: '+JSON.stringify(ed));
 console.log('edit',ed.id);
 const r=await fetch(`${base}/edits/${ed.id}/listings/en-US`,{method:'PUT',headers:H,
   body:JSON.stringify({language:'en-US',title,shortDescription,fullDescription})});
 const j=await r.json();
 if(!r.ok) { await fetch(`${base}/edits/${ed.id}`,{method:'DELETE',headers:H}); throw new Error('PUT failed '+r.status+' '+JSON.stringify(j)); }
 console.log('staged: short',j.shortDescription.length,'full',j.fullDescription.length);
 if(!COMMIT){ await fetch(`${base}/edits/${ed.id}`,{method:'DELETE',headers:H}); console.log('DRY RUN — edit deleted, Play unchanged. Re-run with --commit'); return; }
 const c=await fetch(`${base}/edits/${ed.id}:commit`,{method:'POST',headers:H});
 const cj=await c.json();
 if(!c.ok) throw new Error('commit failed '+c.status+' '+JSON.stringify(cj));
 console.log('COMMITTED edit',cj.id);
})();
