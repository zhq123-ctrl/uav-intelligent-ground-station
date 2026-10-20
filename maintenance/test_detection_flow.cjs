const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');
const html = fs.readFileSync('E:/点云web/potree/examples/crack_detection.html','utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
async function scenario(runtime, failure=false, resume=false){
  const elements=new Map();
  function element(id){
    if(!elements.has(id)) elements.set(id,{value:id==='#device'?'cuda':id==='#quality'?'1024':'',innerHTML:'',textContent:'',disabled:false,readOnly:false,handlers:{},children:[],
      classList:{add(){},remove(){},toggle(){}},addEventListener(type,fn){this.handlers[type]=fn},append(...items){this.children.push(...items)},scrollIntoView(){},removeAttribute(){}});
    return elements.get(id);
  }
  const storage=()=>({data:new Map(),getItem(k){return this.data.get(k)||null},setItem(k,v){this.data.set(k,String(v))},removeItem(k){this.data.delete(k)}});
  const localStorage=storage(),sessionStorage=storage();
  localStorage.setItem('rc2OperationsServiceUrl','http://old-computer:1234');
  if(resume)sessionStorage.setItem('rc2ActiveCrackTask',JSON.stringify({taskId:'native-task',serviceBase:'http://127.0.0.1:8765'}));
  let posts=0,polls=0,partial=false;
  const record={name:'photo.jpg',width:100,height:100,positive_pixels:20,component_count:1,positive_ratio:.002,mean_probability:.01,max_probability:.9,overlayUrl:'/generated/a.jpg',visualizationUrl:'/generated/a.jpg',maskUrl:'/generated/a.png',previewMode:true};
  const requests=[];
  const window={};window.parent=window;
  const context=vm.createContext({console,window,location:{origin:'http://127.0.0.1:8765',search:'?service=http%3A%2F%2Fold-computer%3A1234'},localStorage,sessionStorage,URLSearchParams,URL,AbortSignal,Promise,
    setTimeout(fn){queueMicrotask(fn)},
    document:{querySelector:element,querySelectorAll(){return []},createElement(){return element('new-'+Math.random())}},
    FileReader:class{readAsDataURL(){this.result='data:image/jpeg;base64,AA==';this.onload()}},
    fetch:async(url,options={})=>{
      requests.push({url,options});let data;
      if(url==='/api/status')data=runtime?{crackRuntime:'android-onnx-cpu'}:{port:1234};
      else if(options.method==='POST'){
        posts++; const body=JSON.parse(options.body);
        if(runtime){assert.equal(url,'http://127.0.0.1:8765/api/crack/jobs');assert.equal(body.device,'cpu');assert.equal(body.maxEdge,1024);data={taskId:'native-task',state:'queued',stage:'准备',imageIndex:0,imageCount:1,completedTiles:0,totalTiles:0,elapsedSeconds:0};}
        else{assert.equal(options.signal,undefined);data={jobId:'desktop',records:[record],reportUrl:'/report.html',statsUrl:'/stats.csv'};}
      }else{
        polls++;
        if(failure)data={taskId:'native-task',state:'failed',error:'模型加载失败'};
        else if(polls===1){partial=true;data={taskId:'native-task',state:'running',stage:'CPU 分块推理',imageIndex:1,imageCount:1,completedTiles:1,totalTiles:2,elapsedSeconds:10,records:[record]};}
        else data={taskId:'native-task',state:'completed',result:{jobId:'local',records:[record],reportUrl:'/report.html',statsUrl:'/stats.csv'}};
      }
      return {ok:true,status:200,json:async()=>data};
    }});
  vm.runInContext(script,context);
  await vm.runInContext('runtimeReady',context);
  vm.runInContext("files=[{name:'photo.jpg',type:'image/jpeg'}]",context);
  await element('#run').handlers.click();
  if(runtime){assert.equal(element('#serviceUrl').value,'http://127.0.0.1:8765');assert.equal(element('#serviceUrl').readOnly,true);assert.equal(posts,resume?0:1);assert.equal(sessionStorage.getItem('rc2ActiveCrackTask'),null);}
  assert.equal(element('#run').disabled,false);
  assert.match(element('#status').textContent,failure?/模型加载失败/:/检测完成/);
  if(runtime&&!failure)assert.equal(partial,true);
  console.log('PASS',runtime?'local':'desktop',failure?'failure surfaced':'completed',resume?'resume without duplicate POST':'');
}
(async()=>{await scenario(true);await scenario(true,true);await scenario(true,false,true);await scenario(false);})().catch(e=>{console.error(e);process.exitCode=1});
