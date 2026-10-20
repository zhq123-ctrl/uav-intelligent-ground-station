from pathlib import Path
root = Path(r'E:\点云web\potree')
def edit(name, old, new):
    p=root/name
    text=p.read_text(encoding='utf-8')
    if old not in text: raise RuntimeError('Missing edit anchor: '+name+' '+old[:70])
    p.write_text(text.replace(old,new,1),encoding='utf-8')

edit('src/viewer/sidebar.js', 'import {planMissionOffline} from "../utils/MultiUAVPlanner.js";', '''import {planMissionOffline, chooseTaskStarts} from "../utils/MultiUAVPlanner.js";
import {Line2} from "../../libs/three.js/lines/Line2.js";
import {LineGeometry} from "../../libs/three.js/lines/LineGeometry.js";
import {LineMaterial} from "../../libs/three.js/lines/LineMaterial.js";
import {serializePointCloudPreview} from "../utils/ScenePersistence.js";''')
edit('src/utils/ScenePersistence.js', 'export async function hasReadPermission(handle){', '''// Cache displayed geometry for both LAS and PCD, without requiring source-file permission.
export function serializePointCloudPreview(pointcloud, extra = {}){
    if(pointcloud.toPreviewData) return pointcloud.toPreviewData(extra);
    const geometry = pointcloud.geometry;
    const positions = geometry && geometry.getAttribute("position");
    if(!positions) throw new Error(`模型 ${pointcloud.name} 缺少可保存的点坐标`);
    geometry.computeBoundingBox();
    const color = geometry.getAttribute("color");
    const packedPositions = new Float32Array(positions.count * 3);
    const packedColors = new Uint8Array(positions.count * 3);
    for(let i = 0; i < positions.count; i++){
        packedPositions.set([positions.getX(i), positions.getY(i), positions.getZ(i)], i * 3);
        const materialColor = pointcloud.material.color;
        const values = color ? [color.getX(i), color.getY(i), color.getZ(i)] : [materialColor.r, materialColor.g, materialColor.b];
        const factor = color && color.array instanceof Uint8Array && !color.normalized ? 1 : 255;
        packedColors.set(values.map(value => Math.max(0, Math.min(255, Math.round(value * factor)))), i * 3);
    }
    return {
        ...pointcloud.metadata, name: pointcloud.name,
        sourceType: pointcloud.metadata.sourceType || "PCD",
        positions: packedPositions.buffer, colors: packedColors.buffer,
        position: pointcloud.position.toArray(), rotation: pointcloud.rotation.toArray(), scale: pointcloud.scale.toArray(),
        visible: pointcloud.visible, materialSize: pointcloud.material.size,
        pointCount: positions.count,
        boundingBox: {min: geometry.boundingBox.min.toArray(), max: geometry.boundingBox.max.toArray()},
        ...extra,
    };
}

export async function hasReadPermission(handle){''')
edit('src/utils/ScenePersistence.js','\t\ttx.onerror = () => {','\t\ttx.onabort = tx.onerror = () => {')
edit('src/utils/LocalLasPointCloud.js','sourceType: "LAS",\n\t\t\ttotalPointCount: data.totalPointCount', 'sourceType: data.sourceType || "LAS",\n\t\t\ttotalPointCount: data.totalPointCount')
edit('src/utils/LocalLasPointCloud.js','\t\tpointcloud.position.fromArray(data.position);','''\t\tpointcloud.position.fromArray(data.position || [0, 0, 0]);
        if(data.rotation) pointcloud.rotation.fromArray(data.rotation);
        if(data.scale) pointcloud.scale.fromArray(data.scale);''')
edit('src/utils/LocalLasPointCloud.js','\t\t\tname: this.name,\n\t\t\tpositions:', '\t\t\tname: this.name,\n            sourceType: this.metadata.sourceType || "LAS",\n            rotation: this.rotation.toArray(), scale: this.scale.toArray(),\n\t\t\tpositions:')
edit('src/viewer/sidebar.js','\t\t\t\t\tvisible: pointcloud.visible,\n\t\t\t\t\tsourceMode:', '\t\t\t\t\tvisible: pointcloud.visible,\n                    position: pointcloud.position.toArray(), rotation: pointcloud.rotation.toArray(), scale: pointcloud.scale.toArray(),\n\t\t\t\t\tsourceMode:')
edit('src/viewer/sidebar.js','\tasync saveCurrentScene(){','''\tasync saveCurrentScene(){
        const previous = this.sceneSavePromise || Promise.resolve();
        const pending = previous.catch(() => {}).then(() => this.persistCurrentScene());
        this.sceneSavePromise = pending;
        return pending;
    }

    async persistCurrentScene(){''')
