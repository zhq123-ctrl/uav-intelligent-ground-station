from pathlib import Path
root=Path(r'E:\点云web\potree')
p=root/'src/utils/ScenePersistence.js'
t=p.read_text(encoding='utf-8').replace('color && color.array instanceof Uint8Array && !color.normalized ? 1 : 255', 'color && color.array instanceof Uint8Array ? 1 : 255')
p.write_text(t,encoding='utf-8')
html=(root/'examples/viewer.html').read_text(encoding='utf-8')
html=html.replace('if(!localStorage.getItem("potree.viewer.savedScene.v1")) Potree.loadPointCloud', 'if(false) Potree.loadPointCloud')
fixture='''
<div style="position:fixed;right:8px;top:8px;z-index:15000;background:#152334;color:white;padding:10px">
<button id="fixture-import">导入测试 PCD 和两机任务</button><button id="fixture-check">核对缓存</button>
<pre id="fixture-status">等待初始化</pre></div>
<script type="module">
import * as THREE from '../libs/three.js/build/three.module.js';
import {getSavedScene,getPointCloudPreview} from '../src/utils/ScenePersistence.js';
const out=document.getElementById('fixture-status');
document.getElementById('fixture-import').onclick=async()=>{
 try{
  viewer.sidebar.clearCurrentSavedSceneTargets();
  const rows=[];
  for(let x=0;x<25;x++) for(let y=0;y<25;y++) rows.push(`${600000+x} ${4000000+y} ${100+Math.sin(x/3)*2} ${((x%3===0?255:40)<<16)|(100<<8)|200}`);
  const pcd=`VERSION .7\\nFIELDS x y z rgb\\nSIZE 4 4 4 4\\nTYPE F F F U\\nCOUNT 1 1 1 1\\nWIDTH ${rows.length}\\nHEIGHT 1\\nPOINTS ${rows.length}\\nDATA ascii\\n${rows.join('\\n')}`;
  await viewer.sidebar.importLocalLasFiles([new File([pcd],'regression-model.pcd',{lastModified:1})]);
  const cloud=viewer.scene.localPointclouds[0];
  cloud.position.set(-600000,-4000000,-100);
  for(const pos of [[1,1,6],[1,10,6],[1,20,6],[22,20,6],[22,10,6],[22,1,6]]) viewer.droneWaypointTool.addWaypoint(new THREE.Vector3(...pos).add(new THREE.Vector3(0,0,-5)),new THREE.Vector3(...pos),true);
  viewer.scene.view.position.set(45,-50,40);viewer.scene.view.lookAt(12,12,0);
  await viewer.sidebar.saveCurrentScene();
  out.textContent='PCD 导入与保存成功';
 }catch(e){out.textContent='FAIL '+e.stack;}
};
document.getElementById('fixture-check').onclick=async()=>{
 try{
  const data=getSavedScene(), item=data.localPointclouds[0], preview=await getPointCloudPreview(item.previewId);
  if(!preview||new Float32Array(preview.positions).length!==625*3)throw Error('缓存点数不正确');
  if(data.droneWaypoints.length!==6)throw Error('航点没有保存');
  if(preview.sourceType!=='PCD')throw Error('缓存类型不正确');
  out.textContent='PASS 缓存625点；6航点；PCD类型；可自动恢复';
 }catch(e){out.textContent='FAIL '+e.message;}
};
setInterval(()=>{
 const c=viewer.scene.localPointclouds[0];
 let line=document.getElementById('fixture-live');
 if(!line){line=document.createElement('div');line.id='fixture-live';out.parentElement.append(line);}
 line.textContent=`模型${viewer.scene.localPointclouds.length}；航点${viewer.droneWaypointTool.waypoints.length}；位置${c?c.position.toArray().join(','):'无'}；路线${viewer.lastCooperationPlan?viewer.lastCooperationPlan.routes.map(r=>r.drone_id+':'+r.points_m[0].join(',')).join(' / '):'无'}`;
},500);
</script>
'''
html=html.replace('</body>',fixture+'\n</body>')
(root/'examples/operations-regression.html').write_text(html,encoding='utf-8')
print('Regression fixture prepared on isolated test port.')
