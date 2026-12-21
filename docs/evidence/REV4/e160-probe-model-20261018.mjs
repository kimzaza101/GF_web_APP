import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const ctx=vm.createContext({console,WebAssembly,Uint8Array,ArrayBuffer,Float32Array,Int32Array,Uint32Array,Int8Array,Uint16Array,Int16Array,Float64Array,TextDecoder,TextEncoder,setTimeout,clearTimeout,performance,Math,Date,process,Buffer,require:createRequire(import.meta.url),__dirname:process.cwd(),module:{exports:{}}});
vm.runInContext(fs.readFileSync('apps/client/src/assets/live2d/core/live2dcubismcore.min.js','utf8'),ctx);
await new Promise(r=>setTimeout(r,500));
const b=fs.readFileSync('model/sparks.moc3');
const moc=ctx.Live2DCubismCore.Moc.fromArrayBuffer(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
const model=ctx.Live2DCubismCore.Model.fromMoc(moc);
model.update();
const baseline=model.drawables.vertexPositions.map(x=>Array.from(x));
const baselineOpacity=Array.from(model.drawables.opacities);
const results=[];
for(const id of ['ParamMouthOpenY','ParamMouthOpenY2']){
 model.parameters.values.set(model.parameters.defaultValues);
 const index=model.parameters.ids.indexOf(id);model.parameters.values[index]=1;model.update();
 const changed=[];
 for(let i=0;i<baseline.length;i++){
  let max=0;for(let k=0;k<baseline[i].length;k++)max=Math.max(max,Math.abs(baseline[i][k]-model.drawables.vertexPositions[i][k]));
  if(max>1e-6)changed.push({drawable:model.drawables.ids[i],opacity:model.drawables.opacities[i],maxVertexDelta:max});
 }
 const opacityChanges=model.drawables.opacities.reduce((n,v,i)=>n+(Math.abs(v-baselineOpacity[i])>1e-6?1:0),0);
 results.push({parameter:id,actualValue:model.parameters.values[index],changedDrawables:changed.length,opacityChanges,visibleChanges:changed.filter(x=>x.opacity>0).length,maxVisibleVertexDelta:Math.max(0,...changed.filter(x=>x.opacity>0).map(x=>x.maxVertexDelta))});
}
const selected=JSON.parse(fs.readFileSync('model/sparks.model3.json','utf8')).Groups.find(g=>g.Name==='LipSync').Ids;
for(const id of selected)assert.ok(results.find(r=>r.parameter===id)?.visibleChanges>0,'Selected LipSync parameter must deform visible model vertices: '+id);
const output={selected,results,selectedDriverChangesVisibleGeometry:true};
fs.writeFileSync('.cache/lipsync-fix-20261018/model-parameter-probe.json',JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify(output));model.release();moc._release();
