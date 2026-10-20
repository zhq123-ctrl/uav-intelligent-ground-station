const {chromium}=require('C:/Users/admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert=require('assert/strict');
(async()=>{
 const b=await chromium.launch({headless:true,channel:'msedge'});
 const p=await b.newPage({viewport:{width:900,height:1100}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/api/status',r=>r.fulfill({json:{crackRuntime:'android-onnx-cpu'}}));
 await p.goto('http://127.0.0.1:8767/examples/crack_detection.html');
 await p.evaluate(async()=>{await runtimeReady; reportData={base:location.origin,data:{jobId:'report-regression-fixture',records:[{name:'测试<照片>.jpg',width:100,height:80,positive_pixels:120,positive_ratio:.015,component_count:2,mean_probability:.08,max_probability:.92,uncertain_ratio_0p4_0p6:.03,previewMode:true,overlayUrl:'/resources/icons/point.svg',maskUrl:'/resources/icons/point.svg'}]}};document.querySelector('#resultPanel').classList.remove('hidden');document.querySelector('#report').href='/old-report.html';});
 await p.locator('#report').click();let f=p.frameLocator('#rc2-report-panel iframe');
 await f.locator('h1').waitFor();assert.match(await f.locator('body').innerText(),/测试<照片>.jpg/);
 assert.match(await f.locator('body').innerText(),/1.500%/);assert.match(await f.locator('body').innerText(),/0.9200/);
 assert.equal(await f.locator('script').count(),0);
 await p.screenshot({path:'E:/无人机/报告修复验证.png'});
 await p.getByRole('button',{name:'← 返回检测结果'}).click();assert.equal(await p.locator('#rc2-report-panel').isVisible(),false);
 assert.ok(p.url().endsWith('crack_detection.html'));await p.locator('#report').click();assert.equal(await p.evaluate(()=>window.rc2CloseReport()),true);assert.equal(await p.evaluate(()=>window.rc2CloseReport()),false);
 assert.deepEqual(errors,[]);console.log('PASS actual report UI: real metric fields, escaped filename, explicit return, back handler, reopen without re-inference; fixture only.');await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
