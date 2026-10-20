
import * as THREE from "../../libs/three.js/build/three.module.js";
import {GeoJSONExporter} from "../exporter/GeoJSONExporter.js"
import {DXFExporter} from "../exporter/DXFExporter.js"
import {Volume, SphereVolume} from "../utils/Volume.js"
import {PolygonClipVolume} from "../utils/PolygonClipVolume.js"
import {PropertiesPanel} from "./PropertyPanels/PropertiesPanel.js"
import {PointCloudTree} from "../PointCloudTree.js"
import {Profile} from "../utils/Profile.js"
import {Measure} from "../utils/Measure.js"
import {Annotation} from "../Annotation.js"
import {CameraMode, ClipTask, ClipMethod} from "../defines.js"
import {ScreenBoxSelectTool} from "../utils/ScreenBoxSelectTool.js"
import {Utils} from "../utils.js"
import {CameraAnimation} from "../modules/CameraAnimation/CameraAnimation.js"
import {HierarchicalSlider} from "./HierarchicalSlider.js"
import {OrientedImage} from "../modules/OrientedImages/OrientedImages.js";
import {Images360} from "../modules/Images360/Images360.js";
import {LocalLasPointCloud} from "../utils/LocalLasPointCloud.js";
import {planMissionOffline, chooseTaskStarts} from "../utils/MultiUAVPlanner.js";
import {Line2} from "../../libs/three.js/lines/Line2.js";
import {LineGeometry} from "../../libs/three.js/lines/LineGeometry.js";
import {LineMaterial} from "../../libs/three.js/lines/LineMaterial.js";
import {serializePointCloudPreview} from "../utils/ScenePersistence.js";
import {PCDLoader} from "../../libs/three.js/loaders/PCDLoader.js";
import {
	clearFileHandles,
	clearPointCloudPreviews,
	clearSavedScene,
	createFileId,
	getFileHandle,
	getPointCloudPreview,
	getSavedScene,
	hasReadPermission,
	requestReadPermission,
	saveScene,
	storeFileHandle,
	storePointCloudPreview,
	supportsFileHandles,
} from "../utils/ScenePersistence.js";

import JSON5 from "../../libs/json5-2.1.3/json5.mjs";

const POINTCLOUD_PERFORMANCE_PRESETS = {
	smooth: {
		label: "流畅",
		pointBudget: 400000,
		minNodeSize: 75,
		lasMaxPoints: 1000000,
	},
	balanced: {
		label: "均衡",
		pointBudget: 800000,
		minNodeSize: 55,
		lasMaxPoints: 2000000,
	},
	clear: {
		label: "清晰",
		pointBudget: 1500000,
		minNodeSize: 30,
		lasMaxPoints: 4000000,
	},
};

function getDefaultLasMaxPoints(){
	let profile = window.POTREE_RC2_PERFORMANCE_PROFILE || {};
	let maxPoints = parseInt(profile.lasMaxPoints || 2000000);
	return Number.isFinite(maxPoints) ? maxPoints : 2000000;
}

export class Sidebar{

	constructor(viewer){
		this.viewer = viewer;

		this.measuringTool = viewer.measuringTool;
		this.profileTool = viewer.profileTool;
		this.volumeTool = viewer.volumeTool;
		this.droneWaypointTool = viewer.droneWaypointTool;

		this.dom = $("#sidebar_root");
		this.pointCloudModelManager = null;
		this.pointCloudModelStatus = null;
		this.pointCloudModelList = null;
		this.pointCloudModelFileInput = null;
		this.pointCloudModelURLInput = null;
		this.pointCloudModelNameInput = null;
		this.pointCloudModelMaxPointsInput = null;
		this.pointCloudWifiStatus = null;
		this.loadedWifiModelIds = new Set();
		this.rc2BridgeInstalled = false;
		this.droneWaypointSelect = null;
		this.droneWaypointActionSelect = null;
		this.droneWaypointModeSelect = null;
	}

	createToolIcon(icon, title, callback){
		let element = $(`
			<img src="${icon}"
				style="width: 32px; height: 32px"
				class="button-icon"
				data-i18n="${title}" />
		`);

		element.click(callback);

		return element;
	}

	enableTouchSlider(slider){
		const element = slider.get(0);

		if(!element || element.potreeTouchSliderEnabled){
			return;
		}

		element.potreeTouchSliderEnabled = true;

		let active = false;
		const dispatchMouse = (event, type, targetOverride = null) => {
			const touch = event.changedTouches && event.changedTouches[0];

			if(!touch){
				return;
			}

			const target = targetOverride || document.elementFromPoint(touch.clientX, touch.clientY) || element;
			const mouseEvent = new MouseEvent(type, {
				bubbles: true,
				cancelable: true,
				view: window,
				screenX: touch.screenX,
				screenY: touch.screenY,
				clientX: touch.clientX,
				clientY: touch.clientY,
				button: 0,
			});

			target.dispatchEvent(mouseEvent);
		};

		element.addEventListener("touchstart", e => {
			active = true;
			dispatchMouse(e, "mouseover", element);
			dispatchMouse(e, "mousemove", element);
			dispatchMouse(e, "mousedown", element);
			e.preventDefault();
			e.stopPropagation();
		}, {passive: false});

		element.addEventListener("touchmove", e => {
			if(!active){
				return;
			}

			dispatchMouse(e, "mousemove", document);
			e.preventDefault();
			e.stopPropagation();
		}, {passive: false});

		const endTouch = e => {
			if(!active){
				return;
			}

			dispatchMouse(e, "mouseup", document);
			dispatchMouse(e, "mouseout", element);
			active = false;
			e.preventDefault();
			e.stopPropagation();
		};

		element.addEventListener("touchend", endTouch, {passive: false});
		element.addEventListener("touchcancel", endTouch, {passive: false});
	}

	formatPointCount(value){
		if(value === undefined || value === null || isNaN(value)){
			return "0";
		}

		if(value >= 1000000){
			return `${(value / 1000000).toFixed(1)}M`;
		}

		if(value >= 1000){
			return `${(value / 1000).toFixed(1)}K`;
		}

		return `${value}`;
	}

	setPointCloudModelStatus(message, isError = false){
		if(!this.pointCloudModelStatus){
			return;
		}

		this.pointCloudModelStatus
			.text(message || "")
			.css("color", isError ? "#ff8a8a" : "#b8d7ff");
	}

	getManagedPointClouds(){
		let scene = this.viewer.scene;
		let potreePointclouds = scene.pointclouds || [];
		let localPointclouds = scene.localPointclouds || [];

		return [
			...potreePointclouds.map(pointcloud => ({pointcloud, type: "Potree"})),
			...localPointclouds.map(pointcloud => ({pointcloud, type: (pointcloud.metadata && pointcloud.metadata.sourceType) || "LAS"})),
		];
	}

	focusPointCloudModel(pointcloud){
		let box = null;

		if(pointcloud instanceof PointCloudTree){
			box = this.viewer.getBoundingBox([pointcloud]);
		}else if(pointcloud instanceof THREE.Object3D){
			pointcloud.updateMatrixWorld(true);
			box = new THREE.Box3().setFromObject(pointcloud);
		}

		if(!box || box.isEmpty()){
			this.setPointCloudModelStatus("Cannot focus: empty point cloud bounds.", true);
			return;
		}

		let node = new THREE.Object3D();
		node.boundingBox = box;
		this.viewer.zoomTo(node, 1, 500);
	}

	removePointCloudModel(pointcloud){
		let scene = this.viewer.scene;
		let removed = false;

		const isLocalPointCloud = scene.localPointclouds && scene.localPointclouds.includes(pointcloud);

		if((pointcloud.isLocalLasPointCloud || pointcloud.isLocalPcdPointCloud || isLocalPointCloud) && scene.removeLocalPointCloud){
			removed = scene.removeLocalPointCloud(pointcloud);
		}else if(scene.removePointCloud){
			removed = scene.removePointCloud(pointcloud);
		}

		if(removed){
			this.setPointCloudModelStatus(`已移除：${pointcloud.name}`);
			this.renderPointCloudModelList();
		}else{
			this.setPointCloudModelStatus("移除失败：场景中没有找到这个点云", true);
		}
	}

	renderPointCloudModelList(){
		if(!this.pointCloudModelList){
			return;
		}

		let items = this.getManagedPointClouds();
		this.pointCloudModelItems = items;
		this.pointCloudModelList.empty();

		if(items.length === 0){
			this.pointCloudModelList.append(
				$("<div>")
					.text("暂无导入点云")
					.css({opacity: 0.65, padding: "6px 0"})
			);
			return;
		}

		for(let i = 0; i < items.length; i++){
			let {pointcloud, type} = items[i];
			let metadata = pointcloud.metadata || {};
			let totalPoints = metadata.totalPointCount || pointcloud.numVisiblePoints || metadata.pointCount || 0;
			let previewPoints = metadata.pointCount || pointcloud.numVisiblePoints || 0;
			let info = type;

			if(pointcloud.isLocalLasPointCloud){
				info = `${type} preview ${this.formatPointCount(previewPoints)} / ${this.formatPointCount(totalPoints)}`;
			}else if(pointcloud.isLocalPcdPointCloud){
				info = `${type} ${this.formatPointCount(previewPoints)}${totalPoints && totalPoints !== previewPoints ? " / " + this.formatPointCount(totalPoints) : ""}`;
			}else if(totalPoints){
				info = `${type} ${this.formatPointCount(totalPoints)}`;
			}

			let row = $("<div>")
				.attr("data-index", i)
				.css({
					display: "grid",
					gridTemplateColumns: "1fr auto",
					gap: "6px",
					padding: "8px 0",
					borderTop: "1px solid rgba(255,255,255,0.12)",
				});
			let text = $("<div>").css({minWidth: 0});
			let title = $("<div>")
				.text(pointcloud.name || "Unnamed point cloud")
				.css({
					overflow: "hidden",
					textOverflow: "ellipsis",
					whiteSpace: "nowrap",
					fontWeight: 600,
				});
			let meta = $("<div>")
				.text(info)
				.css({fontSize: "11px", opacity: 0.7, marginTop: "2px"});
			let actions = $("<div>")
				.css({
					display: "flex",
					gap: "4px",
					alignItems: "center",
				});

			let focusButton = $("<button>").attr("type", "button").attr("data-action", "focus").text("定位");
			let toggleButton = $("<button>").attr("type", "button").attr("data-action", "toggle").text(pointcloud.visible ? "隐藏" : "显示");
			let removeButton = $("<button>").attr("type", "button").attr("data-action", "remove").text("删除");

			actions.append(focusButton, toggleButton, removeButton);
			text.append(title, meta);
			row.append(text, actions);
			this.pointCloudModelList.append(row);
		}
	}

	applyPointCloudPerformancePreset(presetName){
		const preset = POINTCLOUD_PERFORMANCE_PRESETS[presetName] || POINTCLOUD_PERFORMANCE_PRESETS.balanced;

		this.viewer.setEDLEnabled(false);
		this.viewer.setPointBudget(preset.pointBudget);
		this.viewer.setMinNodeSize(preset.minNodeSize);

		if(this.pointCloudModelMaxPointsInput){
			this.pointCloudModelMaxPointsInput.val(preset.lasMaxPoints);
		}

		for(const pointcloud of this.viewer.scene.pointclouds || []){
			if(pointcloud.material){
				pointcloud.material.size = Math.min(pointcloud.material.size || 1, 1);
				pointcloud.material.pointSizeType = Potree.PointSizeType.ADAPTIVE;
				pointcloud.material.shape = Potree.PointShape.SQUARE;
				pointcloud.material.needsUpdate = true;
			}
		}

		for(const pointcloud of this.viewer.scene.localPointclouds || []){
			if(pointcloud.material){
				pointcloud.material.size = Math.min(pointcloud.material.size || 1, pointcloud.spacing || 1);
				pointcloud.material.needsUpdate = true;
			}
		}

		this.setPointCloudModelStatus(`已切换到${preset.label}模式；新导入 LAS 上限 ${Utils.addCommas(preset.lasMaxPoints)} 点`);
	}

	initPointCloudModelManager(container){
		if(this.pointCloudModelManager){
			return;
		}

		const defaultMaxPoints = getDefaultLasMaxPoints();
		let manager = $(`
			<div id="pointcloud_model_manager" style="padding: 8px 0 10px 0;">
				<div class="divider"><span>点云导入</span></div>
				<input id="pointcloud_model_file" type="file" accept=".las,.pcd" multiple style="display: none" />
				<div style="display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0;">
					<button data-performance-preset="smooth" type="button">流畅</button>
					<button data-performance-preset="balanced" type="button">均衡</button>
					<button data-performance-preset="clear" type="button">清晰</button>
				</div>
				<div style="display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0;">
					<button id="pointcloud_model_pick_file" type="button">选择 LAS/PCD 文件</button>
					<input id="pointcloud_model_max_points" type="number" min="1000" step="100000" value="${defaultMaxPoints}" title="预览点数上限" style="width: 92px;" />
				</div>
				<div style="display: grid; grid-template-columns: 1fr; gap: 6px; margin: 6px 0;">
					<button id="pointcloud_wifi_refresh" type="button">刷新 WiFi 接收模型</button>
					<div id="pointcloud_wifi_status" style="font-size: 11px; line-height: 1.35; opacity: 0.82;"></div>
				</div>
				<div style="display: grid; grid-template-columns: 1fr; gap: 6px; margin: 6px 0;">
					<input id="pointcloud_model_url" type="text" placeholder="cloud.js / metadata.json / ept.json / .las / .pcd URL" />
					<input id="pointcloud_model_name" type="text" placeholder="显示名称（可选）" />
					<button id="pointcloud_model_load_url" type="button">加载 URL</button>
				</div>
				<div style="display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0;">
					<button id="pointcloud_scene_save" type="button">保存场景</button>
					<button id="pointcloud_scene_restore" type="button">恢复场景</button>
					<button id="pointcloud_scene_clear" type="button">清除保存</button>
				</div>
				<div id="pointcloud_model_status" style="min-height: 16px; font-size: 11px;"></div>
				<div class="divider"><span>点云管理</span></div>
				<div id="pointcloud_model_list"></div>
			</div>
		`);

		container.find("#scene_export").after(manager);

		this.pointCloudModelManager = manager;
		this.pointCloudModelStatus = manager.find("#pointcloud_model_status");
		this.pointCloudModelList = manager.find("#pointcloud_model_list");
		this.pointCloudModelFileInput = manager.find("#pointcloud_model_file");
		this.pointCloudModelURLInput = manager.find("#pointcloud_model_url");
		this.pointCloudModelNameInput = manager.find("#pointcloud_model_name");
		this.pointCloudModelMaxPointsInput = manager.find("#pointcloud_model_max_points");
		this.pointCloudWifiStatus = manager.find("#pointcloud_wifi_status");

		manager.find("#pointcloud_model_pick_file").click(() => {
			this.pickLocalLasFiles();
		});

		this.pointCloudModelFileInput.on("change", event => {
			this.importLocalLasFiles(event.target.files);
		});

		manager.find("#pointcloud_model_load_url").click(() => {
			this.importPointCloudURL();
		});

		manager.find("#pointcloud_wifi_refresh").click(() => {
			this.refreshWifiUploadStatus();
			this.refreshWifiModels({silent: false, focus: true});
		});

		manager.find("[data-performance-preset]").click(event => {
			this.applyPointCloudPerformancePreset($(event.currentTarget).attr("data-performance-preset"));
		});

		manager.find("#pointcloud_scene_save").click(() => {
			this.saveCurrentScene().catch(error => this.setPointCloudModelStatus(`保存失败：${error.message}`, true));
		});

		manager.find("#pointcloud_scene_restore").click(() => {
			this.restoreSavedScene({promptForPermission: true});
		});

		manager.find("#pointcloud_scene_clear").click(() => {
			this.clearSavedSceneData();
		});

		this.pointCloudModelList.on("click", "button[data-action]", event => {
			let row = $(event.currentTarget).closest("[data-index]");
			let index = parseInt(row.attr("data-index"));
			let item = this.pointCloudModelItems && this.pointCloudModelItems[index];

			if(!item){
				return;
			}

			let pointcloud = item.pointcloud;
			let action = $(event.currentTarget).attr("data-action");

			if(action === "focus"){
				this.focusPointCloudModel(pointcloud);
			}else if(action === "toggle"){
				pointcloud.visible = !pointcloud.visible;

				if(pointcloud.dispatchEvent){
					pointcloud.dispatchEvent({type: "visibility_changed"});
				}

				this.renderPointCloudModelList();
			}else if(action === "remove"){
				this.removePointCloudModel(pointcloud);
			}
		});

		this.renderPointCloudModelList();
		this.installRc2Bridge();
		this.refreshWifiUploadStatus();
        this.tryAutoRestoreSavedScene().then(() => this.refreshWifiModels({silent: true, focus: false})).catch(error => {
            this.setPointCloudModelStatus(`恢复失败：${error.message}`, true);
        });
	}

