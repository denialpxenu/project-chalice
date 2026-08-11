
const fs=require('fs'),crypto=require('crypto');
const SA=JSON.parse(fs.readFileSync('./.secrets/play-service-account.json','utf8'));
const PKG='com.onyxmoon.marblesgenerations';
function b64u(b){return Buffer.from(b).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
async function token(){
  const now=Math.floor(Date.now()/1000);
  const h=b64u(JSON.stringify({alg:'RS256',typ:'JWT'}));
  const c=b64u(JSON.stringify({iss:SA.client_email,scope:'https://www.googleapis.com/auth/androidpublisher',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600}));
  const sig=b64u(crypto.createSign('RSA-SHA256').update(h+'.'+c).sign(SA.private_key));
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:h+'.'+c+'.'+sig})});
  return (await r.json()).access_token;
}
(async()=>{
  const t=await token();
  const H={Authorization:'Bearer '+t};
  const e=await (await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}/edits`,{method:'POST',headers:H})).json();
  const l=await (await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}/edits/${e.id}/listings`,{headers:H})).json();
  const rows=(l.listings||[]).map(x=>({lang:x.language,title:x.title,short:(x.shortDescription||'').length,full:(x.fullDescription||'').length}));
  console.log('LIVE LOCALES:',rows.length);
  for(const r of rows) console.log(` ${r.lang.padEnd(8)} "${r.title}" short=${r.short} full=${r.full}`);
  await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}/edits/${e.id}`,{method:'DELETE',headers:H});
  console.log('(read-only edit discarded)');
})();
