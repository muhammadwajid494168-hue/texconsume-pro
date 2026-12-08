/* TexConsume Pro — Cloud Sync server v2 (Google Apps Script)

   WHAT CHANGED: the old shared SECRET is gone. Nothing secret lives in index.html any more.
   Every device signs in with Google; this script checks Google's token, looks the email up in the
   "users" records of this sheet, and hands back a short-lived signed session. push / pull work only
   with a valid session. A "View Only" user can never write. Only an Admin can change users.

   SET UP (once):
   1. Fill in CLIENT_ID and ADMIN_EMAILS below (same Client ID as GOOGLE_CLIENT_ID in index.html).
   2. Select the function  setup  in the toolbar and press Run. Allow the permissions it asks for.
   3. Deploy > Manage deployments > pencil (Edit) > Version: "New version" > Deploy.
      Keep the same deployment so the Web app URL (CLOUD_URL) does not change.
      Execute as: Me.  Who has access: Anyone.   (Anyone can reach the URL, but nobody gets data without a session.)
   4. Keep this Google Sheet private (do not share it with "anyone with the link").
*/
const CLIENT_ID='PASTE-YOUR-CLIENT-ID.apps.googleusercontent.com';   // from Google Cloud Console > Credentials
const ADMIN_EMAILS=['owner@gmail.com'];                              // always Admin; the only emails that can start an empty system
const SESSION_DAYS=14;                                               // a session renews itself while the person keeps using the app
const SHEET_NAME='data';
const COLLECTIONS=['users','inv'];

function json_(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);}
function doGet(){return json_({ok:true,msg:'TexConsume cloud is running'});}

/* run this once from the editor: creates the sheet + the signing secret and asks for the permissions the script needs */
function setup(){
  secret_();sheet_();
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=setup',{muteHttpExceptions:true});
  Logger.log('Ready. Now deploy a New version.');
}

function doPost(e){
  var out;
  try{
    var b=JSON.parse(e.postData.contents);
    if(b.op==='login')return json_(login_(b));
    var s=readSession_(b.session);
    if(!s)return json_({ok:false,code:'auth',error:'Please sign in with Google again.'});
    var role=roleOf_(s.e);
    if(!role)return json_({ok:false,code:'denied',error:s.e+' no longer has access. Ask your Admin.'});
    var lock=LockService.getScriptLock();lock.waitLock(25000);
    try{
      if(b.op==='push')out=push_(b,s.e,role);
      else if(b.op==='pull')out=pull_(b);
      else out={ok:false,error:'Unknown request'};
    }finally{lock.releaseLock();}
    if(out&&out.ok&&Number(s.x)-Date.now()<SESSION_DAYS*864e5/2){   // sliding session: renew when half of it is used up
      out.exp=Date.now()+SESSION_DAYS*864e5;out.session=mkSession_(s.e,out.exp);
    }
  }catch(err){out={ok:false,error:String(err)};}
  return json_(out);
}

/* ---------- sign-in ---------- */
function login_(b){
  var email;
  try{email=verifyGoogle_(b.idToken);}catch(err){return {ok:false,code:'denied',error:String(err.message||err)};}
  var role=roleOf_(email);
  if(!role)return {ok:false,code:'denied',error:email+' has not been given access. Ask your Admin to add this email in Users & Access.'};
  var exp=Date.now()+SESSION_DAYS*864e5;
  return {ok:true,session:mkSession_(email,exp),exp:exp,email:email,role:role};
}
/* Google checks the token's signature; we check it was issued for THIS app, is not expired and the email is verified */
function verifyGoogle_(idToken){
  if(typeof idToken!=='string'||!idToken||idToken.length>4000)throw new Error('Missing Google sign-in.');
  var r=UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token='+encodeURIComponent(idToken),{muteHttpExceptions:true});
  if(r.getResponseCode()!==200)throw new Error('Google did not accept this sign-in.');
  var p=JSON.parse(r.getContentText());
  if(p.aud!==CLIENT_ID)throw new Error('This sign-in was made for a different app.');
  if(p.iss!=='accounts.google.com'&&p.iss!=='https://accounts.google.com')throw new Error('This sign-in did not come from Google.');
  if(!(Number(p.exp)*1000>Date.now()))throw new Error('This Google sign-in has expired. Please try again.');
  if(!p.email||!(p.email_verified===true||p.email_verified==='true'))throw new Error('Google has not verified this email address.');
  return String(p.email).toLowerCase();
}

/* ---------- signed sessions (HMAC, secret stays inside this script) ---------- */
function secret_(){
  var p=PropertiesService.getScriptProperties(),s=p.getProperty('SESSION_SECRET');
  if(!s){s=Utilities.getUuid()+Utilities.getUuid()+Utilities.getUuid();p.setProperty('SESSION_SECRET',s);}
  return s;
}
function sig_(body){return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body,secret_()));}
function same_(a,b){if(a.length!==b.length)return false;var d=0;for(var i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function mkSession_(email,exp){var body=Utilities.base64EncodeWebSafe(JSON.stringify({e:email,x:exp}));return body+'.'+sig_(body);}
function readSession_(tok){
  if(typeof tok!=='string')return null;
  var p=tok.split('.');if(p.length!==2||!same_(sig_(p[0]),p[1]))return null;
  var o;try{o=JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0])).getDataAsString());}catch(e){return null;}
  return (o&&o.e&&Number(o.x)>Date.now())?o:null;
}
/* To sign everybody out at once: Project Settings > Script properties > delete SESSION_SECRET. */