edit('src/viewer/sidebar.js','if(!pointcloud.toPreviewData || !item){','if(!item){')
edit('src/viewer/sidebar.js','\t\t\tawait storePointCloudPreview(previewId, pointcloud.toPreviewData({previewId}));','''            if(pointcloud.savedPreviewId !== previewId){
                await storePointCloudPreview(previewId, serializePointCloudPreview(pointcloud, {previewId}));
                pointcloud.savedPreviewId = previewId;
            }''')
edit('src/viewer/sidebar.js','this.setPointCloudModelStatus(`Scene saved. ${missingHandles} local LAS file(s) need to be selected again before auto restore.`, true);','throw new Error(`${missingHandles} 个模型未能保存，请重试`);')
edit('src/viewer/sidebar.js','this.setPointCloudModelStatus("Scene saved. You can restore it next time.");','this.setPointCloudModelStatus("模型、场景及航点已保存，下次打开自动恢复。");')
edit('src/viewer/sidebar.js','\t\t\t\t\tpointcloud.visible = item.visible !== false;\n\t\t\t\t\tif(!this.viewer.scene.localPointclouds.includes(pointcloud)){','''                    pointcloud.visible = item.visible !== false;
                    if(item.position) pointcloud.position.fromArray(item.position);
                    if(item.rotation) pointcloud.rotation.fromArray(item.rotation);
                    if(item.scale) pointcloud.scale.fromArray(item.scale);
                    pointcloud.metadata.sourceType = (item.type || "las").toUpperCase();
                    pointcloud.metadata.previewId = item.previewId || pointcloud.metadata.previewId;
                    if(item.wifiModelId) this.loadedWifiModelIds.add(item.wifiModelId);
                    if(!this.viewer.scene.localPointclouds.includes(pointcloud)){''')
edit('src/viewer/sidebar.js','this.setPointCloudModelStatus(`Scene restored: ${restored} item(s), ${skipped} need permission or reselect.`, true);','this.setPointCloudModelStatus(`已恢复 ${restored} 个模型，${skipped} 个模型需要重新授权或导入。`, true);')
edit('src/viewer/sidebar.js','this.setPointCloudModelStatus(`Scene restored: ${restored} item(s).`);','this.setPointCloudModelStatus(`已自动恢复 ${restored} 个模型及保存的航点。`);')
edit('src/viewer/sidebar.js','this.setPointCloudModelStatus(`Restore failed: ${error.message}`, true);','this.setPointCloudModelStatus(`恢复失败：${error.message}`, true);')
edit('src/viewer/sidebar.js','\t\tthis.refreshWifiModels({silent: true, focus: false});\n\t\tthis.tryAutoRestoreSavedScene();','''        this.tryAutoRestoreSavedScene().then(() => this.refreshWifiModels({silent: true, focus: false})).catch(error => {
            this.setPointCloudModelStatus(`恢复失败：${error.message}`, true);
        });''')
edit('src/viewer/sidebar.js','\t\tsetTimeout(() => {\n\t\t\tthis.restoreSavedScene({promptForPermission: false});\n\t\t}, 200);','\t\treturn this.restoreSavedScene({promptForPermission: false});')
edit('src/viewer/sidebar.js','\t\tif(firstImported){\n\t\t\tthis.focusPointCloudModel(firstImported);\n\t\t}\n\n\t\tthis.pointCloudModelFileInput.val("");','''        if(firstImported){
            this.focusPointCloudModel(firstImported);
            try{ await this.saveCurrentScene(); }
            catch(error){ this.setPointCloudModelStatus(`模型已导入，但保存失败：${error.message}。请点击保存场景重试。`, true); }
        }

        this.pointCloudModelFileInput.val("");''')
edit('src/viewer/sidebar.js','\t\t\tthis.saveCurrentScene();','\t\t\tthis.saveCurrentScene().catch(error => this.setPointCloudModelStatus(`保存失败：${error.message}`, true));')
edit('src/viewer/sidebar.js','\t\tclearSavedScene();\n\t\tawait clearFileHandles();','''        clearSavedScene();
        for(const pointcloud of this.viewer.scene.localPointclouds || []) pointcloud.savedPreviewId = null;
        await clearFileHandles();''')