	async pickLocalLasFiles(){
		if(supportsFileHandles()){
			try{
				const handles = await window.showOpenFilePicker({
					multiple: true,
					types: [{
						description: "Point cloud",
						accept: {
							"application/octet-stream": [".las", ".pcd"],
						},
					}],
				});

				const files = [];

				for(const handle of handles){
					const file = await handle.getFile();
					files.push(file);
				}

				await this.importLocalLasFiles(files, {handles});
				return;
			}catch(error){
				if(error && error.name === "AbortError"){
					return;
				}

				console.warn("File handle picker failed, falling back to input", error);
			}
		}

		this.pointCloudModelFileInput.trigger("click");
	}

	async createLocalLasPointCloud(file, options = {}){
		let fileId = createFileId(file);
		let handle = options.handle || null;
		let maxPoints = options.maxPoints || parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
		let statusPrefix = options.statusPrefix || "正在导入";

		if(handle){
			await storeFileHandle(fileId, handle);
		}

		const pointcloud = await LocalLasPointCloud.fromFile(file, {
			maxPoints,
			colorIndex: options.colorIndex || 0,
			onProgress: progress => {
				let percent = Math.round(progress * 100);
				this.setPointCloudModelStatus(`${statusPrefix} ${file.name}: ${percent}%`);
			},
		});

		pointcloud.metadata.fileId = handle ? fileId : null;
		pointcloud.metadata.fileName = file.name;
		pointcloud.metadata.fileSize = file.size;
		pointcloud.metadata.fileLastModified = file.lastModified || 0;
		pointcloud.metadata.maxPoints = maxPoints;
		pointcloud.metadata.previewId = `preview:${fileId}`;

		return pointcloud;
	}

