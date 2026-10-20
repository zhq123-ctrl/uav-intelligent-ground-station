from pathlib import Path
root=Path(r'E:\点云web\potree')
def edit(name,old,new):
 p=root/name;t=p.read_text(encoding='utf-8')
 if old not in t:raise RuntimeError(name+' missing '+old[:60])
 p.write_text(t.replace(old,new,1),encoding='utf-8')
java='android-rc2/app/src/main/java/com/pointcloud/rc2/CrackDetector.java'
edit(java,'import android.util.Base64;','import android.util.Base64;\nimport android.util.Log;\nimport java.util.concurrent.ConcurrentHashMap;')
edit(java,'    String run(String requestBody) throws Exception {','''    private final ConcurrentHashMap<String, Job> jobs = new ConcurrentHashMap<>();
    private Job activeJob;
    private static final class Job {
        final String id = "task-" + Long.toString(System.nanoTime(), 36);
        final long started = System.currentTimeMillis();
        String state = "queued", stage = "等待平板本地检测", error = "", result;
        int imageIndex, imageCount, completedTiles, totalTiles;
        long updated = started;
        JSONArray records = new JSONArray();
        synchronized String snapshot() throws Exception {
            JSONObject value = new JSONObject();
            value.put("taskId", id); value.put("state", state); value.put("stage", stage);
            value.put("imageIndex", imageIndex); value.put("imageCount", imageCount);
            value.put("completedTiles", completedTiles); value.put("totalTiles", totalTiles);
            value.put("elapsedSeconds", (System.currentTimeMillis() - started) / 1000);
            value.put("secondsSinceProgress", (System.currentTimeMillis() - updated) / 1000);
            value.put("runtime", "android-onnx-cpu"); value.put("records", records);
            if(result != null) value.put("result", new JSONObject(result));
            if(!error.isEmpty()) value.put("error", error);
            return value.toString();
        }
    }

    synchronized String start(String requestBody) throws Exception {
        JSONArray images = new JSONObject(requestBody).optJSONArray("images");
        if(images == null || images.length() == 0) throw new IllegalArgumentException("请选择图片");
        if(activeJob != null) throw new IllegalArgumentException("平板已有检测任务运行，请等待该任务完成");
        Job job = new Job(); job.imageCount = images.length(); activeJob = job;
        if(jobs.size() >= 8) jobs.entrySet().removeIf(entry -> !entry.getKey().equals(job.id));
        jobs.put(job.id, job);
        new Thread(() -> {
            try {
                synchronized(job) { job.state = "running"; }
                String result = run(requestBody, job);
                synchronized(job) { job.result = result; job.state = "completed"; job.stage = "检测完成"; job.updated = System.currentTimeMillis(); }
            } catch(Throwable error) {
                Log.e("RC2_CRACK", "Local detection failed: " + job.id, error);
                synchronized(job) { job.state = "failed"; job.error = error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage(); }
            } finally { synchronized(CrackDetector.this) { activeJob = null; } }
        }, "rc2-onnx-detection").start();
        return job.snapshot();
    }

    String status(String id) throws Exception {
        Job job = jobs.get(id);
        if(job == null) throw new IllegalArgumentException("检测任务不存在，应用可能已重新启动");
        return job.snapshot();
    }

    private void progress(Job job, String stage, int completed, int total) {
        synchronized(job) { job.stage = stage; job.completedTiles = completed; job.totalTiles = total; job.updated = System.currentTimeMillis(); }
        Log.d("RC2_CRACK", stage + " " + completed + "/" + total);
    }

    private String run(String requestBody, Job job) throws Exception {''')
edit(java,'        File hitnetModel = ensureModel("hitnet_probability.onnx");','''        progress(job, "首次准备本地 HitNet 模型", 0, 0);
        File hitnetModel = ensureModel("hitnet_probability.onnx");''')
edit(java,'        File resnetModel = ensureModel("resnet18_probability.onnx");','''        progress(job, "准备本地 ResNet 模型", 0, 0);
        File resnetModel = ensureModel("resnet18_probability.onnx");
        int maxEdge = request.optInt("maxEdge", 0);
        if(maxEdge != 0 && maxEdge != 1024) throw new IllegalArgumentException("无效的检测精度选项");''')
edit(java,'            JSONObject image = images.getJSONObject(index);','''            synchronized(job) { job.imageIndex = index + 1; }
            progress(job, "读取第 " + (index + 1) + " 张图片", 0, 0);
            JSONObject image = images.getJSONObject(index);''')
