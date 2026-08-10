
const fs=require('fs'),crypto=require('crypto'),https=require('https');
const sa=JSON.parse(fs.readFileSync('./.secrets/play-service-account.json','utf8'));
const PKG='com.onyxmoon.marblesgenerations';
function b64(o){return Buffer.from(typeof o==='string'?o:JSON.stringify(o)).toString('base64url');}
async function token(){
 const now=Math.floor(Date.now()/1000);
 const h=b64({alg:'RS256',typ:'JWT'});
 const c=b64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/androidpublisher',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const s=crypto.createSign('RSA-SHA256');s.update(h+'.'+c);
 const jwt=h+'.'+c+'.'+s.sign(sa.private_key,'base64url');
 const body='grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion='+encodeURIComponent(jwt);
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body});
 return (await r.json()).access_token;
}
(async()=>{
 const t=await token();
 const H={authorization:'Bearer '+t};
 const base=`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;
 const ed=await (await fetch(base+'/edits',{method:'POST',headers:H})).json();
 const id=ed.id;
 for(const sub of ['tracks','bundles','apks','listings','listings/en-US']){
   const r=await fetch(`${base}/edits/${id}/${sub}`,{headers:H});
   const j=await r.json().catch(()=>({}));
   if(sub==='listings/en-US'&&j.title!==undefined){
     console.log('=== listings/en-US lengths ===');
     console.log('title:',JSON.stringify(j.title),'len',(j.title||'').length);
     console.log('shortDescription len',(j.shortDescription||'').length);
     console.log('fullDescription len',(j.fullDescription||'').length);
     console.log('video:',j.video||'(none)');
   } else {
     console.log('=== '+sub+' ('+r.status+') ===');
     console.log(JSON.stringify(j,null,1).slice(0,2500));
   }
 }
 await fetch(`${base}/edits/${id}`,{method:'DELETE',headers:H});
 console.log('edit deleted');
})();