	readFileAsArrayBuffer(file){
		if(file.arrayBuffer){
			return file.arrayBuffer();
		}

		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result);
			reader.onerror = () => reject(reader.error || new Error("读取文件失败"));
			reader.readAsArrayBuffer(file);
		});
	}

	createLocalPcdPointCloudFromArrayBuffer(buffer, name, options = {}){
		const loader = new PCDLoader();
		const pointcloud = loader.parse(buffer, name || "model.pcd");
		const maxPoints = parseInt(options.maxPoints || this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
		const counts = this.limitPcdPointCloud(pointcloud, maxPoints);

		pointcloud.name = name || pointcloud.name || "model.pcd";
		pointcloud.isLocalPcdPointCloud = true;
		pointcloud.metadata = {
			...(pointcloud.metadata || {}),
			sourceType: "PCD",
			pointCount: counts.pointCount,
			totalPointCount: counts.totalPointCount,
			maxPoints,
		};
		pointcloud.numVisiblePoints = counts.pointCount;

		if(pointcloud.geometry){
			pointcloud.geometry.computeBoundingBox();
			pointcloud.geometry.computeBoundingSphere();
		}

		if(pointcloud.material){
			pointcloud.material.size = Math.max(pointcloud.material.size || 0.005, 0.02);
			pointcloud.material.sizeAttenuation = true;
			pointcloud.material.needsUpdate = true;
		}

		return pointcloud;
	}

	limitPcdPointCloud(pointcloud, maxPoints){
		const geometry = pointcloud.geometry;
		const position = geometry && geometry.getAttribute && geometry.getAttribute("position");
		const totalPointCount = position ? position.count : 0;

		if(!position || !Number.isFinite(maxPoints) || totalPointCount <= maxPoints){
			return {
				pointCount: totalPointCount,
				totalPointCount,
			};
		}

		const skip = Math.max(1, Math.ceil(totalPointCount / maxPoints));
		const pointCount = Math.ceil(totalPointCount / skip);
		const nextGeometry = new THREE.BufferGeometry();

		for(const attributeName of ["position", "color", "normal"]){
			const attribute = geometry.getAttribute(attributeName);

			if(!attribute){
				continue;
			}

			const ArrayType = attribute.array.constructor;
			const itemSize = attribute.itemSize;
			const array = new ArrayType(pointCount * itemSize);
			let written = 0;

			for(let sourceIndex = 0; sourceIndex < totalPointCount && written < pointCount; sourceIndex += skip){
				for(let component = 0; component < itemSize; component++){
					array[written * itemSize + component] = attribute.array[sourceIndex * itemSize + component];
				}

				written++;
			}

			nextGeometry.setAttribute(attributeName, new THREE.BufferAttribute(array, itemSize, attribute.normalized));
		}

		nextGeometry.computeBoundingBox();
		nextGeometry.computeBoundingSphere();
		geometry.dispose();
		pointcloud.geometry = nextGeometry;

		return {
			pointCount,
			totalPointCount,
		};
	}

	async createLocalPcdPointCloud(file, options = {}){
		let fileId = createFileId(file);
		let handle = options.handle || null;
		let maxPoints = options.maxPoints || parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
		let statusPrefix = options.statusPrefix || "正在导入";

		if(handle){
			await storeFileHandle(fileId, handle);
		}

		this.setPointCloudModelStatus(`${statusPrefix} ${file.name}: 正在解析 PCD`);
		const buffer = await this.readFileAsArrayBuffer(file);
		const pointcloud = this.createLocalPcdPointCloudFromArrayBuffer(buffer, file.name, {maxPoints});

		pointcloud.metadata.fileId = handle ? fileId : null;
		pointcloud.metadata.fileName = file.name;
		pointcloud.metadata.fileSize = file.size;
		pointcloud.metadata.fileLastModified = file.lastModified || 0;

		return pointcloud;
	}

	async importLocalLasFiles(files, options = {}){
		files = Array.from(files || []);

		if(files.length === 0){
			return;
		}

		let maxPoints = parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
		let firstImported = null;

		for(let i = 0; i < files.length; i++){
			let file = files[i];

			if(!/\.(las|pcd)$/i.test(file.name)){
				this.setPointCloudModelStatus(`暂不支持：${file.name}，请选择 .las 或 .pcd 文件`, true);
				continue;
			}

			try{
				this.setPointCloudModelStatus(`正在导入 ${file.name}...`);

				const isPcd = /\.pcd$/i.test(file.name);
				let pointcloud = isPcd
					? await this.createLocalPcdPointCloud(file, {
						maxPoints,
						handle: options.handles && options.handles[i],
					})
					: await this.createLocalLasPointCloud(file, {
						maxPoints,
						colorIndex: this.viewer.scene.localPointclouds.length + i,
						handle: options.handles && options.handles[i],
					});

				this.viewer.scene.addLocalPointCloud(pointcloud);
				firstImported = firstImported || pointcloud;
				this.setPointCloudModelStatus(`已导入：${file.name}`);
				this.renderPointCloudModelList();
			}catch(error){
				console.error(error);
				this.setPointCloudModelStatus(`导入失败：${file.name} - ${error.message}`, true);
			}
		}

        if(firstImported){
            await new Promise(resolve => {
                const finished = () => { this.viewer.removeEventListener("focusing_finished", finished); resolve(); };
                this.viewer.addEventListener("focusing_finished", finished);
                this.focusPointCloudModel(firstImported);
            });
            try{ await this.saveCurrentScene(); }
            catch(error){ this.setPointCloudModelStatus(`模型已导入，但保存失败：${error.message}。请点击保存场景重试。`, true); }
        }

        this.pointCloudModelFileInput.val("");
	}

	async importPointCloudURL(){
		let url = `${this.pointCloudModelURLInput.val() || ""}`.trim();

		if(url.length === 0){
			this.setPointCloudModelStatus("请输入点云 URL", true);
			return;
		}

		let maxPoints = parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
		let name = `${this.pointCloudModelNameInput.val() || ""}`.trim();

		if(name.length === 0){
			name = url.split(/[\\/]/).pop().split(/[?#]/)[0] || "pointcloud";
		}

		try{
			this.setPointCloudModelStatus(`正在加载 ${name}...`);

			if(/\.pcd(?:[?#].*)?$/i.test(url)){
				let pointcloud = await this.importPcdPointCloudURL(url, name, {
					maxPoints,
					focus: true,
				});
				pointcloud.metadata.sourceURL = url;
			}else if(/\.las(?:[?#].*)?$/i.test(url)){
				let response = await fetch(url);

				if(!response.ok){
					throw new Error(`HTTP ${response.status}`);
				}

				let buffer = await response.arrayBuffer();
				let pointcloud = await LocalLasPointCloud.fromArrayBuffer(buffer, name, {
					maxPoints,
					colorIndex: this.viewer.scene.localPointclouds.length,
					onProgress: progress => {
						let percent = Math.round(progress * 100);
						this.setPointCloudModelStatus(`正在解析 ${name}: ${percent}%`);
					},
				});

				pointcloud.metadata.sourceURL = url;
				pointcloud.metadata.maxPoints = maxPoints;
				this.viewer.scene.addLocalPointCloud(pointcloud);
				this.focusPointCloudModel(pointcloud);
			}else if(/(cloud\.js|metadata\.json|ept\.json|\.copc\.laz|\.vpc)(?:[?#].*)?$/i.test(url)){
				let event = await Potree.loadPointCloud(url, name);
				this.viewer.scene.addPointCloud(event.pointcloud);
				this.focusPointCloudModel(event.pointcloud);
			}else{
				throw new Error("URL 需指向 .pcd、.las、cloud.js、metadata.json、ept.json、.copc.laz 或 .vpc");
			}

			this.setPointCloudModelStatus(`已加载：${name}`);
			this.renderPointCloudModelList();
		}catch(error){
			console.error(error);
			this.setPointCloudModelStatus(`加载失败：${error.message}`, true);
		}
	}

	async importPcdPointCloudURL(url, name, options = {}){
		const maxPoints = options.maxPoints || parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
		let response = await fetch(url);

		if(!response.ok){
			throw new Error(`HTTP ${response.status}`);
		}

		let buffer = await response.arrayBuffer();
		let pointcloud = this.createLocalPcdPointCloudFromArrayBuffer(buffer, name, {maxPoints});
		pointcloud.metadata.sourceURL = url;
		pointcloud.metadata.maxPoints = maxPoints;
		pointcloud.metadata.wifiModelId = options.modelId || null;
		pointcloud.metadata.wifiReceived = options.wifiReceived === true;
		this.viewer.scene.addLocalPointCloud(pointcloud);

		if(options.modelId){
			this.loadedWifiModelIds.add(options.modelId);
		}

		if(options.focus !== false){
			this.focusPointCloudModel(pointcloud);
		}

		this.renderPointCloudModelList();
		return pointcloud;
	}

	createSavedSceneData(){
		const scene = this.viewer.scene;
		const view = scene.view;
		const droneTool = this.viewer.droneWaypointTool;

		return {
			type: "PotreeLocalScene",
			version: 3,
			savedAt: new Date().toISOString(),
			view: {
				position: view.position.toArray(),
				target: view.getPivot().toArray(),
			},
			pointclouds: (scene.pointclouds || []).map(pointcloud => ({
				type: "potree",
				name: pointcloud.name,
				url: pointcloud.pcoGeometry && pointcloud.pcoGeometry.url,
				visible: pointcloud.visible,
				position: pointcloud.position.toArray(),
				rotation: pointcloud.rotation.toArray(),
				scale: pointcloud.scale.toArray(),
			})).filter(item => item.url),
			localPointclouds: (scene.localPointclouds || []).map(pointcloud => {
				const metadata = pointcloud.metadata || {};
				const sourceType = metadata.sourceType || (pointcloud.isLocalPcdPointCloud ? "PCD" : "LAS");

				return {
					type: sourceType.toLowerCase(),
					name: pointcloud.name,
					visible: pointcloud.visible,
                    position: pointcloud.position.toArray(), rotation: pointcloud.rotation.toArray(), scale: pointcloud.scale.toArray(),
					sourceMode: metadata.sourceURL ? "url" : (metadata.fileId ? "fileHandle" : "file"),
					sourceURL: metadata.sourceURL || null,
					fileId: metadata.fileId || null,
					fileName: metadata.fileName || pointcloud.name,
					fileSize: metadata.fileSize || null,
					fileLastModified: metadata.fileLastModified || null,
					maxPoints: metadata.maxPoints || parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints(),
					previewId: metadata.previewId || null,
					wifiModelId: metadata.wifiModelId || null,
				};
			}),
			droneWaypoints: droneTool ? droneTool.waypoints.map(waypoint => ({
				targetPosition: waypoint.targetPosition.toArray(),
				waypointPosition: waypoint.waypointPosition.toArray(),
				manualWaypoint: waypoint.manualWaypoint,
				action: waypoint.action || "pass",
				precisionRoute: waypoint.precisionRoute === true,
				surfaceScanConstraint: waypoint.surfaceScanConstraint ? {
					center: waypoint.surfaceScanConstraint.center.toArray(),
					normal: waypoint.surfaceScanConstraint.normal.toArray(),
				} : null,
				geometryRoute: waypoint.geometryRoute ? {
					type: waypoint.geometryRoute.type,
					surfaceName: waypoint.geometryRoute.surfaceName,
					normal: waypoint.geometryRoute.normal.toArray(),
				} : null,
			})) : [],
			droneOffsetDistance: droneTool ? droneTool.offsetDistance : 5,
			droneGeometryRoute: droneTool ? droneTool.getGeometryRouteConfig() : null,
		};
	}

	async saveCurrentScene(){
        const previous = this.sceneSavePromise || Promise.resolve();
        const pending = previous.catch(() => {}).then(() => this.persistCurrentScene());
        this.sceneSavePromise = pending;
        return pending;
    }

    async persistCurrentScene(){
		const data = this.createSavedSceneData();

		for(let i = 0; i < this.viewer.scene.localPointclouds.length; i++){
			const pointcloud = this.viewer.scene.localPointclouds[i];
			const item = data.localPointclouds[i];

			if(!item){
				continue;
			}

			let previewId = item.previewId;

			if(!previewId){
				previewId = item.fileId ? `preview:${item.fileId}` : `preview:${Date.now()}:${i}:${pointcloud.name}`;
				item.previewId = previewId;
				pointcloud.metadata.previewId = previewId;
			}

            if(pointcloud.savedPreviewId !== previewId){
                await storePointCloudPreview(previewId, serializePointCloudPreview(pointcloud, {previewId}));
                pointcloud.savedPreviewId = previewId;
            }
		}

		saveScene(data);

		const missingHandles = data.localPointclouds
			.filter(pointcloud => pointcloud.sourceMode === "file" && !pointcloud.sourceURL && !pointcloud.previewId)
			.length;

		if(missingHandles > 0){
			throw new Error(`${missingHandles} 个模型未能保存，请重试`);
		}else{
			this.setPointCloudModelStatus("模型、场景及航点已保存，下次打开自动恢复。");
		}
	}

	async restoreSavedScene(options = {}){
		const data = getSavedScene();

		if(!data){
			this.setPointCloudModelStatus("没有找到已保存的场景", true);
			return false;
		}

		const promptForPermission = options.promptForPermission === true;

		this.setPointCloudModelStatus("正在恢复场景...");

		try{
			for(const item of data.localPointclouds || []){
				if(item.sourceMode !== "fileHandle" || !item.fileId){
					continue;
				}

				const handle = await getFileHandle(item.fileId);

				if(!handle){
					continue;
				}

				const allowed = promptForPermission
					? await requestReadPermission(handle)
					: await hasReadPermission(handle);

				if(!allowed){
					let preview = item.previewId ? await getPointCloudPreview(item.previewId) : null;

					if(!preview){
						this.setPointCloudModelStatus("Restore needs local LAS file permission. Tap restore scene and allow access.", true);
						return false;
					}
				}
			}

			this.clearCurrentSavedSceneTargets();

			const maxPointsFallback = parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
			let firstImported = null;
			let restored = 0;
			let skipped = 0;

			for(const item of data.pointclouds || []){
				if(!item.url){
					continue;
				}

				try{
					const event = await Potree.loadPointCloud(item.url, item.name);
					const pointcloud = event.pointcloud;

					if(item.position) pointcloud.position.set(...item.position);
					if(item.rotation) pointcloud.rotation.set(...item.rotation);
					if(item.scale) pointcloud.scale.set(...item.scale);
					pointcloud.visible = item.visible !== false;
					this.viewer.scene.addPointCloud(pointcloud);
					firstImported = firstImported || pointcloud;
					restored++;
				}catch(error){
					console.error(error);
					skipped++;
				}
			}

			for(const item of data.localPointclouds || []){
				try{
					let pointcloud = null;
					const maxPoints = Math.min(item.maxPoints || maxPointsFallback, maxPointsFallback);

					if(item.sourceMode === "url" && item.sourceURL){
						try{
							if(item.type === "pcd"){
								pointcloud = await this.importPcdPointCloudURL(item.sourceURL, item.name, {
									maxPoints,
									focus: false,
									modelId: item.wifiModelId || null,
									wifiReceived: !!item.wifiModelId,
								});
							}else{
								let response = await fetch(item.sourceURL);

								if(!response.ok){
									throw new Error(`HTTP ${response.status}`);
								}

								let buffer = await response.arrayBuffer();
								pointcloud = await LocalLasPointCloud.fromArrayBuffer(buffer, item.name, {
									maxPoints,
									colorIndex: this.viewer.scene.localPointclouds.length,
								});
								pointcloud.metadata.sourceURL = item.sourceURL;
							}
						}catch(error){
							console.warn("Falling back to cached local point cloud preview", error);
						}
					}else if(item.fileId){
						let handle = await getFileHandle(item.fileId);

						if(handle){
							let allowed = promptForPermission
								? await requestReadPermission(handle)
								: await hasReadPermission(handle);

							if(allowed){
								let file = await handle.getFile();
								pointcloud = item.type === "pcd"
									? await this.createLocalPcdPointCloud(file, {
										maxPoints,
										handle,
										statusPrefix: "正在恢复",
									})
									: await this.createLocalLasPointCloud(file, {
										maxPoints,
										handle,
										colorIndex: this.viewer.scene.localPointclouds.length,
										statusPrefix: "正在恢复",
									});
							}
						}
					}else{
						pointcloud = null;
					}

					if(!pointcloud && item.previewId){
						let preview = await getPointCloudPreview(item.previewId);

						if(preview){
							pointcloud = LocalLasPointCloud.fromPreviewData({
								...preview,
								name: item.name || preview.name,
								visible: item.visible,
								maxPoints,
							});
						}
					}

					if(!pointcloud){
						skipped++;
						continue;
					}

                    pointcloud.visible = item.visible !== false;
                    if(item.position) pointcloud.position.fromArray(item.position);
                    if(item.rotation) pointcloud.rotation.fromArray(item.rotation);
                    if(item.scale) pointcloud.scale.fromArray(item.scale);
                    pointcloud.metadata.sourceType = (item.type || "las").toUpperCase();
                    pointcloud.metadata.previewId = item.previewId || pointcloud.metadata.previewId;
                    if(item.wifiModelId) this.loadedWifiModelIds.add(item.wifiModelId);
                    if(!this.viewer.scene.localPointclouds.includes(pointcloud)){
						this.viewer.scene.addLocalPointCloud(pointcloud);
					}
					firstImported = firstImported || pointcloud;
					restored++;
					this.renderPointCloudModelList();
				}catch(error){
					console.error(error);
					skipped++;
				}
			}

			if(this.viewer.droneWaypointTool){
				this.viewer.droneWaypointTool.clear();

				if(data.droneOffsetDistance){
					this.viewer.droneWaypointTool.setOffsetDistance(data.droneOffsetDistance);
				}

				if(data.droneGeometryRoute){
					this.viewer.droneWaypointTool.setGeometryRouteType(data.droneGeometryRoute.geometryType);
					if(data.droneGeometryRoute.spacing){
						this.viewer.droneWaypointTool.setGeometryRouteSpacing(data.droneGeometryRoute.spacing);
					}
				}

				for(const waypoint of data.droneWaypoints || []){
					const restoredWaypoint = this.viewer.droneWaypointTool.addWaypoint(
						new THREE.Vector3(...waypoint.targetPosition),
						new THREE.Vector3(...waypoint.waypointPosition),
						waypoint.manualWaypoint === true,
						waypoint.action || "pass"
					);
					restoredWaypoint.precisionRoute = waypoint.precisionRoute === true;
					if(waypoint.surfaceScanConstraint){
						restoredWaypoint.surfaceScanConstraint = {
							center: new THREE.Vector3(...waypoint.surfaceScanConstraint.center),
							normal: new THREE.Vector3(...waypoint.surfaceScanConstraint.normal),
						};
					}
					if(waypoint.geometryRoute){
						restoredWaypoint.geometryRoute = {
							type: waypoint.geometryRoute.type,
							surfaceName: waypoint.geometryRoute.surfaceName,
							normal: new THREE.Vector3(...waypoint.geometryRoute.normal),
						};
					}
					restoredWaypoint.update();
				}
			}

			if(data.view){
				this.viewer.scene.view.position.set(...data.view.position);
				this.viewer.scene.view.lookAt(...data.view.target);
			}else if(firstImported){
				this.focusPointCloudModel(firstImported);
			}

			this.renderPointCloudModelList();

			if(skipped > 0){
				this.setPointCloudModelStatus(`已恢复 ${restored} 个模型，${skipped} 个模型需要重新授权或导入。`, true);
			}else{
				this.setPointCloudModelStatus(`已自动恢复 ${restored} 个模型及保存的航点。`);
			}

			return true;
		}catch(error){
			console.error(error);
			this.setPointCloudModelStatus(`恢复失败：${error.message}`, true);
			return false;
		}
	}

	clearCurrentSavedSceneTargets(){
		const scene = this.viewer.scene;

		while(scene.localPointclouds && scene.localPointclouds.length > 0){
			scene.removeLocalPointCloud(scene.localPointclouds[0]);
		}

		while(scene.pointclouds && scene.pointclouds.length > 0){
			scene.removePointCloud(scene.pointclouds[0]);
		}

		if(this.viewer.droneWaypointTool){
			this.viewer.droneWaypointTool.clear();
		}
	}

	async clearSavedSceneData(){
        clearSavedScene();
        for(const pointcloud of this.viewer.scene.localPointclouds || []) pointcloud.savedPreviewId = null;
        await clearFileHandles();
		await clearPointCloudPreviews();
		this.setPointCloudModelStatus("Saved scene cleared.");
	}

	installRc2Bridge(){
		if(this.rc2BridgeInstalled){
			return;
		}

		const previousBridge = window.rc2Bridge || {};

		window.rc2Bridge = {
			...previousBridge,
			onModelReceived: model => {
				this.handleReceivedWifiModel(model);
			},
		};

		this.rc2BridgeInstalled = true;
	}

	async refreshWifiUploadStatus(){
		if(!this.pointCloudWifiStatus){
			return;
		}

		try{
			const response = await fetch("/api/status", {cache: "no-store"});

			if(!response.ok){
				throw new Error(`HTTP ${response.status}`);
			}

			const status = await response.json();
			const uploadUrl = status.uploadUrls && status.uploadUrls[0];

			if(uploadUrl){
				this.pointCloudWifiStatus.text(`上传地址：${uploadUrl}?name=model.pcd`);
			}else{
				this.pointCloudWifiStatus.text("未检测到局域网 IP；请确认平板已连接 WiFi。");
			}
		}catch(error){
			this.pointCloudWifiStatus.text("当前环境未开启 WiFi 上传服务。");
		}
	}

	async refreshWifiModels(options = {}){
		try{
			const response = await fetch("/api/models", {cache: "no-store"});

			if(!response.ok){
				throw new Error(`HTTP ${response.status}`);
			}

			const data = await response.json();
			const models = Array.isArray(data.models) ? data.models : [];
			let loaded = 0;
			let firstLoaded = null;

			for(const model of models){
				if(!model || !model.id || this.loadedWifiModelIds.has(model.id)){
					continue;
				}

				const pointcloud = await this.loadWifiModel(model, {
					focus: options.focus === true && loaded === 0,
				});
				firstLoaded = firstLoaded || pointcloud;
				loaded++;
			}

			if(loaded > 0){
				this.setPointCloudModelStatus(`已加载 ${loaded} 个 WiFi 接收模型`);
				if(options.focus === true && firstLoaded){
					this.focusPointCloudModel(firstLoaded);
				}
			}else if(!options.silent){
				this.setPointCloudModelStatus(models.length > 0 ? "没有新的 WiFi 模型" : "暂无 WiFi 接收模型");
			}
		}catch(error){
			if(!options.silent){
				this.setPointCloudModelStatus(`刷新 WiFi 模型失败：${error.message}`, true);
			}
		}
	}

	async handleReceivedWifiModel(model){
		if(!model || !model.id){
			this.refreshWifiModels({silent: true, focus: true});
			return;
		}

		try{
			await this.loadWifiModel(model, {focus: true});
			this.setPointCloudModelStatus(`已接收并加载：${model.name || model.id}`);
		}catch(error){
			console.error(error);
			this.setPointCloudModelStatus(`WiFi 模型加载失败：${error.message}`, true);
		}
	}

	async loadWifiModel(model, options = {}){
		if(this.loadedWifiModelIds.has(model.id)){
			return null;
		}

		const type = `${model.type || ""}`.toLowerCase();
		const modelName = model.name || `${model.id}.${type || "pcd"}`;
		const extension = type || (modelName.split(".").pop() || "pcd").toLowerCase();
		const storedName = extension === "las" ? "model.las" : (extension === "laz" ? "model.laz" : "model.pcd");
		const url = model.url || `/uploaded/${model.id}/${storedName}`;
		const name = model.name || `${model.id}.pcd`;
		const maxPoints = parseInt(this.pointCloudModelMaxPointsInput.val()) || getDefaultLasMaxPoints();
		this.setPointCloudModelStatus(`正在加载 WiFi 模型 ${name}...`);

		let pointcloud = null;

		if(extension === "las"){
			let response = await fetch(url);

			if(!response.ok){
				throw new Error(`HTTP ${response.status}`);
			}

			let buffer = await response.arrayBuffer();
			pointcloud = await LocalLasPointCloud.fromArrayBuffer(buffer, name, {
				maxPoints,
				colorIndex: this.viewer.scene.localPointclouds.length,
				onProgress: progress => {
					let percent = Math.round(progress * 100);
					this.setPointCloudModelStatus(`正在解析 WiFi 模型 ${name}: ${percent}%`);
				},
			});

			pointcloud.metadata.sourceURL = url;
			pointcloud.metadata.sourceType = "LAS";
			pointcloud.metadata.maxPoints = maxPoints;
			pointcloud.metadata.wifiModelId = model.id;
			pointcloud.metadata.wifiReceived = true;
			this.viewer.scene.addLocalPointCloud(pointcloud);

			if(options.focus === true){
				this.focusPointCloudModel(pointcloud);
			}

			this.renderPointCloudModelList();
			this.loadedWifiModelIds.add(model.id);
		}else if(extension === "pcd"){
			pointcloud = await this.importPcdPointCloudURL(url, name, {
				maxPoints,
				focus: options.focus === true,
				modelId: model.id,
				wifiReceived: true,
			});
		}else{
			throw new Error(`暂不支持 WiFi 加载 .${extension} 模型`);
		}

		pointcloud.metadata.fileSize = model.size || null;
		pointcloud.metadata.uploadedAt = model.uploadedAt || null;
		this.loadedWifiModelIds.add(model.id);
		return pointcloud;
	}

	async tryAutoRestoreSavedScene(){
		const data = getSavedScene();

		if(!data){
			return;
		}

		const fileItems = (data.localPointclouds || [])
			.filter(item => item.sourceMode === "fileHandle" && item.fileId);

		for(const item of fileItems){
			const handle = await getFileHandle(item.fileId);
			const preview = item.previewId ? await getPointCloudPreview(item.previewId) : null;

			if((!handle || !(await hasReadPermission(handle))) && !preview){
				this.setPointCloudModelStatus("Saved scene detected. Tap restore scene to grant access and restore.");
				return;
			}
		}

		return this.restoreSavedScene({promptForPermission: false});
	}

	init(){

		this.initAccordion();
		this.initAppearance();
		this.initToolbar();
		this.initScene();
		this.initNavigation();
		this.initFilters();
		this.initClippingTool();
		this.initSettings();
		
		$('#potree_version_number').html(Potree.version.major + "." + Potree.version.minor + Potree.version.suffix);
        this.initGroundStationLayout();
	}

		


    initGroundStationLayout(){
        if(!/\/viewer\.html$/.test(location.pathname) || document.getElementById('gs_workspace')) return;
        const root=document.getElementById('sidebar_root'); root.classList.add('gs-layout');
        const workspace=document.createElement('div');workspace.id='gs_workspace';
        workspace.innerHTML=`<header class="gs-header"><div class="gs-eyebrow">巡检任务工作台</div><h1>无人机智能地面站</h1><div class="gs-quick"><button id="gs_fit" type="button">全景观察</button><button id="gs_save" type="button">保存任务</button></div></header><nav class="gs-tabs" role="tablist" aria-label="工作模块"><button id="gs_tab_model" role="tab" aria-controls="gs_model" data-gs-tab="model">模型</button><button id="gs_tab_route" role="tab" aria-controls="gs_route" data-gs-tab="route">航线</button><button id="gs_tab_detection" role="tab" aria-controls="gs_detection" data-gs-tab="detection">检测</button><button id="gs_tab_advanced" role="tab" aria-controls="gs_advanced" data-gs-tab="advanced">更多</button></nav><section id="gs_model" role="tabpanel" aria-labelledby="gs_tab_model" class="gs-panel"><div class="gs-intro"><h2>模型与场景</h2><p>导入模型，保存场景，继续上次任务。</p></div></section><section id="gs_route" role="tabpanel" aria-labelledby="gs_tab_route" class="gs-panel" hidden><div class="gs-intro"><h2>航线规划</h2><p>设置航点 → 生成区域航线 → 分配多机任务</p></div></section><section id="gs_detection" role="tabpanel" aria-labelledby="gs_tab_detection" class="gs-panel" hidden><div class="gs-intro"><h2>检测与报告</h2><p>导入巡检照片，查看检测结果与报告。</p></div><div class="gs-detection-steps"><div><b>01</b><span>选择巡检照片</span></div><div><b>02</b><span>本地检测与进度</span></div><div><b>03</b><span>结果与统计报告</span></div></div></section><section id="gs_advanced" role="tabpanel" aria-labelledby="gs_tab_advanced" class="gs-panel" hidden><div class="gs-intro"><h2>视图与辅助工具</h2><p>测量、裁剪、显示参数与软件信息。</p></div></section>`;
        root.prepend(workspace);
        const model=workspace.querySelector('#gs_model'),route=workspace.querySelector('#gs_route'),detection=workspace.querySelector('#gs_detection'),advanced=workspace.querySelector('#gs_advanced');
        const addGroup=(target,title,open=true)=>{
            const group=document.createElement('details');group.className='gs-group';group.open=open;
            const summary=document.createElement('summary');summary.textContent=title;
            const body=document.createElement('div');body.className='gs-group-body';group.append(summary,body);target.append(group);return body;
        };
        const manager=document.getElementById('pointcloud_model_manager');model.append(manager);
        manager.querySelector('#pointcloud_model_pick_file').textContent='导入 LAS / PCD 模型';
        manager.querySelector('#pointcloud_model_max_points').setAttribute('aria-label','预览点数上限');
        const url=document.getElementById('pointcloud_model_url').parentElement;
        const urlGroup=addGroup(model,'通过链接导入模型',false);urlGroup.append(url);
        const clear=document.getElementById('pointcloud_scene_clear');clear.classList.add('gs-danger');
        const maintenance=addGroup(model,'保存管理与高级导入',false);
        maintenance.append(clear);
        const maxPoints=document.getElementById('pointcloud_model_max_points');
        const maxLabel=document.createElement('label');maxLabel.textContent='预览点数上限';maxLabel.append(maxPoints);maintenance.append(maxLabel);
        const wifi=document.getElementById('pointcloud_wifi_refresh').parentElement;maintenance.append(wifi);
        const nav=addGroup(model,'观察与导航',false);nav.append(document.getElementById('navigation'));
        const manual=addGroup(route,'01  航点编辑',true);
        manual.append(document.getElementById('drone_waypoint_mode').parentElement);
        manual.append(document.getElementById('drone_waypoint_select').parentElement);
        const waypointActions=document.createElement('div');waypointActions.className='gs-action-row';manual.append(waypointActions);
        for(const [title,label] of [['Undo last waypoint','撤销末点'],['Clear drone waypoints','清空航点']]){
            const icon=document.querySelector(`#tools img[title="${title}"]`);
            if(!icon) continue;
            const button=document.createElement('button');button.type='button';button.className=title.startsWith('Clear')?'gs-danger':'';icon.removeAttribute('title');
            const span=document.createElement('span');span.textContent=label;button.append(icon,span);
            button.onclick=e=>{if(e.target!==icon) $(icon).trigger('click');};waypointActions.append(button);
        }
        const oldPoint=document.querySelector('#tools img[title="Drone waypoint"]');if(oldPoint) oldPoint.style.display='none';
        const geometry=addGroup(route,'02  区域自动航线',false);geometry.append(document.getElementById('drone_geometry_route_type').parentElement);
        const operations=document.getElementById('uav_planner_mode').parentElement;
        const inspectButton=document.getElementById('open_crack_detection');inspectButton.textContent='进入照片检测与报告';inspectButton.classList.add('gs-primary');detection.append(inspectButton);
        const multi=addGroup(route,'03  多机任务分配',false);multi.append(operations);
        const params=addGroup(route,'航点显示与距离设置',false);
        for(const id of ['sldDroneOffset','sldDroneMarkerScale','drone_temp_zoom_enabled']){
            const element=document.getElementById(id);if(element) params.append(element.closest('#tools > div'));
        }
        document.getElementById('drone_waypoint_toggle').classList.add('gs-primary');
        document.getElementById('drone_geometry_generate').classList.add('gs-primary');document.getElementById('uav_plan').classList.add('gs-primary');
        advanced.append(document.getElementById('potree_menu'));
        const credits=document.getElementById('sidebar_header');advanced.append(credits);
        document.getElementById('gs_fit').onclick=()=>this.viewer.fitToScreen();
        document.getElementById('gs_save').onclick=()=>document.getElementById('pointcloud_scene_save').click();
        const activate=name=>{
            for(const tab of workspace.querySelectorAll('[data-gs-tab]')){
                const selected=tab.dataset.gsTab===name;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
                document.getElementById('gs_'+tab.dataset.gsTab).hidden=!selected;
            }
        };
        for(const tab of workspace.querySelectorAll('[data-gs-tab]')){
            tab.onclick=()=>activate(tab.dataset.gsTab);
            tab.onkeydown=e=>{if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;e.preventDefault();const tabs=[...workspace.querySelectorAll('[data-gs-tab]')];const index=e.key==='Home'?0:e.key==='End'?tabs.length-1:(tabs.indexOf(tab)+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;activate(tabs[index].dataset.gsTab);tabs[index].focus();};
        }
        activate('model');
    }

	initToolbar(){

		// ANGLE
		let elToolbar = $('#tools');
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/angle.png',
			'[title]tt.angle_measurement',
			() => {
				$('#menu_measurements').next().slideDown();
				let measurement = this.measuringTool.startInsertion({
					showDistances: false,
					showAngles: true,
					showArea: false,
					closed: true,
					maxMarkers: 3,
					name: 'Angle'});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === measurement.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// POINT
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/point.svg',
			'[title]tt.point_measurement',
			() => {
				$('#menu_measurements').next().slideDown();
				let measurement = this.measuringTool.startInsertion({
					showDistances: false,
					showAngles: false,
					showCoordinates: true,
					showArea: false,
					closed: true,
					maxMarkers: 1,
					name: 'Point'});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === measurement.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// DISTANCE
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/distance.svg',
			'[title]tt.distance_measurement',
			() => {
				$('#menu_measurements').next().slideDown();
				let measurement = this.measuringTool.startInsertion({
					showDistances: true,
					showArea: false,
					closed: false,
					name: 'Distance'});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === measurement.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// HEIGHT
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/height.svg',
			'[title]tt.height_measurement',
			() => {
				$('#menu_measurements').next().slideDown();
				let measurement = this.measuringTool.startInsertion({
					showDistances: false,
					showHeight: true,
					showArea: false,
					closed: false,
					maxMarkers: 2,
					name: 'Height'});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === measurement.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// CIRCLE
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/circle.svg',
			'[title]tt.circle_measurement',
			() => {
				$('#menu_measurements').next().slideDown();
				let measurement = this.measuringTool.startInsertion({
					showDistances: false,
					showHeight: false,
					showArea: false,
					showCircle: true,
					showEdges: false,
					closed: false,
					maxMarkers: 3,
					name: 'Circle'});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === measurement.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// AZIMUTH
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/azimuth.svg',
			'Azimuth',
			() => {
				$('#menu_measurements').next().slideDown();
				let measurement = this.measuringTool.startInsertion({
					showDistances: false,
					showHeight: false,
					showArea: false,
					showCircle: false,
					showEdges: false,
					showAzimuth: true,
					closed: false,
					maxMarkers: 2,
					name: 'Azimuth'});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === measurement.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// AREA
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/area.svg',
			'[title]tt.area_measurement',
			() => {
				$('#menu_measurements').next().slideDown();
				let measurement = this.measuringTool.startInsertion({
					showDistances: true,
					showArea: true,
					closed: true,
					name: 'Area'});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === measurement.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// VOLUME
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/volume.svg',
			'[title]tt.volume_measurement',
			() => {
				let volume = this.volumeTool.startInsertion(); 

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === volume.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// PROFILE
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/profile.svg',
			'[title]tt.height_profile',
			() => {
				$('#menu_measurements').next().slideDown(); ;
				let profile = this.profileTool.startInsertion();

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === profile.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// ANNOTATION
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/annotation.svg',
			'[title]tt.annotation',
			() => {
				$('#menu_measurements').next().slideDown(); ;
				let annotation = this.viewer.annotationTool.startInsertion();

				let annotationsRoot = $("#jstree_scene").jstree().get_json("annotations");
				let jsonNode = annotationsRoot.children.find(child => child.data.uuid === annotation.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// DRONE WAYPOINT
		let elDroneWaypoint = this.createToolIcon(
			Potree.resourcePath + '/icons/target.svg',
			'Drone waypoint',
			() => {
				this.droneWaypointTool.toggleWaypointMode();
			}
		);
		elDroneWaypoint.attr("title", "Drone waypoint");
		elToolbar.append(elDroneWaypoint);

		const updateDroneWaypointButton = () => {
			const active = this.droneWaypointTool.isWaypointModeActive();
			const color = this.droneWaypointTool.insertionMode === "surface" ? "#b35cff" : "#4cc9f0";
			elDroneWaypoint.toggleClass("ui-state-active", active);
			elDroneWaypoint.css("outline", active ? `2px solid ${color}` : "");
		};

		this.droneWaypointTool.addEventListener("insertion_started", updateDroneWaypointButton);
		this.droneWaypointTool.addEventListener("insertion_finished", updateDroneWaypointButton);
		this.droneWaypointTool.addEventListener("surface_scan_started", updateDroneWaypointButton);
		this.droneWaypointTool.addEventListener("surface_scan_finished", updateDroneWaypointButton);
		this.droneWaypointTool.addEventListener("insertion_mode_changed", updateDroneWaypointButton);
		updateDroneWaypointButton();

		let elUndoDroneWaypoint = this.createToolIcon(
			Potree.resourcePath + '/icons/arrow_ccw.svg',
			'Undo last waypoint',
			() => {
				this.droneWaypointTool.removeLastWaypoint();
			}
		);
		elUndoDroneWaypoint.attr("title", "Undo last waypoint");
		elToolbar.append(elUndoDroneWaypoint);

		let elClearDroneWaypoints = this.createToolIcon(
			Potree.resourcePath + '/icons/remove.svg',
			'Clear drone waypoints',
			() => {
				this.droneWaypointTool.clear();
			}
		);
		elClearDroneWaypoints.attr("title", "Clear drone waypoints");
		elToolbar.append(elClearDroneWaypoints);

		{
			let elDroneMode = $(`
				<div style="margin-top: 8px; max-width: 220px; display: grid; grid-template-columns: 1fr; gap: 6px;">
					<label style="font-size: 12px;">打点方式</label>
					<select id="drone_waypoint_mode">
						<option value="normal">普通打点</option>
						<option value="surface">精细面点</option>
					</select>
					<button id="drone_waypoint_toggle" type="button">开始打点</button>
					<div id="drone_surface_controls" style="display: none; grid-template-columns: 1fr 1fr; gap: 6px;">
						<button id="drone_surface_confirm" type="button">确认区域</button>
						<button id="drone_surface_flip" type="button">反向航点</button>
						<button id="drone_surface_undo" type="button">撤销观测点</button>
						<button id="drone_surface_clear" type="button">清空观测点</button>
					</div>
				</div>
			`);

			elToolbar.append(elDroneMode);

			this.droneWaypointModeSelect = elDroneMode.find("#drone_waypoint_mode");
			const btnDroneWaypointToggle = elDroneMode.find("#drone_waypoint_toggle");
			const elSurfaceControls = elDroneMode.find("#drone_surface_controls");

			const renderDroneMode = () => {
				const mode = this.droneWaypointTool.insertionMode || "normal";
				const active = this.droneWaypointTool.isWaypointModeActive();
				this.droneWaypointModeSelect.val(mode);
				elSurfaceControls.css("display", mode === "surface" ? "grid" : "none");
				btnDroneWaypointToggle.text(active ? "结束打点" : "开始打点");
			};

			this.droneWaypointModeSelect.on("change", () => {
				this.droneWaypointTool.setInsertionMode(this.droneWaypointModeSelect.val());
				if(!this.droneWaypointTool.isWaypointModeActive()){
					this.droneWaypointTool.startWaypointMode();
				}
			});

			btnDroneWaypointToggle.on("click", () => {
				this.droneWaypointTool.toggleWaypointMode();
			});

			elDroneMode.find("#drone_surface_confirm").on("click", () => {
				this.droneWaypointTool.confirmSurfaceScanGroup();
			});

			elDroneMode.find("#drone_surface_flip").on("click", () => {
				this.droneWaypointTool.flipSurfaceConstrainedWaypoint();
			});

			elDroneMode.find("#drone_surface_undo").on("click", () => {
				this.droneWaypointTool.removeLastSurfaceScanSample();
			});

			elDroneMode.find("#drone_surface_clear").on("click", () => {
				this.droneWaypointTool.clearSurfaceScanObservations();
			});

			this.droneWaypointTool.addEventListener("insertion_mode_changed", renderDroneMode);
			this.droneWaypointTool.addEventListener("surface_scan_started", renderDroneMode);
			this.droneWaypointTool.addEventListener("surface_scan_finished", renderDroneMode);
			this.droneWaypointTool.addEventListener("insertion_started", renderDroneMode);
			this.droneWaypointTool.addEventListener("insertion_finished", renderDroneMode);
			renderDroneMode();
		}

		{
			let elDroneGeometryRoute = $(`
				<div style="margin-top: 10px; max-width: 220px; display: grid; grid-template-columns: 1fr; gap: 6px;">
					<label style="font-size: 12px;">全局几何航线</label>
					<select id="drone_geometry_route_type">
						<option value="box">长方体</option>
						<option value="cylinder">圆柱体</option>
					</select>
					<button id="drone_geometry_select" type="button">确认并选择范围</button>
					<button id="drone_geometry_transform" type="button">显示移动 / 旋转轴</button>
					<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
						<button id="drone_geometry_undo" type="button">撤销选点</button>
						<button id="drone_geometry_clear" type="button">清除范围</button>
					</div>
					<span>航线间距: <span id="lblDroneGeometrySpacing"></span> m</span>
					<div id="sldDroneGeometrySpacing"></div>
					<button id="drone_geometry_generate" type="button">生成全局航线</button>
					<div id="drone_geometry_status" style="min-height: 32px; font-size: 11px; line-height: 1.45; color: #a8b3c7;"></div>
				</div>
			`);

			elToolbar.append(elDroneGeometryRoute);

			let slDroneGeometrySpacing = elDroneGeometryRoute.find("#sldDroneGeometrySpacing");
			let lblDroneGeometrySpacing = elDroneGeometryRoute.find("#lblDroneGeometrySpacing");
			let slDroneGeometryType = elDroneGeometryRoute.find("#drone_geometry_route_type");
			let elDroneGeometryStatus = elDroneGeometryRoute.find("#drone_geometry_status");
			let btnDroneGeometrySelect = elDroneGeometryRoute.find("#drone_geometry_select");
			let btnDroneGeometryTransform = elDroneGeometryRoute.find("#drone_geometry_transform");
			let btnDroneGeometryUndo = elDroneGeometryRoute.find("#drone_geometry_undo");
			let btnDroneGeometryClear = elDroneGeometryRoute.find("#drone_geometry_clear");
			let btnDroneGeometryGenerate = elDroneGeometryRoute.find("#drone_geometry_generate");
			const renderDroneGeometryTransformButton = () => {
				const selected = this.droneWaypointTool.isGeometryTransformSelected();
				btnDroneGeometryTransform.text(selected ? "隐藏移动 / 旋转轴" : "显示移动 / 旋转轴");
				btnDroneGeometryTransform.toggleClass("ui-state-active", selected);
			};

			slDroneGeometryType.on("change", () => {
				this.droneWaypointTool.setGeometryRouteType(slDroneGeometryType.val());
			});

			btnDroneGeometrySelect.on("click", () => {
				this.droneWaypointTool.startGeometryRouteSelection();
			});

			btnDroneGeometryTransform.on("click", () => {
				this.droneWaypointTool.toggleGeometryTransform();
				renderDroneGeometryTransformButton();
			});

			this.viewer.inputHandler.addEventListener("selection_changed", renderDroneGeometryTransformButton);

			btnDroneGeometryUndo.on("click", () => {
				this.droneWaypointTool.removeLastGeometrySelectionPoint();
			});

			btnDroneGeometryClear.on("click", () => {
				this.droneWaypointTool.clearGeometryRouteSelection();
			});

			slDroneGeometrySpacing.slider({
				value: this.droneWaypointTool.geometryRouteSpacing,
				min: 0.5,
				max: 50,
				step: 0.5,
				slide: (event, ui) => {
					this.droneWaypointTool.setGeometryRouteSpacing(ui.value);
				}
			});
			this.enableTouchSlider(slDroneGeometrySpacing);

			btnDroneGeometryGenerate.on("click", () => {
				this.droneWaypointTool.generateGlobalGeometryRoute();
			});

			const renderDroneGeometryConfig = () => {
				slDroneGeometryType.val(this.droneWaypointTool.geometryRouteType);
				lblDroneGeometrySpacing.html(this.droneWaypointTool.geometryRouteSpacing.toFixed(1));
				slDroneGeometrySpacing.slider({value: this.droneWaypointTool.geometryRouteSpacing});
			};

			const renderDroneGeometryStatus = event => {
				const state = this.droneWaypointTool.getGeometrySelectionState();
				btnDroneGeometrySelect.text(state.active ? "重新选择范围" : (state.ready ? "重新选择范围" : "确认并选择范围"));
				btnDroneGeometryUndo.prop("disabled", state.pointCount === 0);
				btnDroneGeometryClear.prop("disabled", state.pointCount === 0 && !state.ready);
				btnDroneGeometryTransform.prop("disabled", !state.ready);
				renderDroneGeometryTransformButton();
				btnDroneGeometryGenerate.prop("disabled", !state.ready);

				if(event && event.type === "geometry_route_failed"){
					elDroneGeometryStatus.text(event.reason === "selection_required" ? "请先完成几何范围选点" : "生成失败，请检查范围尺寸和参数");
					return;
				}

				if(state.active){
					elDroneGeometryStatus.text(`${state.instruction}（${state.pointCount}/${state.requiredPointCount}）`);
					return;
				}

				const summary = this.droneWaypointTool.lastGeometryRouteSummary;

				if(summary && state.ready && summary.type === state.geometryType){
					const truncatedText = summary.truncated ? " / 已截断" : "";
					elDroneGeometryStatus.text(`${summary.label} ${summary.orbitCount}圈 / ${summary.topRowCount}条 / ${summary.waypointCount}点${truncatedText}`);
					return;
				}

				if(state.ready){
					elDroneGeometryStatus.text(`范围已确认（${state.pointCount}/${state.requiredPointCount}），可以生成全局航线`);
					return;
				}

				if(state.pointCount > 0){
					elDroneGeometryStatus.text(`选点已暂停（${state.pointCount}/${state.requiredPointCount}），点击确认继续选择`);
					return;
				}

				const guide = state.geometryType === "cylinder"
					? "确认后依次选择底面中心、半径点和高度点"
					: "确认后依次选择底面四点和一个高度点";
				elDroneGeometryStatus.text(guide);
			};

			this.droneWaypointTool.addEventListener("geometry_route_config_changed", renderDroneGeometryConfig);
			this.droneWaypointTool.addEventListener("geometry_route_generated", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_route_failed", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_route_cleared", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_selection_started", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_selection_changed", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_selection_finished", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_selection_ready", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_selection_cleared", renderDroneGeometryStatus);
			this.droneWaypointTool.addEventListener("geometry_selection_transformed", renderDroneGeometryStatus);
			renderDroneGeometryConfig();
			renderDroneGeometryStatus();
		}

		{
			let elOperations = $(`
				<div style="margin-top: 14px; max-width: 220px; display: grid; grid-template-columns: 1fr; gap: 6px; padding-top: 10px; border-top: 1px solid #3b4654;">
					<label style="font-size: 12px;">多机协同规划</label>
					<select id="uav_planner_mode"><option value="offline">平板离线规划</option><option value="server">电脑完整算法服务</option></select>
					<input id="operations_service_url" type="url" placeholder="算法服务地址，例如 http://192.168.1.2:1234" style="min-width: 0;">
					<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
						<label style="font-size: 11px;">无人机数量<input id="uav_count" type="number" min="1" max="12" value="2" style="width: 100%;"></label>
						<label style="font-size: 11px;">速度 m/s<input id="uav_speed" type="number" min="0.1" step="0.5" value="5" style="width: 100%;"></label>
						<label style="font-size: 11px;">续航 min<input id="uav_endurance" type="number" min="1" step="1" value="30" style="width: 100%;"></label>
						<label style="font-size: 11px;">网格 m<input id="uav_grid" type="number" min="0.2" step="0.5" value="5" style="width: 100%;"></label>
					</div>
					<div style="font-size:11px;color:#b8d7ff">默认起点位于任务航点附近，非真实起飞基地。</div>
                    <button id="uav_plan" type="button">按当前航点分配多机任务</button>
                    <div id="uav_route_legend" style="display:grid;gap:5px"></div>
					<button id="uav_clear_routes" type="button">清除多机路线显示</button>
					<div id="uav_plan_status" style="min-height: 34px; font-size: 11px; line-height: 1.45; color: #a8b3c7;"></div>
					<button id="open_crack_detection" type="button" style="margin-top: 6px;">打开桥梁裂缝检测模块</button>
				</div>
			`);

			elToolbar.append(elOperations);
			const serviceInput = elOperations.find("#operations_service_url");
			const plannerMode = elOperations.find("#uav_planner_mode");
			const status = elOperations.find("#uav_plan_status");
			const planButton = elOperations.find("#uav_plan");
			const routeColors = [0xff381f, 0x00ffff, 0xffed00, 0xff40ff, 0x54ff36, 0xff9000, 0xa8a0ff, 0xffffff, 0xffa2cd, 0x0095ff, 0xacec00, 0xcb8050];
            this.viewer.addEventListener("update", () => {
                const size = this.viewer.renderer.getSize(new THREE.Vector2());
                if(this.droneCooperationRouteGroup) this.droneCooperationRouteGroup.traverse(object => {
                    if(object.material && object.material.isLineMaterial) object.material.resolution.copy(size);
                });
            });
			serviceInput.val(localStorage.getItem("rc2OperationsServiceUrl") || window.location.origin);
			const renderPlannerMode = () => serviceInput.toggle(plannerMode.val() === "server");
			plannerMode.on("change", renderPlannerMode);
			renderPlannerMode();

			const operationsBaseUrl = () => {
				const value = String(serviceInput.val() || "").trim().replace(/\/$/, "");
				if(value){
					localStorage.setItem("rc2OperationsServiceUrl", value);
				}
				return value;
			};

			const clearCooperationRoutes = () => {
                elOperations.find("#uav_route_legend").empty();
                this.droneWaypointTool.cooperationRoutesVisible = false;
                for(const segment of this.droneWaypointTool.pathSegments) segment.visible = true;
                if(!this.droneCooperationRouteGroup){
					return;
				}
				this.droneCooperationRouteGroup.traverse(object => {
					if(object.geometry){
						object.geometry.dispose();
					}
					if(object.material){
						object.material.dispose();
					}
				});
				this.droneWaypointTool.scene.remove(this.droneCooperationRouteGroup);
				this.droneCooperationRouteGroup = null;
			};

			const renderCooperationRoutes = plan => {
				clearCooperationRoutes();
				const group = new THREE.Group();
				group.name = "Multi-UAV cooperation routes";
				for(let index = 0; index < plan.routes.length; index++){
					const route = plan.routes[index];
					if(!route.points_m || route.points_m.length < 2){
						continue;
					}
                    const color = routeColors[index % routeColors.length];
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
                    elOperations.find("#uav_route_legend").append(row);
				}
				this.droneCooperationRouteGroup = group;
                this.droneWaypointTool.scene.add(group);
                this.droneWaypointTool.cooperationRoutesVisible = true;
                for(const segment of this.droneWaypointTool.pathSegments) segment.visible = false;
                this.viewer.lastCooperationPlan = plan;
			};

			const buildCooperationMission = () => {
				const points = this.droneWaypointTool.waypoints.map(waypoint => waypoint.waypointPosition.toArray());
				if(points.length === 0){
					throw new Error("请先生成或添加航点");
				}
				const grid = Math.max(0.2, Number(elOperations.find("#uav_grid").val()) || 5);
				const droneCount = Math.max(1, Math.min(12, Math.round(Number(elOperations.find("#uav_count").val()) || 2)));
				const speed = Math.max(0.1, Number(elOperations.find("#uav_speed").val()) || 5);
				const enduranceSeconds = Math.max(60, Number(elOperations.find("#uav_endurance").val()) * 60 || 1800);
				const pointBox = new THREE.Box3();
				for(const point of points){
					pointBox.expandByPoint(new THREE.Vector3(...point));
				}

				const margin = Math.max(grid * 2, 10);
				const mapMin = pointBox.min.toArray().map(value => Math.floor((value - margin) / grid) * grid);
				const mapMax = pointBox.max.toArray().map(value => Math.ceil((value + margin) / grid) * grid);
                const starts = chooseTaskStarts(points, droneCount);
				const drones = Array.from({length: droneCount}, (_item, index) => ({
					id: `UAV${index + 1}`,
					start_m: starts[index],
					available_flight_seconds: enduranceSeconds,
					reserve_seconds: Math.min(120, enduranceSeconds * 0.1),
					cruise_speed_mps: speed,
					inspection_speed_mps: Math.max(0.1, speed * 0.6),
				}));
				return {
					schema_version: "1.0", name: "potree_waypoint_cooperation", coordinate_frame: "local_xyz_m", drone_count: droneCount,
					drones,
					tasks: points.map((position, index) => ({id: `WP${index + 1}`, position_m: position, dwell_seconds: 1})),
					environment: {map_min_m: mapMin, map_max_m: mapMax, obstacles: []},
					planning: {distance_strategy: "hybrid", astar_threshold_m: 600, grid_resolution_m: grid, solver_time_limit_seconds: 20, seed: 20260918},
					safety: {uav_radius_m: 0.5, obstacle_margin_m: 0, minimum_separation_m: 3, collision_sample_step_m: Math.max(0.2, grid / 2), maximum_departure_delay_seconds: 600},
					online: {planning_update_hz: 2, prediction_horizon_s: 10, sensor_range_m: 100, obstacles: []},
				};
			};

			planButton.on("click", async () => {
				planButton.prop("disabled", true);
				status.css("color", "#f4c96b").text("正在进行任务分配、A* 航段计算和冲突调度……");
				try{
					const mission = buildCooperationMission();
					let plan;
					if(plannerMode.val() === "offline"){
						plan = planMissionOffline(mission);
					}else{
						const baseUrl = operationsBaseUrl();
						if(!baseUrl){
							throw new Error("请填写算法服务地址");
						}
						const response = await fetch(`${baseUrl}/api/uav/plan`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({mission})});
						const result = await response.json();
						if(!response.ok){
							throw new Error(result.error || "多机规划失败");
						}
						plan = result.plan;
					}
					renderCooperationRoutes(plan);
					const routeSummary = plan.routes.map(route => `${route.drone_id}:${route.task_ids.length}点/${route.distance_m.toFixed(1)}m`).join("；");
					const sourceLabel = plannerMode.val() === "offline" ? "平板离线" : "电脑完整算法";
					status.css("color", "#72d5a5").text(`${sourceLabel}规划完成，总时长 ${plan.makespan_after_scheduling_s.toFixed(1)}s。${routeSummary}`);
				}catch(error){
					status.css("color", "#ff8190").text(error.message);
				}finally{
					planButton.prop("disabled", false);
				}
			});

			elOperations.find("#uav_clear_routes").on("click", () => {
				clearCooperationRoutes();
				status.text("已清除多机路线显示，原始航点保留。");
			});

            elOperations.find("#open_crack_detection").on("click", async event => {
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
                        window.rc2CloseDetection = () => { panel.style.display = "none"; this.viewer.renderingSuspended = false; };
                    }
                    this.viewer.renderingSuspended = true;
                    panel.style.display = "flex";
                }catch(error){
                    this.setPointCloudModelStatus(`保存失败，暂未离开点云：${error.message}`, true);
                }finally{ button.prop("disabled", false); }
            });
		}

		{
			let elDroneOffset = $(`
				<div style="margin-top: 8px; max-width: 220px">
					<span>UAV offset: <span id="lblDroneOffset"></span> m</span>
					<div id="sldDroneOffset"></div>
				</div>
			`);

			elToolbar.append(elDroneOffset);

			let sldDroneOffset = elDroneOffset.find("#sldDroneOffset");
			let lblDroneOffset = elDroneOffset.find("#lblDroneOffset");

			sldDroneOffset.slider({
				value: this.droneWaypointTool.offsetDistance,
				min: 1,
				max: 20,
				step: 0.5,
				slide: (event, ui) => {
					this.droneWaypointTool.setOffsetDistance(ui.value);
				}
			});
			this.enableTouchSlider(sldDroneOffset);

			let updateDroneOffset = () => {
				lblDroneOffset.html(this.droneWaypointTool.offsetDistance.toFixed(1));
				sldDroneOffset.slider({value: this.droneWaypointTool.offsetDistance});
			};

			this.droneWaypointTool.addEventListener("offset_changed", updateDroneOffset);
			updateDroneOffset();
		}

		{
			let elDroneMarkerScale = $(`
				<div style="margin-top: 8px; max-width: 220px">
					<span>航点标记大小: <span id="lblDroneMarkerScale"></span>%</span>
					<div id="sldDroneMarkerScale"></div>
				</div>
			`);

			elToolbar.append(elDroneMarkerScale);

			let sldDroneMarkerScale = elDroneMarkerScale.find("#sldDroneMarkerScale");
			let lblDroneMarkerScale = elDroneMarkerScale.find("#lblDroneMarkerScale");

			sldDroneMarkerScale.slider({
				value: Math.round(this.droneWaypointTool.markerScaleFactor * 100),
				min: 25,
				max: 200,
				step: 1,
				slide: (event, ui) => {
					this.droneWaypointTool.setMarkerScaleFactor(ui.value / 100);
				}
			});
			this.enableTouchSlider(sldDroneMarkerScale);

			let updateDroneMarkerScale = () => {
				lblDroneMarkerScale.html(Math.round(this.droneWaypointTool.markerScaleFactor * 100));
				sldDroneMarkerScale.slider({value: Math.round(this.droneWaypointTool.markerScaleFactor * 100)});
			};

			this.droneWaypointTool.addEventListener("marker_scale_changed", updateDroneMarkerScale);
			updateDroneMarkerScale();
		}

		{
			let elDroneTempZoom = $(`
				<div style="margin-top: 8px; max-width: 220px; display: grid; grid-template-columns: 1fr; gap: 6px;">
					<label style="font-size: 12px;">
						<input id="drone_temp_zoom_enabled" type="checkbox" />
						临时放大
					</label>
					<span>放大倍数: <span id="lblDroneTempZoomFactor"></span>x</span>
					<div id="sldDroneTempZoomFactor"></div>
					<div style="font-size: 11px; color: #a8b3c7;">确认生成航点后自动关闭</div>
				</div>
			`);

			elToolbar.append(elDroneTempZoom);

			let chkDroneTempZoom = elDroneTempZoom.find("#drone_temp_zoom_enabled");
			let sldDroneTempZoom = elDroneTempZoom.find("#sldDroneTempZoomFactor");
			let lblDroneTempZoom = elDroneTempZoom.find("#lblDroneTempZoomFactor");

			chkDroneTempZoom.on("change", () => {
				this.droneWaypointTool.setTemporaryPointZoomEnabled(chkDroneTempZoom.prop("checked"));
			});

			sldDroneTempZoom.slider({
				value: Math.round(this.droneWaypointTool.temporaryPointZoomFactor * 10),
				min: 10,
				max: 50,
				step: 1,
				slide: (event, ui) => {
					this.droneWaypointTool.setTemporaryPointZoomFactor(ui.value / 10);
				}
			});
			this.enableTouchSlider(sldDroneTempZoom);

			let updateDroneTempZoom = () => {
				chkDroneTempZoom.prop("checked", this.droneWaypointTool.temporaryPointZoomEnabled === true);
				lblDroneTempZoom.html(this.droneWaypointTool.temporaryPointZoomFactor.toFixed(1));
				sldDroneTempZoom.slider({value: Math.round(this.droneWaypointTool.temporaryPointZoomFactor * 10)});
			};

			this.droneWaypointTool.addEventListener("temporary_point_zoom_changed", updateDroneTempZoom);
			updateDroneTempZoom();
		}

		{
			let elDroneAction = $(`
				<div style="margin-top: 10px; max-width: 220px; display: grid; grid-template-columns: 1fr; gap: 6px;">
					<label style="font-size: 12px;">当前航点</label>
					<select id="drone_waypoint_select"></select>
					<label style="font-size: 12px;">航点动作</label>
					<select id="drone_waypoint_action">
						<option value="pass">通过</option>
						<option value="hover">悬停</option>
						<option value="hover_rotate">悬停旋转</option>
					</select>
				</div>
			`);

			elToolbar.append(elDroneAction);

			this.droneWaypointSelect = elDroneAction.find("#drone_waypoint_select");
			this.droneWaypointActionSelect = elDroneAction.find("#drone_waypoint_action");

			const renderDroneWaypointOptions = () => {
				const tool = this.droneWaypointTool;
				const selectedWaypoint = tool.selectedWaypoint;

				this.droneWaypointSelect.empty();

				if(tool.waypoints.length === 0){
					this.droneWaypointSelect.append($("<option>").attr("value", "").text("暂无航点"));
					this.droneWaypointSelect.prop("disabled", true);
					this.droneWaypointActionSelect.prop("disabled", true);
					this.droneWaypointActionSelect.val("pass");
					return;
				}

				this.droneWaypointSelect.prop("disabled", false);
				this.droneWaypointActionSelect.prop("disabled", false);

				for(let i = 0; i < tool.waypoints.length; i++){
					const waypoint = tool.waypoints[i];
					this.droneWaypointSelect.append(
						$("<option>")
							.attr("value", i)
							.text(`WP ${i + 1}`)
					);
				}

				const selectedIndex = Math.max(0, tool.waypoints.indexOf(selectedWaypoint));
				const waypoint = tool.waypoints[selectedIndex];
				this.droneWaypointSelect.val(`${selectedIndex}`);
				this.droneWaypointActionSelect.val((waypoint && waypoint.action) || "pass");
			};

			this.droneWaypointSelect.on("change", () => {
				const index = parseInt(this.droneWaypointSelect.val());
				const waypoint = this.droneWaypointTool.waypoints[index] || null;
				this.droneWaypointTool.selectWaypoint(waypoint);
			});

			this.droneWaypointActionSelect.on("change", () => {
				const waypoint = this.droneWaypointTool.selectedWaypoint;

				if(!waypoint){
					return;
				}

				this.droneWaypointTool.setWaypointAction(waypoint, this.droneWaypointActionSelect.val());
			});

			this.droneWaypointTool.addEventListener("waypoint_added", renderDroneWaypointOptions);
			this.droneWaypointTool.addEventListener("waypoint_removed", renderDroneWaypointOptions);
			this.droneWaypointTool.addEventListener("waypoints_cleared", renderDroneWaypointOptions);
			this.droneWaypointTool.addEventListener("waypoint_selected", renderDroneWaypointOptions);
			this.droneWaypointTool.addEventListener("waypoint_action_changed", renderDroneWaypointOptions);
			renderDroneWaypointOptions();
		}

		// REMOVE ALL
		elToolbar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/reset_tools.svg',
			'[title]tt.remove_all_measurement',
			() => {
				this.viewer.scene.removeAllMeasurements();
			}
		));


		{ // SHOW / HIDE Measurements
			let elShow = $("#measurement_options_show");
			elShow.selectgroup({title: "显示/隐藏标签"});

			elShow.find("input").click( (e) => {
				const show = e.target.value === "SHOW";
				this.measuringTool.showLabels = show;
			});

			let currentShow = this.measuringTool.showLabels ? "SHOW" : "HIDE";
			elShow.find(`input[value=${currentShow}]`).trigger("click");
		}
	}

	initScene(){

		let elScene = $("#menu_scene");
		let elObjects = elScene.next().find("#scene_objects");
		let elProperties = elScene.next().find("#scene_object_properties");
		

		{
			let elExport = elScene.next().find("#scene_export");

			let geoJSONIcon = `${Potree.resourcePath}/icons/file_geojson.svg`;
			let dxfIcon = `${Potree.resourcePath}/icons/file_dxf.svg`;
			let potreeIcon = `${Potree.resourcePath}/icons/file_potree.svg`;

			elExport.append(`
				导出: <br>
				<a href="#" download="measure.json"><img name="geojson_export_button" src="${geoJSONIcon}" class="button-icon" style="height: 24px" /></a>
				<a href="#" download="measure.dxf"><img name="dxf_export_button" src="${dxfIcon}" class="button-icon" style="height: 24px" /></a>
				<a href="#" download="potree.json5"><img name="potree_export_button" src="${potreeIcon}" class="button-icon" style="height: 24px" /></a>
			`);

			let elDownloadJSON = elExport.find("img[name=geojson_export_button]").parent();
			elDownloadJSON.click( (event) => {
				let scene = this.viewer.scene;
				let measurements = [...scene.measurements, ...scene.profiles, ...scene.volumes];

				if(measurements.length > 0){
					let geoJson = GeoJSONExporter.toString(measurements);

					let url = window.URL.createObjectURL(new Blob([geoJson], {type: 'data:application/octet-stream'}));
					elDownloadJSON.attr('href', url);
				}else{
					this.viewer.postError("no measurements to export");
					event.preventDefault();
				}
			});

			let elDownloadDXF = elExport.find("img[name=dxf_export_button]").parent();
			elDownloadDXF.click( (event) => {
				let scene = this.viewer.scene;
				let measurements = [...scene.measurements, ...scene.profiles, ...scene.volumes];

				if(measurements.length > 0){
					let dxf = DXFExporter.toString(measurements);

					let url = window.URL.createObjectURL(new Blob([dxf], {type: 'data:application/octet-stream'}));
					elDownloadDXF.attr('href', url);
				}else{
					this.viewer.postError("no measurements to export");
					event.preventDefault();
				}
			});

			let elDownloadPotree = elExport.find("img[name=potree_export_button]").parent();
			elDownloadPotree.click( (event) => {

				let data = Potree.saveProject(this.viewer);
				let dataString = JSON5.stringify(data, null, "\t")

				let url = window.URL.createObjectURL(new Blob([dataString], {type: 'data:application/octet-stream'}));
				elDownloadPotree.attr('href', url);
			});
		}

		this.initPointCloudModelManager(elScene.next());

		let propertiesPanel = new PropertiesPanel(elProperties, this.viewer);
		propertiesPanel.setScene(this.viewer.scene);
		
		localStorage.removeItem('jstree');

		let tree = $(`<div id="jstree_scene"></div>`);
		elObjects.append(tree);

		tree.jstree({
			'plugins': ["checkbox", "state"],
			'core': {
				"dblclick_toggle": false,
				"state": {
					"checked" : true
				},
				'check_callback': true,
				"expand_selected_onload": true
			},
			"checkbox" : {
				"keep_selected_style": true,
				"three_state": false,
				"whole_node": false,
				"tie_selection": false,
			},
		});

		let createNode = (parent, text, icon, object) => {
			let nodeID = tree.jstree('create_node', parent, { 
					"text": text, 
					"icon": icon,
					"data": object
				}, 
				"last", false, false);
			
			if(object.visible){
				tree.jstree('check_node', nodeID);
			}else{
				tree.jstree('uncheck_node', nodeID);
			}

			return nodeID;
		}

		let pcID = tree.jstree('create_node', "#", { "text": "<b>点云</b>", "id": "pointclouds"}, "last", false, false);
		let measurementID = tree.jstree('create_node', "#", { "text": "<b>测量</b>", "id": "measurements" }, "last", false, false);
		let annotationsID = tree.jstree('create_node', "#", { "text": "<b>标注</b>", "id": "annotations" }, "last", false, false);
		let otherID = tree.jstree('create_node', "#", { "text": "<b>其他</b>", "id": "other" }, "last", false, false);
		let vectorsID = tree.jstree('create_node', "#", { "text": "<b>矢量</b>", "id": "vectors" }, "last", false, false);
		let imagesID = tree.jstree('create_node', "#", { "text": "<b>图像</b>", "id": "images" }, "last", false, false);

		tree.jstree("check_node", pcID);
		tree.jstree("check_node", measurementID);
		tree.jstree("check_node", annotationsID);
		tree.jstree("check_node", otherID);
		tree.jstree("check_node", vectorsID);
		tree.jstree("check_node", imagesID);

		let pointcloudTreeNodes = new Map();

		tree.on('create_node.jstree', (e, data) => {
			tree.jstree("open_all");
		});

		tree.on("select_node.jstree", (e, data) => {
			let object = data.node.data;
			propertiesPanel.set(object);

			this.viewer.inputHandler.deselectAll();

			if(object instanceof Volume){
				this.viewer.inputHandler.toggleSelection(object);
			}

			$(this.viewer.renderer.domElement).focus();
		});

		tree.on("deselect_node.jstree", (e, data) => {
			propertiesPanel.set(null);
		});

		tree.on("delete_node.jstree", (e, data) => {
			propertiesPanel.set(null);
		});

		tree.on('dblclick','.jstree-anchor', (e) => {

			let instance = $.jstree.reference(e.target);
			let node = instance.get_node(e.target);
			let object = node.data;

			// ignore double click on checkbox
			if(e.target.classList.contains("jstree-checkbox")){
				return;
			}

			if(object instanceof PointCloudTree){
				let box = this.viewer.getBoundingBox([object]);
				let node = new THREE.Object3D();
				node.boundingBox = box;
				this.viewer.zoomTo(node, 1, 500);
			}else if(object instanceof Measure){
				let points = object.points.map(p => p.position);
				let box = new THREE.Box3().setFromPoints(points);
				if(box.getSize(new THREE.Vector3()).length() > 0){
					let node = new THREE.Object3D();
					node.boundingBox = box;
					this.viewer.zoomTo(node, 2, 500);
				}
			}else if(object instanceof Profile){
				let points = object.points;
				let box = new THREE.Box3().setFromPoints(points);
				if(box.getSize(new THREE.Vector3()).length() > 0){
					let node = new THREE.Object3D();
					node.boundingBox = box;
					this.viewer.zoomTo(node, 1, 500);
				}
			}else if(object instanceof Volume){
				
				let box = object.boundingBox.clone().applyMatrix4(object.matrixWorld);

				if(box.getSize(new THREE.Vector3()).length() > 0){
					let node = new THREE.Object3D();
					node.boundingBox = box;
					this.viewer.zoomTo(node, 1, 500);
				}
			}else if(object instanceof Annotation){
				object.moveHere(this.viewer.scene.getActiveCamera());
			}else if(object instanceof PolygonClipVolume){
				let dir = object.camera.getWorldDirection(new THREE.Vector3());
				let target;

				if(object.camera instanceof THREE.OrthographicCamera){
					dir.multiplyScalar(object.camera.right)
					target = new THREE.Vector3().addVectors(object.camera.position, dir);
					this.viewer.setCameraMode(CameraMode.ORTHOGRAPHIC);
				}else if(object.camera instanceof THREE.PerspectiveCamera){
					dir.multiplyScalar(this.viewer.scene.view.radius);
					target = new THREE.Vector3().addVectors(object.camera.position, dir);
					this.viewer.setCameraMode(CameraMode.PERSPECTIVE);
				}
				
				this.viewer.scene.view.position.copy(object.camera.position);
				this.viewer.scene.view.lookAt(target);
			}else if(object.type === "SpotLight"){
				let distance = (object.distance > 0) ? object.distance / 4 : 5 * 1000;
				let position = object.position;
				let target = new THREE.Vector3().addVectors(
					position, 
					object.getWorldDirection(new THREE.Vector3()).multiplyScalar(distance));

				this.viewer.scene.view.position.copy(object.position);
				this.viewer.scene.view.lookAt(target);
			}else if(object instanceof THREE.Object3D){
				let box = new THREE.Box3().setFromObject(object);

				if(box.getSize(new THREE.Vector3()).length() > 0){
					let node = new THREE.Object3D();
					node.boundingBox = box;
					this.viewer.zoomTo(node, 1, 500);
				}
			}else if(object instanceof OrientedImage){
				// TODO zoom to images

				// let box = new THREE.Box3().setFromObject(object);

				// if(box.getSize(new THREE.Vector3()).length() > 0){
				// 	let node = new THREE.Object3D();
				// 	node.boundingBox = box;
				// 	this.viewer.zoomTo(node, 1, 500);
				// }
			}else if(object instanceof Images360){
				// TODO
			}else if(object instanceof Geopackage){
				// TODO
			}
		});

		tree.on("uncheck_node.jstree", (e, data) => {
			let object = data.node.data;

			if(object){
				object.visible = false;
			}
		});

		tree.on("check_node.jstree", (e, data) => {
			let object = data.node.data;

			if(object){
				object.visible = true;
			}
		});


		let onPointCloudAdded = (e) => {
			let pointcloud = e.pointcloud;
			let cloudIcon = `${Potree.resourcePath}/icons/cloud.svg`;
			let node = createNode(pcID, pointcloud.name, cloudIcon, pointcloud);
			pointcloudTreeNodes.set(pointcloud, node);

			pointcloud.addEventListener("visibility_changed", () => {
				if(pointcloud.visible){
					tree.jstree('check_node', node);
				}else{
					tree.jstree('uncheck_node', node);
				}
			});

			this.renderPointCloudModelList();
		};

		let onPointCloudRemoved = (e) => {
			let pointcloud = e.pointcloud;
			let node = pointcloudTreeNodes.get(pointcloud);

			if(node){
				tree.jstree("delete_node", node);
				pointcloudTreeNodes.delete(pointcloud);
			}

			this.renderPointCloudModelList();
		};

		let onMeasurementAdded = (e) => {
			let measurement = e.measurement;
			let icon = Utils.getMeasurementIcon(measurement);
			createNode(measurementID, measurement.name, icon, measurement);
		};

		let onVolumeAdded = (e) => {
			let volume = e.volume;
			let icon = Utils.getMeasurementIcon(volume);
			let node = createNode(measurementID, volume.name, icon, volume);

			volume.addEventListener("visibility_changed", () => {
				if(volume.visible){
					tree.jstree('check_node', node);
				}else{
					tree.jstree('uncheck_node', node);
				}
			});
		};

		let onProfileAdded = (e) => {
			let profile = e.profile;
			let icon = Utils.getMeasurementIcon(profile);
			createNode(measurementID, profile.name, icon, profile);
		};

		let onAnnotationAdded = (e) => {
			let annotation = e.annotation;

			let annotationIcon = `${Potree.resourcePath}/icons/annotation.svg`;
			let parentID = this.annotationMapping.get(annotation.parent);
			let annotationID = createNode(parentID, annotation.title, annotationIcon, annotation);
			this.annotationMapping.set(annotation, annotationID);

			annotation.addEventListener("annotation_changed", (e) => {
				let annotationsRoot = $("#jstree_scene").jstree().get_json("annotations");
				let jsonNode = annotationsRoot.children.find(child => child.data.uuid === annotation.uuid);
				
				$.jstree.reference(jsonNode.id).rename_node(jsonNode.id, annotation.title);
			});
		};

		let onCameraAnimationAdded = (e) => {
			const animation = e.animation;

			const animationIcon = `${Potree.resourcePath}/icons/camera_animation.svg`;
			createNode(otherID, "animation", animationIcon, animation);
		};

		let onOrientedImagesAdded = (e) => {
			const images = e.images;

			const imagesIcon = `${Potree.resourcePath}/icons/picture.svg`;
			const node = createNode(imagesID, "images", imagesIcon, images);

			images.addEventListener("visibility_changed", () => {
				if(images.visible){
					tree.jstree('check_node', node);
				}else{
					tree.jstree('uncheck_node', node);
				}
			});
		};

		let onImages360Added = (e) => {
			const images = e.images;

			const imagesIcon = `${Potree.resourcePath}/icons/picture.svg`;
			const node = createNode(imagesID, "360图像", imagesIcon, images);

			images.addEventListener("visibility_changed", () => {
				if(images.visible){
					tree.jstree('check_node', node);
				}else{
					tree.jstree('uncheck_node', node);
				}
			});
		};

		const onGeopackageAdded = (e) => {
			const geopackage = e.geopackage;

			const geopackageIcon = `${Potree.resourcePath}/icons/triangle.svg`;
			const tree = $(`#jstree_scene`);
			const parentNode = "vectors";

			for(const layer of geopackage.node.children){
				const name = layer.name;

				let shpPointsID = tree.jstree('create_node', parentNode, { 
						"text": name, 
						"icon": geopackageIcon,
						"object": layer,
						"data": layer,
					}, 
					"last", false, false);
				tree.jstree(layer.visible ? "check_node" : "uncheck_node", shpPointsID);
			}

		};

		this.viewer.scene.addEventListener("pointcloud_added", onPointCloudAdded);
		this.viewer.scene.addEventListener("pointcloud_removed", onPointCloudRemoved);
		this.viewer.scene.addEventListener("local_pointcloud_added", onPointCloudAdded);
		this.viewer.scene.addEventListener("local_pointcloud_removed", onPointCloudRemoved);
		this.viewer.scene.addEventListener("measurement_added", onMeasurementAdded);
		this.viewer.scene.addEventListener("profile_added", onProfileAdded);
		this.viewer.scene.addEventListener("volume_added", onVolumeAdded);
		this.viewer.scene.addEventListener("camera_animation_added", onCameraAnimationAdded);
		this.viewer.scene.addEventListener("oriented_images_added", onOrientedImagesAdded);
		this.viewer.scene.addEventListener("360_images_added", onImages360Added);
		this.viewer.scene.addEventListener("geopackage_added", onGeopackageAdded);
		this.viewer.scene.addEventListener("polygon_clip_volume_added", onVolumeAdded);
		this.viewer.scene.annotations.addEventListener("annotation_added", onAnnotationAdded);

		let onMeasurementRemoved = (e) => {
			let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
			let jsonNode = measurementsRoot.children.find(child => child.data.uuid === e.measurement.uuid);
			
			tree.jstree("delete_node", jsonNode.id);
		};

		let onVolumeRemoved = (e) => {
			let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
			let jsonNode = measurementsRoot.children.find(child => child.data.uuid === e.volume.uuid);
			
			tree.jstree("delete_node", jsonNode.id);
		};

		let onPolygonClipVolumeRemoved = (e) => {
			let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
			let jsonNode = measurementsRoot.children.find(child => child.data.uuid === e.volume.uuid);
			
			tree.jstree("delete_node", jsonNode.id);
		};

		let onProfileRemoved = (e) => {
			let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
			let jsonNode = measurementsRoot.children.find(child => child.data.uuid === e.profile.uuid);
			
			tree.jstree("delete_node", jsonNode.id);
		};

		this.viewer.scene.addEventListener("measurement_removed", onMeasurementRemoved);
		this.viewer.scene.addEventListener("volume_removed", onVolumeRemoved);
		this.viewer.scene.addEventListener("polygon_clip_volume_removed", onPolygonClipVolumeRemoved);
		this.viewer.scene.addEventListener("profile_removed", onProfileRemoved);

		{
			let annotationIcon = `${Potree.resourcePath}/icons/annotation.svg`;
			this.annotationMapping = new Map(); 
			this.annotationMapping.set(this.viewer.scene.annotations, annotationsID);
			this.viewer.scene.annotations.traverseDescendants(annotation => {
				let parentID = this.annotationMapping.get(annotation.parent);
				let annotationID = createNode(parentID, annotation.title, annotationIcon, annotation);
				this.annotationMapping.set(annotation, annotationID);
			});
		}

		const scene = this.viewer.scene;
		for(let pointcloud of scene.pointclouds){
			onPointCloudAdded({pointcloud: pointcloud});
		}

		for(let pointcloud of scene.localPointclouds){
			onPointCloudAdded({pointcloud: pointcloud});
		}

		for(let measurement of scene.measurements){
			onMeasurementAdded({measurement: measurement});
		}

		for(let volume of [...scene.volumes, ...scene.polygonClipVolumes]){
			onVolumeAdded({volume: volume});
		}

		for(let animation of scene.cameraAnimations){
			onCameraAnimationAdded({animation: animation});
		}

		for(let images of scene.orientedImages){
			onOrientedImagesAdded({images: images});
		}

		for(let images of scene.images360){
			onImages360Added({images: images});
		}

		for(const geopackage of scene.geopackages){
			onGeopackageAdded({geopackage: geopackage});
		}

		for(let profile of scene.profiles){
			onProfileAdded({profile: profile});
		}

		{
			createNode(otherID, "Camera", null, new THREE.Camera());
		}

		this.viewer.addEventListener("scene_changed", (e) => {
			propertiesPanel.setScene(e.scene);

			e.oldScene.removeEventListener("pointcloud_added", onPointCloudAdded);
			e.oldScene.removeEventListener("pointcloud_removed", onPointCloudRemoved);
			e.oldScene.removeEventListener("local_pointcloud_added", onPointCloudAdded);
			e.oldScene.removeEventListener("local_pointcloud_removed", onPointCloudRemoved);
			e.oldScene.removeEventListener("measurement_added", onMeasurementAdded);
			e.oldScene.removeEventListener("profile_added", onProfileAdded);
			e.oldScene.removeEventListener("volume_added", onVolumeAdded);
			e.oldScene.removeEventListener("polygon_clip_volume_added", onVolumeAdded);
			e.oldScene.removeEventListener("measurement_removed", onMeasurementRemoved);

			e.scene.addEventListener("pointcloud_added", onPointCloudAdded);
			e.scene.addEventListener("pointcloud_removed", onPointCloudRemoved);
			e.scene.addEventListener("local_pointcloud_added", onPointCloudAdded);
			e.scene.addEventListener("local_pointcloud_removed", onPointCloudRemoved);
			e.scene.addEventListener("measurement_added", onMeasurementAdded);
			e.scene.addEventListener("profile_added", onProfileAdded);
			e.scene.addEventListener("volume_added", onVolumeAdded);
			e.scene.addEventListener("polygon_clip_volume_added", onVolumeAdded);
			e.scene.addEventListener("measurement_removed", onMeasurementRemoved);
		});

	}

	initClippingTool(){


		this.viewer.addEventListener("cliptask_changed", (event) => {
			console.log("TODO");
		});

		this.viewer.addEventListener("clipmethod_changed", (event) => {
			console.log("TODO");
		});

		{
			let elClipTask = $("#cliptask_options");
			elClipTask.selectgroup({title: "裁剪任务"});

			elClipTask.find("input").click( (e) => {
				this.viewer.setClipTask(ClipTask[e.target.value]);
			});

			let currentClipTask = Object.keys(ClipTask)
				.filter(key => ClipTask[key] === this.viewer.clipTask);
			elClipTask.find(`input[value=${currentClipTask}]`).trigger("click");
		}

		{
			let elClipMethod = $("#clipmethod_options");
			elClipMethod.selectgroup({title: "裁剪方式"});

			elClipMethod.find("input").click( (e) => {
				this.viewer.setClipMethod(ClipMethod[e.target.value]);
			});

			let currentClipMethod = Object.keys(ClipMethod)
				.filter(key => ClipMethod[key] === this.viewer.clipMethod);
			elClipMethod.find(`input[value=${currentClipMethod}]`).trigger("click");
		}

		let clippingToolBar = $("#clipping_tools");

		// CLIP VOLUME
		clippingToolBar.append(this.createToolIcon(
			Potree.resourcePath + '/icons/clip_volume.svg',
			'[title]tt.clip_volume',
			() => {
				let item = this.volumeTool.startInsertion({clip: true}); 

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === item.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		// CLIP POLYGON
		clippingToolBar.append(this.createToolIcon(
			Potree.resourcePath + "/icons/clip-polygon.svg",
			"[title]tt.clip_polygon",
			() => {
				let item = this.viewer.clippingTool.startInsertion({type: "polygon"});

				let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
				let jsonNode = measurementsRoot.children.find(child => child.data.uuid === item.uuid);
				$.jstree.reference(jsonNode.id).deselect_all();
				$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
			}
		));

		{// SCREEN BOX SELECT
			let boxSelectTool = new ScreenBoxSelectTool(this.viewer);

			clippingToolBar.append(this.createToolIcon(
				Potree.resourcePath + "/icons/clip-screen.svg",
				"[title]tt.screen_clip_box",
				() => {
					if(!(this.viewer.scene.getActiveCamera() instanceof THREE.OrthographicCamera)){
						this.viewer.postMessage("Switch to orthographic camera before using screen box select.",
							{duration: 2000});
						return;
					}
					
					let item = boxSelectTool.startInsertion();

					let measurementsRoot = $("#jstree_scene").jstree().get_json("measurements");
					let jsonNode = measurementsRoot.children.find(child => child.data.uuid === item.uuid);
					$.jstree.reference(jsonNode.id).deselect_all();
					$.jstree.reference(jsonNode.id).select_node(jsonNode.id);
				}
			));
		}

		{ // REMOVE CLIPPING TOOLS
			clippingToolBar.append(this.createToolIcon(
				Potree.resourcePath + "/icons/remove.svg",
				"[title]tt.remove_all_clipping_volumes",
				() => {

					this.viewer.scene.removeAllClipVolumes();
				}
			));
		}

	}

	initFilters(){
		this.initClassificationList();
		this.initReturnFilters();
		this.initGPSTimeFilters();
		this.initPointSourceIDFilters();

	}

	initReturnFilters(){
		let elReturnFilterPanel = $('#return_filter_panel');

		{ // RETURN NUMBER
			let sldReturnNumber = elReturnFilterPanel.find('#sldReturnNumber');
			let lblReturnNumber = elReturnFilterPanel.find('#lblReturnNumber');

			sldReturnNumber.slider({
				range: true,
				min: 0, max: 7, step: 1,
				values: [0, 7],
				slide: (event, ui) => {
					this.viewer.setFilterReturnNumberRange(ui.values[0], ui.values[1])
				}
			});

			let onReturnNumberChanged = (event) => {
				let [from, to] = this.viewer.filterReturnNumberRange;

				lblReturnNumber[0].innerHTML = `${from} to ${to}`;
				sldReturnNumber.slider({values: [from, to]});
			};

			this.viewer.addEventListener('filter_return_number_range_changed', onReturnNumberChanged);

			onReturnNumberChanged();
		}

		{ // NUMBER OF RETURNS
			let sldNumberOfReturns = elReturnFilterPanel.find('#sldNumberOfReturns');
			let lblNumberOfReturns = elReturnFilterPanel.find('#lblNumberOfReturns');

			sldNumberOfReturns.slider({
				range: true,
				min: 0, max: 7, step: 1,
				values: [0, 7],
				slide: (event, ui) => {
					this.viewer.setFilterNumberOfReturnsRange(ui.values[0], ui.values[1])
				}
			});

			let onNumberOfReturnsChanged = (event) => {
				let [from, to] = this.viewer.filterNumberOfReturnsRange;

				lblNumberOfReturns[0].innerHTML = `${from} to ${to}`;
				sldNumberOfReturns.slider({values: [from, to]});
			};

			this.viewer.addEventListener('filter_number_of_returns_range_changed', onNumberOfReturnsChanged);

			onNumberOfReturnsChanged();
		}
	}

	initGPSTimeFilters(){

		let elGPSTimeFilterPanel = $('#gpstime_filter_panel');

		{
			let slider = new HierarchicalSlider({
				levels: 4,
				slide: (event) => {
					this.viewer.setFilterGPSTimeRange(...event.values);
				},
			});

			let initialized = false;

			let initialize = () => {
				
				let elRangeContainer = $("#gpstime_multilevel_range_container");
				elRangeContainer[0].prepend(slider.element);

				let extent = this.viewer.getGpsTimeExtent();

				slider.setRange(extent);
				slider.setValues(extent);


				initialized = true;
			};

			this.viewer.addEventListener("update", (e) => {
				let extent = this.viewer.getGpsTimeExtent();
				let gpsTimeAvailable = extent[0] !== Infinity;

				if(!initialized && gpsTimeAvailable){
					initialize();
				}

				slider.setRange(extent);
			});
		}


		{
			
			const txtGpsTime = elGPSTimeFilterPanel.find("#txtGpsTime");
			const btnFindGpsTime = elGPSTimeFilterPanel.find("#btnFindGpsTime");

			let targetTime = null;

			txtGpsTime.on("input", (e) => {
				const str = txtGpsTime.val();

				if(!isNaN(str)){
					const value = parseFloat(str);
					targetTime = value;

					txtGpsTime.css("background-color", "")
				}else{
					targetTime = null;

					txtGpsTime.css("background-color", "#ff9999")
				}

			});

			btnFindGpsTime.click( () => {
				
				if(targetTime !== null){
					viewer.moveToGpsTimeVicinity(targetTime);
				}
			});
		}

	}

	initPointSourceIDFilters() {
		let elPointSourceIDFilterPanel = $('#pointsourceid_filter_panel');

		{
			let slider = new HierarchicalSlider({
				levels: 4,
				range: [0, 65535],
				precision: 1,
				slide: (event) => {
					let values = event.values;
					this.viewer.setFilterPointSourceIDRange(values[0], values[1]);
				}
			});

			let initialized = false;

			let initialize = () => {
				elPointSourceIDFilterPanel[0].prepend(slider.element);

				initialized = true;
			};

			this.viewer.addEventListener("update", (e) => {
				let extent = this.viewer.filterPointSourceIDRange;

				if(!initialized){
					initialize();

					slider.setValues(extent);
				}
				
			});
		}

		// let lblPointSourceID = elPointSourceIDFilterPanel.find("#lblPointSourceID");
		// let elPointSourceID = elPointSourceIDFilterPanel.find("#spnPointSourceID");

		// let slider = new ZoomableSlider();
		// elPointSourceID[0].appendChild(slider.element);
		// slider.update();

		// slider.change( () => {
		// 	let range = slider.chosenRange;
		// 	this.viewer.setFilterPointSourceIDRange(range[0], range[1]);
		// });

		// let onPointSourceIDExtentChanged = (event) => {
		// 	let range = this.viewer.filterPointSourceIDExtent;
		// 	slider.setVisibleRange(range);
		// };

		// let onPointSourceIDChanged = (event) => {
		// 	let range = this.viewer.filterPointSourceIDRange;

		// 	let precision = 1;
		// 	let from = `${Utils.addCommas(range[0].toFixed(precision))}`;
		// 	let to = `${Utils.addCommas(range[1].toFixed(precision))}`;
		// 	lblPointSourceID[0].innerHTML = `${from} to ${to}`;

		// 	slider.setRange(range);
		// };

		// this.viewer.addEventListener('filter_point_source_id_range_changed', onPointSourceIDChanged);
		// this.viewer.addEventListener('filter_point_source_id_extent_changed', onPointSourceIDExtentChanged);

	}

	initClassificationList(){
		let elClassificationList = $('#classificationList');

		let addClassificationItem = (code, name) => {
			const classification = this.viewer.classifications[code];
			const inputID = 'chkClassification_' + code;
			const colorPickerID = 'colorPickerClassification_' + code;

			const checked = classification.visible ? "checked" : "";

			let element = $(`
				<li>
					<label style="whitespace: nowrap; display: flex">
						<input id="${inputID}" type="checkbox" ${checked}/>
						<span style="flex-grow: 1">${name}</span>
						<input id="${colorPickerID}" style="zoom: 0.5" />
					</label>
				</li>
			`);

			const elInput = element.find('input');
			const elColorPicker = element.find(`#${colorPickerID}`);

			elInput.click(event => {
				this.viewer.setClassificationVisibility(code, event.target.checked);
			});

			let defaultColor = classification.color.map(c => c *  255).join(", ");
			defaultColor = `rgb(${defaultColor})`;


			elColorPicker.spectrum({
				// flat: true,
				color: defaultColor,
				showInput: true,
				preferredFormat: 'rgb',
				cancelText: '',
				chooseText: 'Apply',
				move: color => {
					let rgb = color.toRgb();
					const c = [rgb.r / 255, rgb.g / 255, rgb.b / 255, 1];
					classification.color = c;
				},
				change: color => {
					let rgb = color.toRgb();
					const c = [rgb.r / 255, rgb.g / 255, rgb.b / 255, 1];
					classification.color = c;
				}
			});

			elClassificationList.append(element);
		};

		const addToggleAllButton = () => { // toggle all button
			const element = $(`
				<li>
					<label style="whitespace: nowrap">
						<input id="toggleClassificationFilters" type="checkbox" checked/>
						<span>显示/隐藏全部</span>
					</label>
				</li>
			`);

			let elInput = element.find('input');

			elInput.click(event => {
				this.viewer.toggleAllClassificationsVisibility();
			});

			elClassificationList.append(element);
		}

		const addInvertButton = () => { 
			const element = $(`
				<li>
					<input type="button" value="invert" />
				</li>
			`);

			let elInput = element.find('input');

			elInput.click( () => {
				const classifications = this.viewer.classifications;
	
				for(let key of Object.keys(classifications)){
					let value = classifications[key];
					this.viewer.setClassificationVisibility(key, !value.visible);
				}
			});

			elClassificationList.append(element);
		};

		const populate = () => {
			addToggleAllButton();
			for (let classID in this.viewer.classifications) {
				addClassificationItem(classID, this.viewer.classifications[classID].name);
			}
			addInvertButton();
		};

		populate();

		this.viewer.addEventListener("classifications_changed", () => {
			elClassificationList.empty();
			populate();
		});

		this.viewer.addEventListener("classification_visibility_changed", () => {

			{ // set checked state of classification buttons
				for(const classID of Object.keys(this.viewer.classifications)){
					const classValue = this.viewer.classifications[classID];

					let elItem = elClassificationList.find(`#chkClassification_${classID}`);
					elItem.prop("checked", classValue.visible);
				}
			}

			{ // set checked state of toggle button based on state of all other buttons
				let numVisible = 0;
				let numItems = 0;
				for(const key of Object.keys(this.viewer.classifications)){
					if(this.viewer.classifications[key].visible){
						numVisible++;
					}
					numItems++;
				}
				const allVisible = numVisible === numItems;

				let elToggle = elClassificationList.find("#toggleClassificationFilters");
				elToggle.prop("checked", allVisible);
			}
		});
	}

	initAccordion(){
		$('.accordion > h3').each(function(){
			let header = $(this);
			let content = $(this).next();

			//header.addClass('accordion-header ui-widget');
			//content.addClass('accordion-content ui-widget');

			content.hide();

			header.click(() => {
				content.slideToggle();
			});
		});

		let languages = [
			["EN", "en"],
			["FR", "fr"],
			["DE", "de"],
			["JP", "jp"],
			["ES", "es"],
			["SE", "se"],
			["ZH", "zh"],
			["IT", "it"],
			["CA", "ca"]
		];

		let elLanguages = $('#potree_languages');
		for(let i = 0; i < languages.length; i++){
			let [key, value] = languages[i];
			let element = $(`<a>${key}</a>`);
			element.click(() => this.viewer.setLanguage(value));

			if(i === 0){
				element.css("margin-left", "30px");
			}
			
			elLanguages.append(element);

			if(i < languages.length - 1){
				elLanguages.append($(document.createTextNode(' - ')));	
			}
		}


		// to close all, call
		// $(".accordion > div").hide()

		// to open the, for example, tool menu, call:
		// $("#menu_tools").next().show()
	}

	initAppearance(){

		const sldPointBudget = this.dom.find('#sldPointBudget');

		sldPointBudget.slider({
			value: this.viewer.getPointBudget(),
			min: 100 * 1000,
			max: 10 * 1000 * 1000,
			step: 1000,
			slide: (event, ui) => { this.viewer.setPointBudget(ui.value); }
		});

		this.dom.find('#sldFOV').slider({
			value: this.viewer.getFOV(),
			min: 20,
			max: 100,
			step: 1,
			slide: (event, ui) => { this.viewer.setFOV(ui.value); }
		});

		$('#sldEDLRadius').slider({
			value: this.viewer.getEDLRadius(),
			min: 1,
			max: 4,
			step: 0.01,
			slide: (event, ui) => { this.viewer.setEDLRadius(ui.value); }
		});

		$('#sldEDLStrength').slider({
			value: this.viewer.getEDLStrength(),
			min: 0,
			max: 5,
			step: 0.01,
			slide: (event, ui) => { this.viewer.setEDLStrength(ui.value); }
		});

		$('#sldEDLOpacity').slider({
			value: this.viewer.getEDLOpacity(),
			min: 0,
			max: 1,
			step: 0.01,
			slide: (event, ui) => { this.viewer.setEDLOpacity(ui.value); }
		});

		this.viewer.addEventListener('point_budget_changed', (event) => {
			$('#lblPointBudget')[0].innerHTML = Utils.addCommas(this.viewer.getPointBudget());
			sldPointBudget.slider({value: this.viewer.getPointBudget()});
		});

		this.viewer.addEventListener('fov_changed', (event) => {
			$('#lblFOV')[0].innerHTML = parseInt(this.viewer.getFOV());
			$('#sldFOV').slider({value: this.viewer.getFOV()});
		});

		this.viewer.addEventListener('use_edl_changed', (event) => {
			$('#chkEDLEnabled')[0].checked = this.viewer.getEDLEnabled();
		});

		this.viewer.addEventListener('edl_radius_changed', (event) => {
			$('#lblEDLRadius')[0].innerHTML = this.viewer.getEDLRadius().toFixed(1);
			$('#sldEDLRadius').slider({value: this.viewer.getEDLRadius()});
		});

		this.viewer.addEventListener('edl_strength_changed', (event) => {
			$('#lblEDLStrength')[0].innerHTML = this.viewer.getEDLStrength().toFixed(1);
			$('#sldEDLStrength').slider({value: this.viewer.getEDLStrength()});
		});

		this.viewer.addEventListener('background_changed', (event) => {
			$("input[name=background][value='" + this.viewer.getBackground() + "']").prop('checked', true);
		});

		$('#lblPointBudget')[0].innerHTML = Utils.addCommas(this.viewer.getPointBudget());
		$('#lblFOV')[0].innerHTML = parseInt(this.viewer.getFOV());
		$('#lblEDLRadius')[0].innerHTML = this.viewer.getEDLRadius().toFixed(1);
		$('#lblEDLStrength')[0].innerHTML = this.viewer.getEDLStrength().toFixed(1);
		$('#chkEDLEnabled')[0].checked = this.viewer.getEDLEnabled();
		
		{
			let elBackground = $(`#background_options`);
			elBackground.selectgroup();

			elBackground.find("input").click( (e) => {
				this.viewer.setBackground(e.target.value);
			});

			let currentBackground = this.viewer.getBackground();
			$(`input[name=background_options][value=${currentBackground}]`).trigger("click");
		}

		$('#chkEDLEnabled').click( () => {
			this.viewer.setEDLEnabled($('#chkEDLEnabled').prop("checked"));
		});
	}

	initNavigation(){
		let elNavigation = $('#navigation');
		let sldMoveSpeed = $('#sldMoveSpeed');
		let lblMoveSpeed = $('#lblMoveSpeed');
		let setControls = (controls) => {
			this.viewer.setControls(controls);
			this.viewer.renderer.domElement.focus();
		};

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + '/icons/earth_controls_1.png',
			'[title]tt.earth_control',
			() => { setControls(this.viewer.earthControls); }
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + '/icons/fps_controls.svg',
			'[title]tt.flight_control',
			() => {
				setControls(this.viewer.fpControls);
				this.viewer.fpControls.lockElevation = false;
			}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + '/icons/helicopter_controls.svg',
			'[title]tt.heli_control',
			() => { 
				setControls(this.viewer.fpControls);
				this.viewer.fpControls.lockElevation = true;
			}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + '/icons/orbit_controls.svg',
			'[title]tt.orbit_control',
			() => { setControls(this.viewer.orbitControls); }
		));

		let elTouchControls = this.createToolIcon(
			Potree.resourcePath + '/icons/touch_controls.svg',
			"触控控制",
			() => {
				setControls(this.viewer.touchControls);
				this.viewer.postMessage("Touch controls: one finger rotates, two fingers zoom/pan, double tap focuses.", {duration: 3500});
			}
		);
		elTouchControls.attr("title", "触控控制");
		elNavigation.append(elTouchControls);

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + '/icons/focus.svg',
			'[title]tt.focus_control',
			() => { this.viewer.fitToScreen(); }
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/navigation_cube.svg",
			"[title]tt.navigation_cube_control",
			() => {this.viewer.toggleNavigationCube()}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/images/compas.svg",
			"[title]tt.compass",
			() => {
				const visible = !this.viewer.compass.isVisible();
				this.viewer.compass.setVisible(visible);
			}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/camera_animation.svg",
			"[title]tt.camera_animation",
			() => {
				const animation = CameraAnimation.defaultFromView(this.viewer);

				viewer.scene.addCameraAnimation(animation);
			}
		));


		elNavigation.append("<br>");


		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/left.svg",
			"[title]tt.left_view_control",
			() => {this.viewer.setLeftView()}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/right.svg",
			"[title]tt.right_view_control",
			() => {this.viewer.setRightView()}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/front.svg",
			"[title]tt.front_view_control",
			() => {this.viewer.setFrontView()}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/back.svg",
			"[title]tt.back_view_control",
			() => {this.viewer.setBackView()}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/top.svg",
			"[title]tt.top_view_control",
			() => {this.viewer.setTopView()}
		));

		elNavigation.append(this.createToolIcon(
			Potree.resourcePath + "/icons/bottom.svg",
			"[title]tt.bottom_view_control",
			() => {this.viewer.setBottomView()}
		));





		let elCameraProjection = $(`
			<selectgroup id="camera_projection_options">
				<option id="camera_projection_options_perspective" value="PERSPECTIVE">透视</option>
				<option id="camera_projection_options_orthigraphic" value="ORTHOGRAPHIC">正交</option>
			</selectgroup>
		`);
		elNavigation.append(elCameraProjection);
		elCameraProjection.selectgroup({title: "相机投影"});
		elCameraProjection.find("input").click( (e) => {
			this.viewer.setCameraMode(CameraMode[e.target.value]);
		});
		let cameraMode = Object.keys(CameraMode)
			.filter(key => CameraMode[key] === this.viewer.scene.cameraMode);
		elCameraProjection.find(`input[value=${cameraMode}]`).trigger("click");

		let speedRange = new THREE.Vector2(1, 10 * 1000);

		let toLinearSpeed = (value) => {
			return Math.pow(value, 4) * speedRange.y + speedRange.x;
		};

		let toExpSpeed = (value) => {
			let normalized = Math.max(0, (value - speedRange.x) / speedRange.y);
			return Math.pow(normalized, 1 / 4);
		};

		sldMoveSpeed.slider({
			value: toExpSpeed(this.viewer.getMoveSpeed()),
			min: 0,
			max: 1,
			step: 0.01,
			slide: (event, ui) => { this.viewer.setMoveSpeed(toLinearSpeed(ui.value)); }
		});
		this.enableTouchSlider(sldMoveSpeed);

		this.viewer.addEventListener('move_speed_changed', (event) => {
			lblMoveSpeed.html(this.viewer.getMoveSpeed().toFixed(1));
			sldMoveSpeed.slider({value: toExpSpeed(this.viewer.getMoveSpeed())});
		});

		lblMoveSpeed.html(this.viewer.getMoveSpeed().toFixed(1));
	}


	initSettings(){

		{
			$('#sldMinNodeSize').slider({
				value: this.viewer.getMinNodeSize(),
				min: 0,
				max: 1000,
				step: 0.01,
				slide: (event, ui) => { this.viewer.setMinNodeSize(ui.value); }
			});

			this.viewer.addEventListener('minnodesize_changed', (event) => {
				$('#lblMinNodeSize').html(parseInt(this.viewer.getMinNodeSize()));
				$('#sldMinNodeSize').slider({value: this.viewer.getMinNodeSize()});
			});
			$('#lblMinNodeSize').html(parseInt(this.viewer.getMinNodeSize()));
		}

		{
			let elSplatQuality = $("#splat_quality_options");
			elSplatQuality.selectgroup({title: "Splat Quality"});

			elSplatQuality.find("input").click( (e) => {
				if(e.target.value === "standard"){
					this.viewer.useHQ = false;
				}else if(e.target.value === "hq"){
					this.viewer.useHQ = true;
				}
			});

			let currentQuality = this.viewer.useHQ ? "hq" : "standard";
			elSplatQuality.find(`input[value=${currentQuality}]`).trigger("click");
		}

		$('#show_bounding_box').click(() => {
			this.viewer.setShowBoundingBox($('#show_bounding_box').prop("checked"));
		});

		$('#set_freeze').click(() => {
			this.viewer.setFreeze($('#set_freeze').prop("checked"));
		});
	}

}