# Choose actual task positions rather than distant corners of the entire model.
edit('src/utils/MultiUAVPlanner.js','function allocateTasks(mission){','''export function chooseTaskStarts(points, count){
    if(!points.length) throw new Error("请先生成或添加航点");
    const chosen = [points[0].slice()];
    while(chosen.length < count){
        let candidate = points[0], bestDistance = -1;
        for(const point of points){
            const nearest = Math.min(...chosen.map(start => distance(point, start)));
            if(nearest > bestDistance){ bestDistance = nearest; candidate = point; }
        }
        chosen.push(candidate.slice());
    }
    return chosen;
}

function allocateTasks(mission){''')
edit('src/viewer/sidebar.js','\t\t\t\tconst sceneBox = this.droneWaypointTool.getVisiblePointCloudBox();\n\t\t\t\tif(sceneBox){\n\t\t\t\t\tpointBox.union(sceneBox);\n\t\t\t\t}', '')
edit('src/viewer/sidebar.js','''\t\t\t\tconst corners = [
\t\t\t\t\t[mapMin[0] + grid, mapMin[1] + grid, mapMax[2] - grid],
\t\t\t\t\t[mapMax[0] - grid, mapMin[1] + grid, mapMax[2] - grid],
\t\t\t\t\t[mapMax[0] - grid, mapMax[1] - grid, mapMax[2] - grid],
\t\t\t\t\t[mapMin[0] + grid, mapMax[1] - grid, mapMax[2] - grid],
\t\t\t\t];''','                const starts = chooseTaskStarts(points, droneCount);')
edit('src/viewer/sidebar.js','start_m: corners[index % corners.length].map((value, axis) => value + (index >= corners.length && axis === 2 ? -grid * Math.floor(index / corners.length) : 0)),','start_m: starts[index],')
edit('src/viewer/sidebar.js','<button id="uav_plan" type="button">按当前航点分配多机任务</button>','''<div style="font-size:11px;color:#b8d7ff">默认起点位于任务航点附近，非真实起飞基地。</div>
                    <button id="uav_plan" type="button">按当前航点分配多机任务</button>
                    <div id="uav_route_legend" style="display:grid;gap:5px"></div>''')
edit('src/viewer/sidebar.js','const routeColors = [0x28b5ff, 0xffb23f, 0x58d68d, 0xe56bff, 0xff6678, 0xf3e55a, 0x43e8d8, 0x9b8cff];','''const routeColors = [0xff381f, 0x00ffff, 0xffed00, 0xff40ff, 0x54ff36, 0xff9000, 0xa8a0ff, 0xffffff, 0xffa2cd, 0x0095ff, 0xacec00, 0xcb8050];
            this.viewer.addEventListener("update", () => {
                const size = this.viewer.renderer.getSize(new THREE.Vector2());
                if(this.droneCooperationRouteGroup) this.droneCooperationRouteGroup.traverse(object => {
                    if(object.material && object.material.isLineMaterial) object.material.resolution.copy(size);
                });
            });''')
edit('src/viewer/sidebar.js','\t\t\t\tif(!this.droneCooperationRouteGroup){','''                elOperations.find("#uav_route_legend").empty();
                for(const segment of this.droneWaypointTool.pathSegments) segment.visible = true;
                if(!this.droneCooperationRouteGroup){''')
edit('src/viewer/sidebar.js','''\t\t\t\t\tconst geometry = new THREE.BufferGeometry().setFromPoints(route.points_m.map(point => new THREE.Vector3(...point)));
\t\t\t\t\tconst material = new THREE.LineBasicMaterial({color: routeColors[index % routeColors.length], linewidth: 3, depthTest: false, transparent: true, opacity: 0.95});
\t\t\t\t\tconst line = new THREE.Line(geometry, material);
\t\t\t\t\tline.name = `${route.drone_id}: ${route.task_ids.join(", ")}`;
\t\t\t\t\tline.renderOrder = 1000;
\t\t\t\t\tgroup.add(line);''','''                    const color = routeColors[index % routeColors.length];
                    const routeGroup = new THREE.Group();
                    const origin = new THREE.Vector3(...route.points_m[0]);
                    const geometry = new LineGeometry();
                    geometry.setPositions(route.points_m.flatMap(point => new THREE.Vector3(...point).sub(origin).toArray()));
                    const material = new LineMaterial({color, linewidth: 6, resolution: this.viewer.renderer.getSize(new THREE.Vector2())});
                    material.depthTest = false; material.depthWrite = false;
                    const line = new Line2(geometry, material);
                    line.position.copy(origin); line.computeLineDistances(); line.frustumCulled = false;
                    line.name = `${route.drone_id}: ${route.task_ids.join(", ")}`;
                    line.renderOrder = 11000 + index;
                    routeGroup.add(line); group.add(routeGroup);
                    const row = $("<label>").css({display: "flex", alignItems: "center", gap: "6px", fontSize: "12px"});
                    const toggle = $("<input type='checkbox' checked>");
                    toggle.on("change", () => { routeGroup.visible = toggle.prop("checked"); });
                    row.append(toggle, $("<span>").css({display: "inline-block", width: "24px", height: "6px", background: `#${color.toString(16).padStart(6, "0")}`}), $("<span>").text(`${route.drone_id} · ${route.task_ids.length}点 · ${route.distance_m.toFixed(1)}m`));
                    elOperations.find("#uav_route_legend").append(row);''')