edit(java,'            Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);','''            BitmapFactory.Options decode = new BitmapFactory.Options();
            decode.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decode);
            int originalWidth = decode.outWidth, originalHeight = decode.outHeight;
            decode.inJustDecodeBounds = false; decode.inSampleSize = 1;
            if(maxEdge > 0) while(Math.max(originalWidth, originalHeight) / (decode.inSampleSize * 2) >= maxEdge) decode.inSampleSize *= 2;
            Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decode);''')
edit(java,'            float[] probability = infer(bitmap, hitnetModel, resnetModel);','''            if(maxEdge > 0 && Math.max(bitmap.getWidth(), bitmap.getHeight()) > maxEdge) {
                float ratio = maxEdge / (float)Math.max(bitmap.getWidth(), bitmap.getHeight());
                Bitmap scaled = Bitmap.createScaledBitmap(bitmap, Math.max(1, Math.round(bitmap.getWidth()*ratio)), Math.max(1, Math.round(bitmap.getHeight()*ratio)), true);
                if(scaled != bitmap) bitmap.recycle(); bitmap = scaled;
            }
            float[] probability = infer(bitmap, hitnetModel, resnetModel, job);
            progress(job, "生成第 " + (index + 1) + " 张掩膜与叠加图", job.totalTiles, job.totalTiles);''')
edit(java,'            records.put(record);','''            record.put("originalWidth", originalWidth); record.put("originalHeight", originalHeight);
            record.put("previewMode", maxEdge > 0);
            records.put(record);
            synchronized(job) { job.records = new JSONArray(records.toString()); }''')
edit(java,'        File report = new File(jobRoot, "report.html");','''        progress(job, "生成检测报告", job.totalTiles, job.totalTiles);
        File report = new File(jobRoot, "report.html");''')
edit(java,'private float[] infer(Bitmap bitmap, File hitnetModel, File resnetModel) throws Exception','private float[] infer(Bitmap bitmap, File hitnetModel, File resnetModel, Job job) throws Exception')
edit(java,'runBranch(bitmap, hitnetModel, probability, overlap, 0.5f, true, xs, ys);','runBranch(bitmap, hitnetModel, probability, overlap, 0.5f, true, xs, ys, job);')
edit(java,'runBranch(bitmap, resnetModel, probability, overlap, 0.5f, false, xs, ys);','runBranch(bitmap, resnetModel, probability, overlap, 0.5f, false, xs, ys, job);')
edit(java,'boolean applySigmoid, int[] xs, int[] ys) throws Exception','boolean applySigmoid, int[] xs, int[] ys, Job job) throws Exception')
edit(java,'        try (OrtSession session = environment.createSession(model.getAbsolutePath(), options)) {','''        String branch = applySigmoid ? "HitNet" : "ResNet";
        int tileCount = xs.length * ys.length, completed = applySigmoid ? 0 : tileCount;
        progress(job, "加载本地 " + branch + " 模型", completed, tileCount * 2);
        try (OrtSession session = environment.createSession(model.getAbsolutePath(), options)) {''')
edit(java,'                int x2 = Math.min(x + TILE, bitmap.getWidth()), y2 = Math.min(y + TILE, bitmap.getHeight());','''                progress(job, "平板 CPU " + branch + " 分块推理", completed, tileCount * 2);
                int x2 = Math.min(x + TILE, bitmap.getWidth()), y2 = Math.min(y + TILE, bitmap.getHeight());''')
edit(java,'                if (scaled != crop) scaled.recycle();','''                completed++;
                progress(job, "平板 CPU " + branch + " 分块完成", completed, tileCount * 2);
                if (scaled != crop) scaled.recycle();''')
# Record reduced-resolution mode in the report so it cannot be mistaken for a full-resolution result.
edit(java,'record.getString("name"))).append("</td><td>")','record.getString("name"))).append(record.optBoolean("previewMode") ? "（1024像素快速预览）" : "（原图精细检测）").append("</td><td>")')
main='android-rc2/app/src/main/java/com/pointcloud/rc2/MainActivity.java'
edit(main,'                if ("GET".equals(method) && path.startsWith("/generated/")) {','''                if ("GET".equals(method) && path.startsWith("/api/crack/jobs/")) {
                    try { sendJson(output, 200, crackDetector.status(path.substring("/api/crack/jobs/".length()))); }
                    catch(Exception error) { sendJson(output, 404, "{\\"error\\":\\"" + jsonEscape(error.getMessage()) + "\\"}"); }
                    return;
                }

                if ("GET".equals(method) && path.startsWith("/generated/")) {''')
