import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const playwrightRoot = process.env.ARIA_QA_PLAYWRIGHT_ROOT;
const { chromium } = playwrightRoot
  ? createRequire(path.join(playwrightRoot, "playwright/package.json"))(
      "playwright",
    )
  : require("playwright");
const scratch = path.resolve(
  process.env.CALENDAR_CLIENT_QA_OUTPUT || ".cache/calendar-client-regression",
);
fs.mkdirSync(scratch, { recursive: true });
process.env.TEMP = scratch;
process.env.TMP = scratch;
const fixture = String.raw`import '@angular/compiler';
import { Component, inject, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { DeviceCalendarService } from '../../apps/client/src/app/core/device-calendar.service';
import { ApiClientService } from '../../apps/client/src/app/core/api-client.service';
import { AuthService } from '../../apps/client/src/app/core/auth.service';
import { ProfileApiService } from '../../apps/client/src/app/core/profile-api.service';
import { DeviceReadCacheService } from '../../apps/client/src/app/core/device-read-cache.service';
import { RUNTIME_CONFIG } from '../../apps/client/src/app/core/runtime-config';

const w = window as any;
const ownerA = '11111111-1111-4111-8111-111111111111';
const ownerB = '22222222-2222-4222-8222-222222222222';
const calendar = { id: '1', identity: 'a'.repeat(64), name: 'Isolated calendar', account: 'fixture' };
let auth: AuthService;
const setOwner=(id: string)=> (auth as any).sessionState.set({user:{id},access_token:'synthetic-access-token',refresh_token:'synthetic-refresh-token'});
let reads = 0;
let requests: any[] = [];
let cloneSameOwner = false;
let invalidations=0;
let withNativeEvent = false;
const nativeEvent={id:'8',aria_id:null,data:{title:'Isolated previous-owner appointment',description:null,location:null,start_at:'2026-10-22T02:00:00.000Z',end_at:'2026-10-22T03:00:00.000Z'}};
let storageWait: Promise<void> | null = null;
w.reviewStorage = {
  async get(key: string) { return key.endsWith(ownerA) ? JSON.stringify(calendar) : null; },
  async set() { if (storageWait) await storageWait; },
  async remove() {},
};
w.reviewNative = {
  async read() { reads++; return {items: withNativeEvent ? [nativeEvent] : [], skipped: []}; },
  async calendars() { return {items:[calendar]}; },
  async write() { throw new Error('unexpected native write'); },
};
const api = {
  usesLocalBusinessData: true,
  async requestLocal(path: string, init?:RequestInit) {
    requests.push({owner: auth.user()?.id, path,method:init?.method??'GET',body:init?.body?JSON.parse(String(init.body)):undefined});
    if (cloneSameOwner) {
      // The same AuthService methods used by RelayNetworkService.requestSystem.
      await auth.getVerifiedUser();
      await auth.getAccessToken();
      await new Promise(r=>setTimeout(r, 0));
    }
    if(init?.method==='POST')return {event_id:'33333333-3333-4333-8333-333333333333',version:1,status:'linked',native_id:nativeEvent.id,aria:nativeEvent.data,native:nativeEvent.data};
    return {items: [], next_cursor: null};
  },
};
@Component({selector:'review-app', standalone:true, template:'Calendar service reproduction'})
class ReviewApp {
  service = inject(DeviceCalendarService);
  constructor() { auth=inject(AuthService); this.service.schedule = () => {}; w.service = this.service; }
}
const app = await bootstrapApplication(ReviewApp, {providers:[
  {provide: ApiClientService, useValue:api},
  {provide: DeviceReadCacheService, useValue:{invalidate:()=>{invalidations++;}}},
  {provide:RUNTIME_CONFIG,useValue:{supabaseUrl:'http://127.0.0.1:9',supabasePublishableKey:'fixture',systemDataBackend:'local'}},
  {provide: ProfileApiService, useValue:{profile:()=>({timezone:'Asia/Bangkok'})}},
]});
await auth!.ready();
auth!.client.auth.getUser=async()=>({data:{user:structuredClone(auth.user())},error:null}) as any;
auth!.client.auth.getSession=async()=>({data:{session:structuredClone((auth as any).sessionState())},error:null});
setOwner(ownerA);
const settle = async()=> { await new Promise(r=>setTimeout(r,20)); await app.whenStable(); };
await settle();
w.runReview = async () => {
  const service = w.service;
  requests=[]; reads=0;
  service.selected.set(calendar);
  await service.sync();
  const control = {requests:requests.length, nativeReads:reads, notice:service.notice()};
  requests=[]; reads=0; cloneSameOwner=true;
  const beforeGeneration=service.generation;
  service.notice.set('not synchronized');
  await service.sync(); await settle();
  const sameOwner = {requests:requests.length, nativeReads:reads,
    generationBefore:beforeGeneration,generationAfter:service.generation,
    selected:service.selected()?.id, notice:service.notice(),error:service.error()};
  cloneSameOwner=false;
  requests=[]; reads=0;
  setOwner(ownerA); await settle();
  let release!:()=>void;
  storageWait = new Promise<void>(r=>release=r);
  service.choices.set([calendar]);
  const connecting=service.connect('1');
  setOwner(ownerB); await settle();
  // The new account has no selected destination or stored configuration.
  withNativeEvent=true;
  release();
  await connecting;
  const changedOwner={nativeReads:reads,requests:[...requests],selected:service.selected()?.id,owner:auth.user()?.id};
  setOwner(ownerA); await settle();
  await service.disconnect();
  await auth.getVerifiedUser(); await auth.getAccessToken(); await settle();
  const disconnected={selected:service.selected()?.id,notice:service.notice()};
  return {control,sameOwner,changedOwner,disconnected,invalidations};
};
`;
fs.writeFileSync(path.join(scratch, "calendar-service-fixture.ts"), fixture);
const mocks = {
  "api-client.service": "export class ApiClientService {}",
  "profile-api.service": "export class ProfileApiService {}",
  "device-read-cache.service": "export class DeviceReadCacheService {}",
  "native-secure-storage":
    "export const nativeAuthStorage={getItem:async()=>null,setItem:async()=>{},removeItem:async()=>{}}; export const getSecureItem=(key)=>window.reviewStorage.get(key); export const setSecureItem=(key,value)=>window.reviewStorage.set(key,value); export const removeSecureItem=(key)=>window.reviewStorage.remove(key);",
  "@capacitor/core":
    "export const Capacitor={getPlatform:()=> 'android',isNativePlatform:()=>true}; export const registerPlugin=()=>({read:(...args)=>window.reviewNative.read(...args),write:(...args)=>window.reviewNative.write(...args),calendars:(...args)=>window.reviewNative.calendars(...args)});",
  "@capacitor/app":
    "export const App={addListener:async()=>({remove:async()=>{}})};",
};
await build({
  entryPoints: [scratch + "/calendar-service-fixture.ts"],
  outfile: scratch + "/calendar-service.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  tsconfigRaw: {
    compilerOptions: {
      experimentalDecorators: true,
      target: "ES2022",
      useDefineForClassFields: false,
    },
  },
  logLevel: "silent",
  plugins: [
    {
      name: "review-mocks",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (args) => {
          const key = Object.keys(mocks).find(
            (k) => args.path === k || args.path.endsWith("/" + k),
          );
          if (key) return { path: key, namespace: "review-mocks" };
        });
        b.onLoad({ filter: /.*/, namespace: "review-mocks" }, (args) => ({
          contents: mocks[args.path],
          loader: "js",
        }));
      },
    },
  ],
});
const server = http.createServer((req, res) => {
  if (req.url === "/fixture.js") {
    res.setHeader("content-type", "text/javascript");
    res.end(fs.readFileSync(scratch + "/calendar-service.js"));
  } else
    res.end(
      '<!doctype html><html><body><review-app></review-app><script type="module" src="/fixture.js"></script></body></html>',
    );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({
  headless: true,
  channel: "msedge",
  env: { ...process.env, TEMP: scratch, TMP: scratch },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.waitForFunction(() => typeof window.runReview === "function");
  const result = await page.evaluate(() => window.runReview());
  console.log(JSON.stringify({ result, errors }));
  assert.equal(result.control.nativeReads, 1);
  assert.equal(result.sameOwner.nativeReads, 1);
  assert.equal(
    result.sameOwner.generationAfter,
    result.sameOwner.generationBefore,
  );
  assert.match(result.sameOwner.notice, /ซิงก์ล่าสุด/);
  assert.equal(result.sameOwner.error, null);
  assert.equal(result.changedOwner.nativeReads, 0);
  assert.equal(result.changedOwner.requests.length, 0);
  assert.equal(result.changedOwner.selected, undefined);
  assert.equal(
    result.changedOwner.requests.filter((r) => r.method === "POST").length,
    0,
  );
  assert.deepEqual(errors, []);
  assert.ok(result.invalidations >= 1);
  assert.equal(result.disconnected.selected, undefined);
  assert.match(result.disconnected.notice, /หยุดซิงก์แล้ว/);
  fs.writeFileSync(
    scratch + "/calendar-service-results.json",
    JSON.stringify(
      {
        scope:
          "Real Angular effect/injection and current-source DeviceCalendarService, coordinator and AuthService; controlled native/storage/Auth HTTP/API ports, no Owner data",
        ...result,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