edit('src/viewer/sidebar.js','\t\t\t\tthis.droneWaypointTool.scene.add(group);','''                this.droneWaypointTool.scene.add(group);
                for(const segment of this.droneWaypointTool.pathSegments) segment.visible = false;
                this.viewer.lastCooperationPlan = plan;''')
edit('src/viewer/sidebar.js','''\t\t\t elOperations''','''\t\t\t elOperations''') if False else None
edit('src/viewer/sidebar.js','''\t\t\telOperations.find("#open_crack_detection").on("click", () => {
\t\t\t\tconst baseUrl = operationsBaseUrl();
\t\t\t\twindow.location.href = `./crack_detection.html?service=${encodeURIComponent(baseUrl)}`;
\t\t\t});''','''            elOperations.find("#open_crack_detection").on("click", async event => {
                const button = $(event.currentTarget);
                button.prop("disabled", true);
                try{
                    await this.saveCurrentScene();
                    let panel = document.getElementById("rc2-detection-panel");
                    if(!panel){
                        panel = document.createElement("div"); panel.id = "rc2-detection-panel";
                        panel.style.cssText = "position:fixed;inset:0;z-index:20000;background:#08111f;display:flex;flex-direction:column";
                        const close = document.createElement("button"); close.textContent = "← 返回点云平台";
                        close.style.cssText = "padding:12px;background:#243a52;color:white;border:0;font-size:16px;text-align:left";
                        const frame = document.createElement("iframe"); frame.title = "桥梁裂缝检测";
                        frame.style.cssText = "flex:1;width:100%;border:0";
                        frame.src = `./crack_detection.html?embedded=1&service=${encodeURIComponent(operationsBaseUrl())}`;
                        close.onclick = () => window.rc2CloseDetection();
                        panel.append(close, frame); document.body.append(panel);
                        window.rc2CloseDetection = () => { panel.style.display = "none"; };
                    }
                    panel.style.display = "flex";
                }catch(error){
                    this.setPointCloudModelStatus(`保存失败，暂未离开点云：${error.message}`, true);
                }finally{ button.prop("disabled", false); }
            });''')
edit('examples/crack_detection.html','<a href="./viewer.html">← 返回点云平台</a>','<a id="backToViewer" href="./viewer.html">← 返回点云平台</a>')
edit('examples/crack_detection.html','\t\tconst input = document.querySelector("#images");','''        document.querySelector("#backToViewer").addEventListener("click", event => {
            if(window.parent !== window && window.parent.rc2CloseDetection){
                event.preventDefault(); window.parent.rc2CloseDetection();
            }
        });
        const input = document.querySelector("#images");''')
edit('android-rc2/app/src/main/java/com/pointcloud/rc2/MainActivity.java','''        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }

        super.onBackPressed();''','''        if (webView == null) { super.onBackPressed(); return; }
        webView.evaluateJavascript(
                "(function(){var p=document.getElementById('rc2-detection-panel');if(p&&p.style.display!=='none'&&window.rc2CloseDetection){window.rc2CloseDetection();return true;}return false;})()",
                value -> {
                    if ("true".equals(value)) return;
                    if (webView.canGoBack()) webView.goBack();
                    else MainActivity.super.onBackPressed();
                }
        );''')
edit('examples/viewer.html','\t\tPotree.loadPointCloud("../pointclouds/vol_total/cloud.js",', '\t\tif(!localStorage.getItem("potree.viewer.savedScene.v1")) Potree.loadPointCloud("../pointclouds/vol_total/cloud.js",')
edit('src/utils/DroneWaypointTool.js','\t\t\tsegment.visible = true;\n\t\t\tsegment.position.copy(start);','\t\t\tsegment.visible = !this.cooperationRoutesVisible;\n\t\t\tsegment.position.copy(start);')
edit('src/viewer/sidebar.js','elOperations.find("#uav_route_legend").empty();','elOperations.find("#uav_route_legend").empty();\n                this.droneWaypointTool.cooperationRoutesVisible = false;')
edit('src/viewer/sidebar.js','for(const segment of this.droneWaypointTool.pathSegments) segment.visible = false;','this.droneWaypointTool.cooperationRoutesVisible = true;\n                for(const segment of this.droneWaypointTool.pathSegments) segment.visible = false;')
edit('android-rc2/app/build.gradle','versionCode 19','versionCode 20')
edit('android-rc2/app/build.gradle','versionName "rc2-operations1"','versionName "rc2-operations2"')
print('Software fixes applied.')