edit(main,'sendJson(output, 200, crackDetector.run(new String(body, StandardCharsets.UTF_8)));','sendJson(output, 202, crackDetector.start(new String(body, StandardCharsets.UTF_8)));')
edit(main,'                    + "\\"port\\":" + port + ","','                    + "\\"crackRuntime\\":\\"android-onnx-cpu\\",\\"supportsAsyncCrackJobs\\":true,"\n                    + "\\"port\\":" + port + ","')
html='examples/crack_detection.html'
edit(html,'<div id="status" class="status"></div>','''<div id="runtime" class="status">正在核实检测运行位置……</div>
            <progress id="progress" class="hidden" max="100" value="0" style="width:100%"></progress>
            <div id="status" class="status"></div>''')
edit(html,'<button id="run" disabled>开始检测并生成报告</button>','''<label class="field">检测精度<select id="quality"><option value="0">原图精细检测（较慢）</option><option value="1024">快速预览（最长边1024，可能遗漏细裂缝）</option></select></label>
                <button id="run" disabled>开始检测并生成报告</button>''')
edit(html,'<div class="notice">检测结果用于辅助筛查，不替代现场复核与工程鉴定。首次运行需已安装 PyTorch、timm、OpenCV 等模型依赖。</div>','<div class="notice" id="runtimeNotice">正在检查检测环境。快速预览会缩小照片，不能替代原图精细检测。</div>')
edit(html,'        const input = document.querySelector("#images");','''        const input = document.querySelector("#images");
        let localRuntime = false, busy = false;
        const runtimeReady = (async () => {
            try{
                const response = await fetch('/api/status', {cache:'no-store',signal:AbortSignal.timeout(5000)});
                const info = await response.json();
                localRuntime = info.crackRuntime === 'android-onnx-cpu';
            }catch(error){ console.warn('Runtime check', error); }
            if(localRuntime){
                serviceUrlInput.value = location.origin; serviceUrlInput.readOnly = true;
                document.querySelector('#device').innerHTML = '<option value="cpu">平板本地 CPU（离线）</option>';
                document.querySelector('#batchSize').value = 1; document.querySelector('#batchSize').disabled = true;
                document.querySelector('#runtime').textContent = '已确认：平板本地离线检测，照片与结果保存在本机。';
                document.querySelector('#runtimeNotice').textContent = '内置双模型，无需电脑和网络。原图分块检测可能耗时较长；可先用快速预览检查流程，细裂缝请使用原图模式。';
            }else{
                document.querySelector('#runtime').textContent = '电脑算法服务模式：请核对下方服务地址。';
                document.querySelector('#runtimeNotice').textContent = '电脑服务需要已配置的 Python 模型环境。快速预览仅适用于新版平板本地检测。';
                document.querySelector('#quality').disabled = true;
            }
        })();''')
# Avoid referencing inputs before their initialization when a runtime check completes.
# The first awaited fetch ensures the remainder executes after the synchronous script initializes inputs.
edit(html,'files = Array.from(nextFiles).filter(', 'if(busy) return;\n\t\t\tfiles = Array.from(nextFiles).filter(')
start='\t\trunButton.addEventListener("click", async () => {'
edit(html,start,'''        const fetchJson = async (url, options = {}) => {
            const response = await fetch(url, {...options,signal:AbortSignal.timeout(30000)});
            let data;
            try{data = await response.json();}catch(error){throw new Error(`检测服务响应异常（HTTP ${response.status}）`);}
            if(!response.ok) throw new Error(data.error || `检测服务 HTTP ${response.status}`);
            return data;
        };
        function showRecords(records, serviceBase){
            document.querySelector('#results').innerHTML = records.map(item => `<article class="result"><img src="${absoluteResultUrl(serviceBase,item.overlayUrl)}" alt="检测叠加图"><div class="body"><h3></h3><div class="metrics"><span>裂缝占比 <b>${percent(item.positive_ratio)}</b></span><span>连通区域 <b>${Number(item.component_count)}</b></span><span>平均概率 <b>${Number(item.mean_probability).toFixed(4)}</b></span><span>最大概率 <b>${Number(item.max_probability).toFixed(4)}</b></span></div><div class="result-links"><a href="${absoluteResultUrl(serviceBase,item.visualizationUrl)}">检测大图</a><a href="${absoluteResultUrl(serviceBase,item.maskUrl)}">二值掩膜</a></div></div></article>`).join('');
            [...document.querySelectorAll('#results h3')].forEach((heading,index) => { const item=records[index];heading.textContent=item.name+(item.previewMode?'（快速预览）':''); });
            if(records.length) document.querySelector('#resultPanel').classList.remove('hidden');
        }
        runButton.addEventListener("click", async () => {''')
