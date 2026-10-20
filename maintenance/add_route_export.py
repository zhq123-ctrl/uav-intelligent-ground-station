from pathlib import Path
from shutil import copy2
r=Path(r'E:\点云web\potree'); b=Path(r'E:\无人机\航线导出备份');b.mkdir(exist_ok=True)
copy2(Path(r'E:\无人机\RouteExporter.js'),r/'src/utils/RouteExporter.js')
p=r/'src/viewer/sidebar.js';copy2(p,b/'sidebar.js');s=p.read_text(encoding='utf-8');s='import {buildRouteDocuments, zipRoute} from "../utils/RouteExporter.js";\n'+s
anchor="        const params=addGroup(route,'航点显示与距离设置',false);";assert anchor in s;s=s.replace(anchor,"        this.initRouteExport(addGroup(route,'04  航线文件',true));\n"+anchor,1)
# Record source state with each plan, allowing stale plans to be rejected.
anchor='\t\t\tconst renderCooperationRoutes = plan => {';assert anchor in s;s=s.replace(anchor,anchor+'\n                this.exportPlanSnapshot = JSON.stringify(this.droneWaypointTool.waypoints.map(p=>[p.waypointPosition.toArray(),p.action]));',1)
method=r'''
    initRouteExport(container){
        container.innerHTML=`<label>导出内容<select id="route_export_source"><option value="current">当前航点</option></select></label><button id="route_export_refresh" type="button">刷新可导出路线</button><details class="gs-group"><summary>坐标与机型设置</summary><div class="gs-group-body"><label>目标机型<select data-route-field="aircraft"><option value="">请选择机型</option><option value="m30">M30</option><option value="m30t">M30T</option><option value="m3e">Mavic 3E</option><option value="m3t">Mavic 3T</option></select></label><label>起飞点纬度 WGS84<input data-route-field="lat" type="number" step="any"></label><label>起飞点经度 WGS84<input data-route-field="lon" type="number" step="any"></label><label>起飞点椭球高度 m（不是海拔）<input data-route-field="alt" type="number" step="any"></label><label>起飞点在点云中的 X / m<input data-route-field="x" type="number" step="any"></label><label>起飞点在点云中的 Y / m<input data-route-field="y" type="number" step="any"></label><label>起飞点在点云中的 Z / m<input data-route-field="z" type="number" step="any"></label><label>点云 +Y 方位角 °（正北为0，顺时针）<input data-route-field="yaw" type="number" step="any" value="0"></label><label>航速 m/s<input data-route-field="speed" type="number" value="5" step="0.5"></label><label>安全起飞高度 m<input data-route-field="security" type="number" value="20" step="any"></label><label>悬停点停留时间 s<input data-route-field="hover" type="number" value="3" step="any"></label><label>任务结束<select data-route-field="finish"><option value="goHome">返航</option><option value="noAction">结束任务，悬停</option></select></label></div></details><p class="gs-export-note">点云必须为米制、Z轴向上。起飞点经纬度和点云坐标必须指向同一位置，首次导出请填写设置。高度按航点Z减起飞点Z生成；导入后检查位置、高度和动作。</p><label><input id="route_export_confirm" type="checkbox"> 已核对本次坐标基准和朝向</label><button id="route_export" type="button" class="gs-primary">导出航线</button><div id="route_export_status" role="status" aria-live="polite"></div>`;
        const source=container.querySelector('#route_export_source'),status=container.querySelector('#route_export_status'),button=container.querySelector('#route_export');
        const refresh=()=>{
            const selected=source.value;source.innerHTML='<option value="current">当前航点</option>';
            for(const route of this.viewer.lastCooperationPlan?.routes || []){
                if(!route.task_ids?.length) continue;
                const o=document.createElement('option');o.value=route.drone_id;o.textContent=`${route.drone_id} · ${route.points_m.length}航点`;source.append(o);
            }
            if([...source.options].some(o=>o.value===selected))source.value=selected;
        };
        container.querySelector('#route_export_refresh').onclick=refresh;
        source.onfocus=refresh;
        const fields=[...container.querySelectorAll('[data-route-field]')];
        try{const saved=JSON.parse(localStorage.getItem('potree.routeExport.config.v1')||'{}');for(const field of fields)if(saved[field.dataset.routeField]!=null)field.value=saved[field.dataset.routeField];}catch(e){}
        window.rc2RouteSaveResult=(ok,message)=>{status.textContent=message;status.style.color=ok?'#8fe4cb':'#f0a6a5';button.disabled=false;};
        button.onclick=async()=>{
            button.disabled=true;status.textContent='正在生成航线文件…';status.style.color='#a5bfd1';
            try{
                if(!container.querySelector('#route_export_confirm').checked)throw new Error('请先核对并确认坐标基准和朝向');
                let points;
                if(source.value==='current')points=this.droneWaypointTool.waypoints.map(p=>({position:p.waypointPosition.toArray(),action:p.action}));
                else{
                    const snapshot=JSON.stringify(this.droneWaypointTool.waypoints.map(p=>[p.waypointPosition.toArray(),p.action]));
                    if(snapshot!==this.exportPlanSnapshot)throw new Error('航点已修改，请重新进行多机规划后导出');
                    if(this.droneWaypointTool.waypoints.some(p=>p.action!=='pass'))throw new Error('多机路线当前仅导出通过动作；悬停任务请使用当前航点导出');
                    const route=this.viewer.lastCooperationPlan?.routes.find(r=>r.drone_id===source.value);
                    if(!route||!route.battery_feasible)throw new Error('请选择已规划且续航可行的单机路线');
                    points=route.points_m.map(position=>({position,action:'pass'}));
                }
                const config=Object.fromEntries(fields.map(f=>[f.dataset.routeField,f.value]));
                const bytes=zipRoute(buildRouteDocuments(points,config));
                localStorage.setItem('potree.routeExport.config.v1',JSON.stringify(config));
                const filename=`route_${source.value}_${new Date().toISOString().replace(/[:.]/g,'-')}.kmz`;
                let native=false;
                try{const response=await fetch('/api/status',{signal:AbortSignal.timeout(5000)});native=(await response.json()).crackRuntime==='android-onnx-cpu';}catch(e){}
                if(native){
                    const response=await fetch('/api/route-export?name='+encodeURIComponent(filename),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:bytes});
                    if(!response.ok)throw new Error('无法打开保存窗口：'+await response.text());
                    status.textContent='请在保存窗口选择本地位置；取消不会删除现有航点。';return;
                }
                const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.google-earth.kmz'}));const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
                status.textContent=`已生成${points.length}个航点，请在浏览器下载中查看 ${filename}`;
            }catch(error){status.textContent=error.message;status.style.color='#f0a6a5';container.querySelector('details').open=true;}
            finally{if(!status.textContent.startsWith('请在保存窗口'))button.disabled=false;}
        };
        refresh();
    }

'''
anchor='\tinitToolbar(){';assert anchor in s;s=s.replace(anchor,method+anchor,1);p.write_text(s,encoding='utf-8')
p=r/'src/viewer/potree.css';copy2(p,b/'potree.css');s=p.read_text(encoding='utf-8')+'\n.gs-layout .gs-export-note{font-size:12px;line-height:1.7;color:#9db8cb;margin:0}.gs-layout #route_export_status{font-size:12px;line-height:1.7;overflow-wrap:anywhere}.gs-layout [data-route-field]{display:block}.gs-layout #route_export_confirm{width:20px;height:20px;vertical-align:middle}\n';p.write_text(s,encoding='utf-8')
p=r/'android-rc2/app/src/main/java/com/pointcloud/rc2/MainActivity.java';copy2(p,b/'MainActivity.java');s=p.read_text(encoding='utf-8')
s=s.replace('private static final int LOCAL_PORT = 8765;','private static final int LOCAL_PORT = 8765;\n    private static final int ROUTE_SAVE_REQUEST = 4211;\n    private byte[] pendingRoute;')
s=s.replace('LOCAL_PORT, this::notifyModelReceived);','LOCAL_PORT, this::notifyModelReceived, this::requestRouteSave);',1)
anchor='    private void configureWebView(WebView view) {'
method=r'''    private synchronized boolean requestRouteSave(byte[] bytes, String name) {
        if (pendingRoute != null) return false;
        pendingRoute = bytes;
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/vnd.google-earth.kmz");
                intent.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(intent, ROUTE_SAVE_REQUEST);
            } catch (Exception error) {
                synchronized (MainActivity.this) { pendingRoute = null; }
                notifyRouteSave(false, "无法打开保存窗口：" + error.getMessage());
            }
        });
        return true;
    }
    private void notifyRouteSave(boolean ok, String message) {
        runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript("window.rc2RouteSaveResult&&window.rc2RouteSaveResult(" + ok + "," + org.json.JSONObject.quote(message) + ")", null); });
    }

'''
assert anchor in s;s=s.replace(anchor,method+anchor,1)
anchor='        if (requestCode != FILE_CHOOSER_REQUEST || filePathCallback == null) {'
method=r'''        if (requestCode == ROUTE_SAVE_REQUEST) {
            final byte[] bytes;
            synchronized (this) { bytes = pendingRoute; }
            if (resultCode != RESULT_OK || data == null || data.getData() == null || bytes == null) {
                synchronized (this) { pendingRoute = null; }
                notifyRouteSave(false, "已取消保存，航点保留。"); return;
            }
            final Uri uri = data.getData();
            new Thread(() -> {
                try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                    if (stream == null) throw new IOException("无法写入所选位置");
                    stream.write(bytes); stream.flush();
                    notifyRouteSave(true, "航线文件已保存到所选本地位置。");
                } catch (Exception error) { notifyRouteSave(false, "保存失败：" + error.getMessage()); }
                finally { synchronized (MainActivity.this) { pendingRoute = null; } }
            }, "rc2-route-save").start();
            return;
        }

'''
assert anchor in s;s=s.replace(anchor,method+anchor,1)
s=s.replace('    private interface ModelUploadListener {','    private interface RouteExportListener { boolean save(byte[] bytes, String name); }\n\n    private interface ModelUploadListener {',1)
s=s.replace('private final ModelUploadListener uploadListener;','private final ModelUploadListener uploadListener;\n        private final RouteExportListener routeExportListener;',1)
s=s.replace('int port, ModelUploadListener uploadListener) {','int port, ModelUploadListener uploadListener, RouteExportListener routeExportListener) {',1)
s=s.replace('this.uploadListener = uploadListener;','this.uploadListener = uploadListener;\n            this.routeExportListener = routeExportListener;',1)
anchor='                if ("GET".equals(method) && "/api/status".equals(path)) {'
method=r'''                if ("POST".equals(method) && "/api/route-export".equals(path)) {
                    if (!s.getInetAddress().isLoopbackAddress() || !("http://127.0.0.1:" + port).equals(headers.get("origin"))) {
                        sendText(output, 403, "Local app only"); return;
                    }
                    long size = parseLong(headers.get("content-length"), -1);
                    if (size < 4 || size > 8 * 1024 * 1024) { sendText(output, 413, "Invalid route file size"); return; }
                    byte[] bytes = readFixedBytes(input, (int) size);
                    if (bytes.length != size || bytes[0] != 'P' || bytes[1] != 'K') { sendText(output, 400, "Invalid route archive"); return; }
                    String name = "route.kmz";
                    if (query.startsWith("name=")) name = URLDecoder.decode(query.substring(5), "UTF-8").replaceAll("[^A-Za-z0-9._-]", "_");
                    if (!name.endsWith(".kmz") || name.length() > 160) { sendText(output, 400, "Invalid filename"); return; }
                    if (!routeExportListener.save(bytes, name)) { sendText(output, 409, "A save is already in progress"); return; }
                    sendJson(output, 202, "{\"status\":\"choose_location\"}"); return;
                }

'''
assert anchor in s;s=s.replace(anchor,method+anchor,1);p.write_text(s,encoding='utf-8')
p=r/'android-rc2/app/build.gradle';copy2(p,b/'build.gradle');s=p.read_text(encoding='utf-8').replace('versionCode 23','versionCode 24').replace('versionName "rc2-operations5"','versionName "rc2-operations6"');p.write_text(s,encoding='utf-8');print('Route exporter, UI button and Android local save picker implemented.')
