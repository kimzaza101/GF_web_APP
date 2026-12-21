import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {openLocalSqliteDatabase} from '../../apps/api/dist/local-data/database-key.js';
const root=process.cwd();
process.loadEnvFile(path.join(root,'apps/api/.env'));
const db=openLocalSqliteDatabase(path.resolve(root,process.env.LOCAL_DB_PATH),root,process.env,{readonly:true});
db.pragma('query_only = ON');
const reminders=db.prepare("SELECT id,title,remind_at,status FROM reminders WHERE title LIKE 'E158 %'").all();
db.close();
const adb=(...args)=>execFileSync('E:/AndroidSDK/platform-tools/adb.exe',['-s','emulator-5554',...args],{encoding:'utf8',windowsHide:true,timeout:12000,maxBuffer:16*1024*1024});
function notificationId(id){let value=0x811c9dc5;for(const ch of id){value^=ch.charCodeAt(0);value=Math.imul(value,0x01000193);}return ((value>>>0)&0x7fffffff)||1;}
const alarms=adb('shell','dumpsys','alarm');
const notifications=adb('shell','dumpsys','notification');
const packageMetadata=adb('shell','dumpsys','package','app.gfweb.secretary');
const activity=adb('shell','dumpsys','activity','activities');
const controlled=reminders.map(r=>{
 const id=notificationId(r.id);
 const published=notifications.split(/\r?\n/).filter(line=>line.includes('NotificationRecord(')&&line.includes('pkg=app.gfweb.secretary')&&new RegExp(`\\bid=${id}\\b`).test(line));
 return {title:r.title,dueAt:r.remind_at,status:r.status,notificationId:id,publishedNotificationCount:published.length};
});
const result={recordedAt:new Date().toISOString(),target:'GF_Release_QA / emulator-5554; isolated D: AVD copied from existing API35 AVD',androidRelease:adb('shell','getprop','ro.build.version.release').trim(),apiLevel:Number(adb('shell','getprop','ro.build.version.sdk').trim()),bootCompleted:adb('shell','getprop','sys.boot_completed').trim()==='1',appForeground:/topResumedActivity=.*app\.gfweb\.secretary/.test(activity),launcherForeground:/topResumedActivity=.*nexuslauncher/.test(activity),notificationsGranted:packageMetadata.includes('android.permission.POST_NOTIFICATIONS: granted=true'),exactAlarmPermissionPresent:packageMetadata.includes('android.permission.SCHEDULE_EXACT_ALARM'),activeSecretaryAlarmCount:(alarms.match(/^\s+RTC_WAKEUP #\d+: Alarm\{[^\n]*app\.gfweb\.secretary\}/gm)||[]).length,controlled};
fs.writeFileSync(path.join(root,'.cache/completion-20261018/emulator-current.json'),JSON.stringify(result,null,2)+'\n');
fs.appendFileSync(path.join(root,'.cache/completion-20261018/emulator-observations.jsonl'),JSON.stringify(result)+'\n');
console.log(JSON.stringify(result,null,2));