edit(html,'\t\t\trunButton.disabled = true; clearButton.disabled = true; status.className = "status busy"; status.textContent = "正在上传并执行模型推理，请勿关闭页面……";','''            busy = true;
            runButton.disabled = true; clearButton.disabled = true; input.disabled = true;
            document.querySelector('#resultPanel').classList.add('hidden');
            document.querySelector('#report').classList.add('hidden'); document.querySelector('#stats').classList.add('hidden');
            const progress = document.querySelector('#progress'); progress.classList.remove('hidden'); progress.removeAttribute('value');
            status.className = "status busy"; status.textContent = "正在读取照片……";''')
edit(html,'\t\t\t\tconst images = await Promise.all(files.map(readFile));','''                await runtimeReady;
                const images = await Promise.all(files.map(readFile));''')
edit(html,'const serviceBase = serviceUrlInput.value.trim().replace(/\/$/, "");','const serviceBase = localRuntime ? location.origin : serviceUrlInput.value.trim().replace(/\/$/, "");')
old='''\t\t\t\tconst response = await fetch(`${serviceBase}/api/crack/jobs`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({images,device:document.querySelector("#device").value,batchSize:Number(document.querySelector("#batchSize").value)})});
\t\t\t\tconst data = await response.json(); if(!response.ok) throw new Error(data.error || "检测失败");'''
new='''                const selectedQuality = Number(document.querySelector('#quality').value);
                let data = await fetchJson(`${serviceBase}/api/crack/jobs`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({images,device:localRuntime?'cpu':document.querySelector("#device").value,batchSize:localRuntime?1:Number(document.querySelector("#batchSize").value),maxEdge:localRuntime?selectedQuality:0})});
                if(data.taskId){
                    const taskId = data.taskId;
                    sessionStorage.setItem('rc2ActiveCrackTask',JSON.stringify({taskId,serviceBase}));
                    while(data.state !== 'completed'){
                        if(data.state === 'failed') throw new Error(data.error || '平板检测失败');
                        const tiles = data.totalTiles ? `；分块 ${data.completedTiles}/${data.totalTiles}` : '';
                        const stall = data.secondsSinceProgress >= 60 ? '；当前分块或模型加载耗时较长，仍在等待平板反馈' : '';
                        status.textContent = `平板本地 CPU：${data.stage}；图片 ${data.imageIndex}/${data.imageCount}${tiles}；已用 ${data.elapsedSeconds} 秒${stall}`;
                        if(data.totalTiles){progress.value=data.completedTiles/data.totalTiles*100;}else{progress.removeAttribute('value');}
                        if(data.records && data.records.length) showRecords(data.records,serviceBase);
                        await new Promise(resolve=>setTimeout(resolve,1500));
                        data = await fetchJson(`${serviceBase}/api/crack/jobs/${encodeURIComponent(taskId)}`,{cache:'no-store'});
                    }
                    sessionStorage.removeItem('rc2ActiveCrackTask');
                    data = data.result;
                }
                progress.value = 100;
                document.querySelector('#report').classList.remove('hidden'); document.querySelector('#stats').classList.remove('hidden');'''
edit(html,old,new)
# Use the same safe renderer for final and partial records.
p=root/html;t=p.read_text(encoding='utf-8')
begin=t.index('\t\t\t\tdocument.querySelector("#results").innerHTML = records.map')
end=t.index('\n',begin)
t=t[:begin]+'                showRecords(records, serviceBase);'+t[end:]
t=t.replace('status.textContent = error.message;','status.textContent = error.name === "TimeoutError" ? "检测服务暂时没有响应。请勿重复启动任务，连接平板查看运行日志。" : error.message;',1)
t=t.replace('finally{ runButton.disabled = files.length === 0; clearButton.disabled = files.length === 0; }','finally{ busy = false; input.disabled = false; runButton.disabled = files.length === 0; clearButton.disabled = files.length === 0; }',1)
p.write_text(t,encoding='utf-8')
edit('android-rc2/app/build.gradle','versionCode 20','versionCode 21')
edit('android-rc2/app/build.gradle','versionName "rc2-operations2"','versionName "rc2-operations3"')
print('Local runtime detection and asynchronous progress applied.')