/* ---------- who may do what ---------- */
function roles_(){
  var c=CacheService.getScriptCache(),hit=c.get('roles');
  if(hit){try{return JSON.parse(hit);}catch(e){}}
  var s=sheet_(),n=s.getLastRow()-1,m={};
  if(n>0){
    var v=s.getRange(2,1,n,5).getValues();
    for(var i=0;i<v.length;i++){
      var r=v[i];if(String(r[0])!=='users'||Number(r[3]))continue;
      var o;try{o=JSON.parse(String(r[4]||''));}catch(e){continue;}
      if(!o)continue;
      var role=o.role==='admin'?'admin':(o.role==='viewer'?'viewer':'main');
      [o.email,o.username].forEach(function(x){if(x&&String(x).indexOf('@')>0)m[String(x).toLowerCase()]=role;});
    }
  }
  try{c.put('roles',JSON.stringify(m),60);}catch(e){}
  return m;
}
function roleOf_(email){
  email=String(email||'').toLowerCase();
  if(ADMIN_EMAILS.some(function(a){return String(a).toLowerCase()===email;}))return 'admin';
  return roles_()[email]||null;
}

/* ---------- data ---------- */
function sheet_(){
  var ss=SpreadsheetApp.getActiveSpreadsheet(),s=ss.getSheetByName(SHEET_NAME);
  if(!s){
    s=ss.insertSheet(SHEET_NAME);
    s.getRange('A:B').setNumberFormat('@');s.getRange('E:E').setNumberFormat('@');
    s.appendRow(['c','id','u','d','j']);s.setFrozenRows(1);
  }
  return s;
}
/* records changed after the cursor of each collection, oldest first */
function pull_(b){
  var s=sheet_(),n=s.getLastRow()-1;
  if(n<1)return {ok:true,recs:[],more:false};
  var v=s.getRange(2,1,n,5).getValues(),since=b.since||{},cols=b.cols||null,lim=Math.min(Number(b.limit)||2000,2000),m=[];
  for(var i=0;i<v.length;i++){
    var r=v[i],c=String(r[0]);
    if(cols&&cols.indexOf(c)<0)continue;
    var u=Number(r[2]);
    if(u>(Number(since[c])||0))m.push({c:c,id:String(r[1]),u:u,d:Number(r[3])?1:0,j:String(r[4]||'')});
  }
  m.sort(function(a,b){return a.u-b.u;});
  var more=m.length>lim;
  return {ok:true,recs:more?m.slice(0,lim):m,more:more};
}
/* A non-admin may only touch his OWN user record, and only harmless fields (never role / permissions / id). */
function selfUser_(r,row,email){
  if(r.d||!row||Number(row[3]))return null;
  var old,nw;
  try{old=JSON.parse(String(row[4]||''));nw=JSON.parse(String(r.j||''));}catch(e){return null;}
  if(!old||!nw)return null;
  var mine=[old.email,old.username].some(function(x){return x&&String(x).toLowerCase()===email;});
  if(!mine)return null;
  ['verified','gsub','verifiedAt','name','pass'].forEach(function(f){if(f in nw)old[f]=nw[f];});
  ['email','username'].forEach(function(f){if(String(nw[f]||'').toLowerCase()===email)old[f]=nw[f];});
  return {c:r.c,id:r.id,d:0,j:JSON.stringify(old)};
}
/* insert / update / delete(tombstone) records; every write gets a new, always-increasing stamp u */
function push_(b,email,role){
  var recs=(b.recs||[]).filter(function(r){return r&&COLLECTIONS.indexOf(r.c)>=0&&r.id!=null;});
  if(role==='viewer')return {ok:true,n:0,skipped:recs.length};   // View Only can never write
  var s=sheet_(),n=s.getLastRow()-1;
  var v=n>0?s.getRange(2,1,n,5).getValues():[],idx={},maxU=0,usersTouched=false;
  for(var i=0;i<v.length;i++){idx[String(v[i][0])+'|'+String(v[i][1])]=i;var x=Number(v[i][2]);if(x>maxU)maxU=x;}
  var u=Math.max(new Date().getTime(),maxU+1),upd=[],add=[],skipped=0;
  recs.forEach(function(r){
    var k=r.c+'|'+r.id,pos=(k in idx)?idx[k]:-1;
    if(r.c==='users'&&role!=='admin'){
      r=selfUser_(r,pos>=0?v[pos]:null,email);
      if(!r){skipped++;return;}
    }
    if(r.c==='users')usersTouched=true;
    var row=[r.c,String(r.id),u++,r.d?1:0,r.d?'':String(r.j||'')];
    if(pos>=0){v[pos]=row;upd.push(pos);}else{add.push(row);}
  });
  if(upd.length){
    if(upd.length<=40)upd.forEach(function(i){s.getRange(i+2,1,1,5).setValues([v[i]]);});
    else s.getRange(2,1,v.length,5).setValues(v);
  }
  if(add.length)s.getRange(s.getLastRow()+1,1,add.length,5).setValues(add);
  if(usersTouched){try{CacheService.getScriptCache().remove('roles');}catch(e){}}
  return {ok:true,n:recs.length-skipped,skipped:skipped};
}
