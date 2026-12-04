import {
	allowedPortalKey,
	validPortalValue,
	validPortalEntries,
	PORTAL_THEME_KEY,
	PORTAL_STORAGE_VERSION,
	PORTAL_STORAGE_MAX,
	PORTAL_VALUE_MAX,
	PORTAL_ENTRY_MAX,
} from "../../shared/portal-storage.js";

/** Wrapper-side storage is scoped by the authenticated account/device hash. */
export function portalStorageScript(themeKey: string | null): string {
	return `(()=>{
const PORTAL_THEME_KEY=${JSON.stringify(PORTAL_THEME_KEY)},PORTAL_STORAGE_VERSION=${PORTAL_STORAGE_VERSION},
PORTAL_STORAGE_MAX=${PORTAL_STORAGE_MAX},PORTAL_VALUE_MAX=${PORTAL_VALUE_MAX},PORTAL_ENTRY_MAX=${PORTAL_ENTRY_MAX};
const allowedPortalKey=${allowedPortalKey.toString()},validPortalValue=${validPortalValue.toString()},validPortalEntries=${validPortalEntries.toString()};
const legacyKey=${JSON.stringify(themeKey)},key=legacyKey&&legacyKey.replace(':device-theme:',':device-storage:v1:');
let handshake=null;
function read(){
 if(!key)throw Error('No stable scope');
 const raw=localStorage.getItem(key);
 if(raw===null){
  const entries={};const old=localStorage.getItem(legacyKey);
  if(typeof old==='string'&&validPortalValue(PORTAL_THEME_KEY,old))entries[PORTAL_THEME_KEY]=old;
  return entries;
 }
 if(raw.length>PORTAL_STORAGE_MAX+128)throw Error('Oversized record');
 const record=JSON.parse(raw);
 if(record?.version!==PORTAL_STORAGE_VERSION||!validPortalEntries(record.entries))throw Error('Invalid record');
 return record.entries;
}
addEventListener('message',event=>{
 if(event.source!==frame.contentWindow||event.origin!=='null')return;
 const data=event.data;
 if(!data||typeof data.id!=='string'||!/^[-a-zA-Z0-9]{1,80}$/.test(data.id))return;
 if(data.type==='device-portal-storage-read'){
  handshake=null;
  try{const entries=read();handshake=data.id;frame.contentWindow.postMessage({type:'device-portal-storage',id:data.id,version:PORTAL_STORAGE_VERSION,entries},'*')}
  catch{frame.contentWindow.postMessage({type:'device-portal-storage',id:data.id,version:PORTAL_STORAGE_VERSION,entries:null},'*')}
 }else if(data.type==='device-portal-storage-write'&&data.id===handshake&&validPortalValue(data.key,data.value)){
  try{
   const entries=read();
   if(data.value===null)delete entries[data.key];else entries[data.key]=data.value;
   if(!validPortalEntries(entries))return;
   localStorage.setItem(key,JSON.stringify({version:PORTAL_STORAGE_VERSION,entries}));
  }catch{/* Keep the last durable record intact on quota or storage failures. */}
 }
});
})();`;
}
