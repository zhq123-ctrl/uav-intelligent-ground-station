from pathlib import Path
from shutil import copy2
root=Path(r'E:\点云web\potree'); backup=Path(r'E:\无人机\报告修复备份');backup.mkdir(exist_ok=True)
p=root/'examples/crack_detection.html';copy2(p,backup/'crack_detection.html');t=p.read_text(encoding='utf-8')
anchor='\t\tfunction setFiles(nextFiles){'
code=r'''        let reportData = null;
        const escapeReport = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        function reportDocument(data, base){
            const records = data.records || [];
            const number = (v, digits=0) => Number.isFinite(Number(v)) ? Number(v).toFixed(digits) : '未提供';
            const rows = records.map((r,i) => `<section><h2>${i+1}. ${escapeReport(r.name)}</h2><p>检测模式：${r.previewMode ? '快速预览' : '原图精细检测'}；处理图像尺寸：${number(r.width)} × ${number(r.height)} 像素。</p><table><tr><th>裂缝像素数</th><th>裂缝像素占比</th><th>连通区域</th><th>平均概率</th><th>最大概率</th><th>不确定像素占比</th></tr><tr><td>${number(r.positive_pixels)}</td><td>${r.positive_ratio == null ? '未提供' : percent(r.positive_ratio)}</td><td>${number(r.component_count)}</td><td>${number(r.mean_probability,4)}</td><td>${number(r.max_probability,4)}</td><td>${r.uncertain_ratio_0p4_0p6 == null ? '未提供' : percent(r.uncertain_ratio_0p4_0p6)}</td></tr></table><p>${Number(r.positive_pixels)>0 ? '检测到疑似裂缝像素，请结合下方叠加图和原图复核。' : '本次输出未标记疑似裂缝像素，不能据此排除实际裂缝。'}</p><figure><img src="${escapeReport(absoluteResultUrl(base,r.overlayUrl))}"><figcaption>检测叠加图</figcaption></figure><figure><img src="${escapeReport(absoluteResultUrl(base,r.maskUrl))}"><figcaption>二值掩膜</figcaption></figure></section>`).join('');
            const pixels=records.reduce((s,r)=>s+Number(r.width)*Number(r.height),0), positives=records.reduce((s,r)=>s+Number(r.positive_pixels||0),0);
            return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>桥梁裂缝检测报告</title><style>body{font-family:system-ui,sans-serif;margin:20px;color:#172235;background:white;line-height:1.6}section{margin:28px 0;break-inside:avoid}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #bbc9d6;padding:8px;word-break:break-word}th{background:#edf3f8}img{max-width:100%;max-height:420px;object-fit:contain}figure{margin:16px 0}figcaption{color:#536477}button{padding:12px}@media print{button{display:none}}</style><button onclick="window.print()">打印报告</button><h1>桥梁裂缝检测报告</h1><p>任务编号：${escapeReport(data.jobId || '未提供')}；查看时间：${escapeReport(new Date().toLocaleString())}</p><p>图片数量：${records.length}；总体裂缝像素占比：${pixels ? (positives/pixels*100).toFixed(3) : '0.000'}%。</p>${rows}<h2>指标说明</h2><p>裂缝像素占比为模型标记的裂缝像素数除以处理图像总像素数。平均概率和最大概率为模型输出的统计值，不能视作工程可信度。平板端连通区域采用抽样估计；不确定像素指概率在0.4至0.6之间的像素。</p><p>快速预览会缩小原图，可能遗漏细裂缝。本报告用于辅助筛查；未标定实际尺度，未计算毫米级裂缝宽度、长度和结构安全等级。</p></html>`;
        }
        window.rc2CloseReport = () => {
            const panel = document.getElementById('rc2-report-panel');
            if(!panel || panel.hidden) return false;
            panel.hidden = true; return true;
        };
        document.querySelector('#report').addEventListener('click', event => {
            event.preventDefault(); if(!reportData) return;
            let panel = document.getElementById('rc2-report-panel');
            if(!panel){
                panel=document.createElement('div');panel.id='rc2-report-panel';
                panel.style.cssText='position:fixed;inset:0;z-index:30000;background:white;display:flex;flex-direction:column';
                const close=document.createElement('button');close.textContent='← 返回检测结果';close.style.cssText='padding:14px;text-align:left;border-radius:0';close.onclick=window.rc2CloseReport;
                const frame=document.createElement('iframe');frame.title='桥梁裂缝检测报告';frame.style.cssText='flex:1;width:100%;border:0';
                panel.append(close,frame);document.body.append(panel);
            }
            panel.hidden=false;panel.style.display='flex';panel.querySelector('iframe').srcdoc=reportDocument(reportData.data,reportData.base);
        });
'''
# hidden must override explicit display:flex
code=code.replace("panel.hidden = true; return true;","panel.hidden = true; panel.style.display = 'none'; return true;")
assert anchor in t;t=t.replace(anchor,code+'\n'+anchor,1)
needle='document.querySelector("#report").href = absoluteResultUrl(serviceBase,data.reportUrl);'
assert needle in t;t=t.replace(needle,'reportData = {data, base:serviceBase}; '+needle,1)
p.write_text(t,encoding='utf-8')
p=root/'android-rc2/app/src/main/java/com/pointcloud/rc2/MainActivity.java';copy2(p,backup/'MainActivity.java');t=p.read_text(encoding='utf-8')
old="(function(){var p=document.getElementById('rc2-detection-panel');if(p&&p.style.display!=='none'&&window.rc2CloseDetection){window.rc2CloseDetection();return true;}return false;})()"
new="(function(){var p=document.getElementById('rc2-detection-panel');if(p&&p.style.display!=='none'){var f=p.querySelector('iframe');try{if(f&&f.contentWindow.rc2CloseReport&&f.contentWindow.rc2CloseReport())return true;}catch(e){}if(window.rc2CloseDetection){window.rc2CloseDetection();return true;}}return false;})()"
assert old in t;t=t.replace(old,new,1);p.write_text(t,encoding='utf-8')
p=root/'android-rc2/app/build.gradle';copy2(p,backup/'build.gradle');t=p.read_text(encoding='utf-8').replace('versionCode 21','versionCode 22').replace('versionName "rc2-operations3"','versionName "rc2-operations4"');p.write_text(t,encoding='utf-8')
copy2(root/'examples/crack_detection.html',root/'android-rc2/app/src/main/assets/www/examples/crack_detection.html')
print('Updated report overlay, real metric content, and Android back priority; originals backed up.')
