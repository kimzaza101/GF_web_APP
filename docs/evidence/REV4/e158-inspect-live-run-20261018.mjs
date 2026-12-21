import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { openLocalSqliteDatabase } from '../../apps/api/dist/local-data/database-key.js';

const root = process.cwd();
process.loadEnvFile(path.join(root,'apps/api/.env'));
const db = openLocalSqliteDatabase(path.resolve(root,process.env.LOCAL_DB_PATH ?? '.local-data/local_secretary.db'), root, process.env, {readonly:true});
db.pragma('query_only = ON');
const runs = db.prepare(`SELECT r.id, r.state, r.created_at, r.terminal_at, r.error_code FROM rev4_runs r JOIN rev4_messages m ON m.run_id=r.id AND m.role='user' WHERE (instr(m.content,'E158')>0 OR (instr(m.content,'long story')>0 AND r.created_at>'2026-10-18T15:55:00')) ORDER BY r.created_at`).all();
const output = runs.map(run=>{
 const events = db.prepare('SELECT seq,event_json,created_at FROM rev4_run_events WHERE run_id=? ORDER BY seq').all(run.id);
 const kinds = {};
 const milestones = {};
 for (const row of events) {
  const event = JSON.parse(row.event_json);
  const kind = event.type ?? event.kind ?? 'unknown';
  kinds[kind]=(kinds[kind]??0)+1;
  milestones[kind] ??= {seq:row.seq,at:row.created_at,msAfterCreated:Date.parse(row.created_at)-Date.parse(run.created_at)};
 }
 return {runHash:createHash('sha256').update(run.id).digest('hex'),state:run.state,createdAt:run.created_at,terminalAt:run.terminal_at,errorCode:run.error_code,eventCount:events.length,contiguous:events.every((x,i)=>x.seq===i+1),kinds,milestones,messageRoles:db.prepare('SELECT role, count(*) AS count,length(content) AS characters FROM rev4_messages WHERE run_id=? GROUP BY role').all(run.id),confirmations:db.prepare('SELECT tool_name,status FROM rev4_write_confirmations WHERE run_id=?').all(run.id)};
});
const controlledNotes=db.prepare("SELECT title,content FROM notes WHERE title IN ('E158 note','E158 renamed')").all().map(note=>({title:note.title,bodySha256:createHash('sha256').update(note.content).digest('hex'),bodyPreserved:note.content==='ข้อความทดสอบระบบก่อนแก้ไข'}));
const controlledTasks=db.prepare("SELECT title,status,version FROM tasks WHERE title IN ('E158 task','E158 task updated')").all();
const controlledEvents=db.prepare("SELECT title,start_at,end_at,version FROM events WHERE title IN ('E158 event','E158 event updated')").all();
const controlledReminders=db.prepare("SELECT title,remind_at,status FROM reminders WHERE title LIKE 'E158 %'").all();
db.close();
const result={recordedAt:new Date().toISOString(),scope:'E158 controlled prompts only; query-only canonical SQLCipher metadata; no private content, IDs, tokens, or audio retained',runs:output,controlledNotes,controlledTasks,controlledEvents,controlledReminders};
fs.writeFileSync(path.join(root,'.cache/completion-20261018/live-run-metadata.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
