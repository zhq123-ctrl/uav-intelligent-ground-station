import * as THREE from "../../libs/three.js/build/three.module.js";
import {TextSprite} from "../TextSprite.js";
import {Utils} from "../utils.js";
import {EventDispatcher} from "../EventDispatcher.js";
import {Line2} from "../../libs/three.js/lines/Line2.js";
import {LineGeometry} from "../../libs/three.js/lines/LineGeometry.js";
import {LineMaterial} from "../../libs/three.js/lines/LineMaterial.js";

const TARGET_COLOR = 0xff6b3a;
const WAYPOINT_COLOR = 0x1fb6ff;
const SIGHT_LINE_COLOR = 0xffd166;
const PATH_LINE_COLOR = 0x4cc9f0;
const SURFACE_SAMPLE_COLOR = 0xb35cff;
const SURFACE_CONNECTOR_COLOR = 0xe4c6ff;
const GEOMETRY_SELECTION_COLOR = 0x8fd3ff;
const GEOMETRY_SELECTION_MESH_COLOR = 0x66c7ff;
const GEOMETRY_ROUTE_TYPES = {
	box: "长方体",
	cylinder: "圆柱体",
};
const GEOMETRY_ROUTE_MAX_WAYPOINTS = 1200;
const TOUCH_TAP_MAX_DISTANCE = 12;
const TOUCH_DOUBLE_TAP_DELAY = 350;
const TOUCH_SINGLE_TAP_DELAY = 380;
const TOUCH_DOUBLE_TAP_DISTANCE = 30;
const TOUCH_LONG_PRESS_DURATION = 550;
const UAV_OVERLAY_RENDER_ORDER = 10000;
const WAYPOINT_ACTIONS = {
	pass: "通过",
	hover: "悬停",
	hover_rotate: "悬停旋转",
};

function getWaypointActionLabel(action){
	return WAYPOINT_ACTIONS[action] || WAYPOINT_ACTIONS.pass;
}

function makeAlwaysVisible(object){
	object.renderOrder = UAV_OVERLAY_RENDER_ORDER;
	object.frustumCulled = false;

	object.traverse(node => {
		node.renderOrder = UAV_OVERLAY_RENDER_ORDER;
		node.frustumCulled = false;

		const materials = Array.isArray(node.material) ? node.material : [node.material];

		for(const material of materials){
			if(!material){
				continue;
			}

			material.depthTest = false;
			material.depthWrite = false;
			material.needsUpdate = true;
		}
	});

	return object;
}

function makeSphere(color){
	const geometry = new THREE.SphereGeometry(1, 16, 16);
	const material = new THREE.MeshLambertMaterial({
		color,
		emissive: 0x000000,
		depthTest: false,
		depthWrite: false,
		transparent: true,
		opacity: 0.95,
	});

	return makeAlwaysVisible(new THREE.Mesh(geometry, material));
}

function makeLine(color, width = 2, dashed = false){
	const geometry = new LineGeometry();
	geometry.setPositions([0, 0, 0, 0, 0, 0]);

	const material = new LineMaterial({
		color,
		linewidth: width,
		resolution: new THREE.Vector2(1000, 1000),
		dashed,
		dashSize: 6,
		gapSize: 3,
	});

	material.depthTest = false;
	material.depthWrite = false;

	const line = new Line2(geometry, material);
	line.computeLineDistances();

	return makeAlwaysVisible(line);
}

function makeTransparentGeometryMesh(vertices, indices){
	const geometry = new THREE.BufferGeometry();
	const positions = new Float32Array(vertices.length * 3);

	for(let i = 0; i < vertices.length; i++){
		positions[i * 3 + 0] = vertices[i].x;
		positions[i * 3 + 1] = vertices[i].y;
		positions[i * 3 + 2] = vertices[i].z;
	}

	geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
	geometry.setIndex(indices);
	geometry.computeVertexNormals();
	geometry.computeBoundingSphere();

	const material = new THREE.MeshBasicMaterial({
		color: GEOMETRY_SELECTION_MESH_COLOR,
		depthTest: false,
		depthWrite: false,
		transparent: true,
		opacity: 0.18,
		side: THREE.DoubleSide,
	});

	return makeAlwaysVisible(new THREE.Mesh(geometry, material));
}

function makeLabel(){
	const label = new TextSprite("");
	label.fontsize = 16;
	label.setTextColor({r: 255, g: 255, b: 255, a: 1.0});
	label.setBorderColor({r: 0, g: 0, b: 0, a: 1.0});
	label.setBackgroundColor({r: 0, g: 0, b: 0, a: 0.85});
	label.material.depthTest = false;
	label.material.depthWrite = false;
	label.material.opacity = 1;

	return makeAlwaysVisible(label);
}

class DroneWaypoint extends THREE.Object3D{
	constructor(tool, targetPosition, waypointPosition){
		super();

		this.tool = tool;
		this.targetPosition = targetPosition.clone();
		this.waypointPosition = waypointPosition.clone();
		this.manualWaypoint = false;
		this.action = "pass";
		this.precisionRoute = false;

		this.name = `Drone waypoint ${tool.waypoints.length + 1}`;

		this.targetSphere = makeSphere(TARGET_COLOR);
		this.targetSphere.name = `${this.name} target`;

		this.waypointSphere = makeSphere(WAYPOINT_COLOR);
		this.waypointSphere.name = `${this.name} camera`;

		this.sightLine = makeLine(SIGHT_LINE_COLOR, 2, true);
		this.frustum = new THREE.LineSegments(
			new THREE.Geometry(),
			new THREE.LineBasicMaterial({
				color: 0x9be7ff,
				depthTest: false,
				depthWrite: false,
				transparent: true,
				opacity: 0.75,
			})
		);
		makeAlwaysVisible(this.frustum);

		this.label = makeLabel();

		this.add(
			this.sightLine,
			this.frustum,
			this.targetSphere,
			this.waypointSphere,
			this.label,
		);

		this.installTargetDrag();
		this.installWaypointDrag();
		this.installRemovalHandlers();
		this.update();
	}

	setAction(action){
		const nextAction = WAYPOINT_ACTIONS[action] ? action : "pass";

		if(this.action === nextAction){
			return;
		}

		this.action = nextAction;
		this.update();

		this.tool.dispatchEvent({
			type: "waypoint_action_changed",
			waypoint: this,
			action: this.action,
		});
	}

	installTargetDrag(){
		const targetSphere = this.targetSphere;

		targetSphere.addEventListener("drag", e => {
			const I = Utils.getMousePointCloudIntersection(
				e.drag.end,
				e.viewer.scene.getActiveCamera(),
				e.viewer,
				e.viewer.scene.pointclouds,
				{pickClipped: true}
			);

			if(!I){
				return;
			}

			this.targetPosition.copy(I.location);

			if(!this.manualWaypoint){
				this.waypointPosition.copy(this.tool.computeWaypointPosition(this.targetPosition));
			}

			this.update();
			this.tool.updatePathLine();
		});

		targetSphere.addEventListener("mouseover", e => {
			e.object.material.emissive.setHex(0x552211);
		});

		targetSphere.addEventListener("mouseleave", e => {
			this.tool.updateSelectionVisuals();
		});
	}

	installWaypointDrag(){
		const waypointSphere = this.waypointSphere;

		waypointSphere.addEventListener("drag", e => {
			const camera = e.viewer.scene.getActiveCamera();

			if(!e.drag.droneWaypointStartPosition){
				e.drag.droneWaypointStartPosition = this.waypointPosition.clone();
				e.drag.droneWaypointRight = new THREE.Vector3()
					.setFromMatrixColumn(camera.matrixWorld, 0)
					.normalize();
				e.drag.droneWaypointUp = new THREE.Vector3()
					.setFromMatrixColumn(camera.matrixWorld, 1)
					.normalize();

				const startDistance = Math.max(
					this.waypointPosition.distanceTo(this.targetPosition),
					this.tool.offsetDistance,
					1
				);
				e.drag.droneWaypointMetersPerPixel = THREE.Math.clamp(startDistance / 120, 0.02, 0.5);
			}

			const dx = e.drag.end.x - e.drag.start.x;
			const dy = e.drag.end.y - e.drag.start.y;
			const metersPerPixel = e.drag.droneWaypointMetersPerPixel;
			const rightOffset = e.drag.droneWaypointRight.clone().multiplyScalar(dx * metersPerPixel);
			const upOffset = e.drag.droneWaypointUp.clone().multiplyScalar(-dy * metersPerPixel);
			const candidatePosition = e.drag.droneWaypointStartPosition.clone().add(rightOffset).add(upOffset);

			this.manualWaypoint = true;
			this.waypointPosition.copy(this.tool.projectWaypointToSurfaceConstraint(this, candidatePosition));
			this.update();
			this.tool.updatePathLine();
		});

		waypointSphere.addEventListener("drop", () => {
			this.tool.dispatchEvent({
				type: "waypoint_moved",
				waypoint: this,
			});
		});

		waypointSphere.addEventListener("mouseover", e => {
			e.object.material.emissive.setHex(0x113355);
		});

		waypointSphere.addEventListener("mouseleave", e => {
			this.tool.updateSelectionVisuals();
		});
	}

	installRemovalHandlers(){
		const removeWaypoint = e => {
			if(e.button !== THREE.MOUSE.RIGHT){
				return;
			}

			if(e.consume){
				e.consume();
			}

			if(e.event){
				e.event.preventDefault();
			}

			this.tool.ignoreNextRightClickFinish = true;
			this.tool.removeWaypoint(this);
		};

		this.targetSphere.addEventListener("mouseup", removeWaypoint);
		this.waypointSphere.addEventListener("mouseup", removeWaypoint);
	}

	update(){
		const target = this.targetPosition;
		const waypoint = this.waypointPosition;
		const direction = target.clone().sub(waypoint);
		const distance = direction.length();

		this.targetSphere.position.copy(target);
		this.waypointSphere.position.copy(waypoint);

		this.sightLine.position.copy(waypoint);
		this.sightLine.geometry.setPositions([
			0, 0, 0,
			...target.clone().sub(waypoint).toArray(),
		]);
		this.sightLine.geometry.computeBoundingSphere();
		this.sightLine.computeLineDistances();

		this.updateFrustum();

		const labelPosition = waypoint.clone().lerp(target, 0.35);
		labelPosition.z += Math.max(distance * 0.04, 0.35);
		this.label.position.copy(labelPosition);
		this.label.setText(`${this.name.replace("Drone waypoint ", "WP ")} / ${getWaypointActionLabel(this.action)} / ${distance.toFixed(2)} m`);
	}

	updateFrustum(){
		const vertices = this.frustum.geometry.vertices;
		const origin = this.waypointPosition;
		const target = this.targetPosition;
		const forward = target.clone().sub(origin);
		const distance = forward.length();

		vertices.length = 0;

		if(distance === 0){
			this.frustum.geometry.verticesNeedUpdate = true;
			return;
		}

		forward.normalize();

		let right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 0, 1));
		if(right.lengthSq() < 0.0001){
			right = new THREE.Vector3(1, 0, 0);
		}
		right.normalize();

		const up = new THREE.Vector3().crossVectors(right, forward).normalize();
		const frustumDistance = Math.min(distance * 0.45, 3.0);
		const halfSize = Math.max(frustumDistance * 0.35, 0.25);
		const center = origin.clone().add(forward.clone().multiplyScalar(frustumDistance));

		const corners = [
			center.clone().add(right.clone().multiplyScalar(halfSize)).add(up.clone().multiplyScalar(halfSize)),
			center.clone().add(right.clone().multiplyScalar(-halfSize)).add(up.clone().multiplyScalar(halfSize)),
			center.clone().add(right.clone().multiplyScalar(-halfSize)).add(up.clone().multiplyScalar(-halfSize)),
			center.clone().add(right.clone().multiplyScalar(halfSize)).add(up.clone().multiplyScalar(-halfSize)),
		];

		for(const corner of corners){
			vertices.push(origin.clone(), corner);
		}

		for(let i = 0; i < corners.length; i++){
			vertices.push(corners[i], corners[(i + 1) % corners.length]);
		}

		this.frustum.geometry.verticesNeedUpdate = true;
		this.frustum.geometry.computeBoundingSphere();
	}

	setResolution(width, height){
		this.sightLine.material.resolution.set(width, height);
	}

	setMarkerScale(camera, width, height, sceneScale = 1, zoomBoost = 1, markerScaleFactor = 1){
		const scaleAt = (position, pixels, maxBase = 0.85, maxDistanceRatio = 0.045) => {
			const distance = Math.max(camera.position.distanceTo(position), camera.near * 8, 0.2);
			const screenPixels = pixels * sceneScale * zoomBoost * markerScaleFactor;
			const projected = Utils.projectedRadius(1, camera, distance, width, height);

			if(projected === 0 || !Number.isFinite(projected)){
				return 0.04 * sceneScale * markerScaleFactor;
			}

			const minWorldSize = 0.018 * sceneScale * markerScaleFactor;
			const maxWorldSize = Math.max(maxBase * sceneScale * zoomBoost * markerScaleFactor, distance * maxDistanceRatio * markerScaleFactor);

			return THREE.Math.clamp(screenPixels / projected, minWorldSize, maxWorldSize);
		};

		const targetScale = scaleAt(this.targetPosition, 6);
		this.targetSphere.scale.set(targetScale, targetScale, targetScale);

		const waypointScale = scaleAt(this.waypointPosition, 7, 0.42, 0.024);
		this.waypointSphere.scale.set(waypointScale, waypointScale, waypointScale);

		const labelScale = scaleAt(this.label.position, 58);
		this.label.scale.set(labelScale, labelScale, labelScale);
	}
}

export class DroneWaypointTool extends EventDispatcher{
	constructor(viewer){
		super();

		this.viewer = viewer;
		this.scene = new THREE.Scene();
		this.scene.name = "scene_drone_waypoints";
		this.waypoints = [];
		this.offsetDistance = 5;
		this.geometryRouteType = "box";
		this.geometryRouteSpacing = 5;
		this.lastGeometryRouteSummary = null;
		this.geometrySelectionActive = false;
		this.geometrySelectionMouseDown = new THREE.Vector2();
		this.geometrySelectionTouch = null;
		this.geometrySelectionPoints = [];
		this.geometrySelectionMarkers = [];
		this.geometrySelectionEdges = [];
		this.geometrySelectionMesh = null;
		this.geometrySelectionVolume = null;
		this.geometryTransformObject = null;
		this.geometryTransformBasePoints = [];
		this.geometryTransformApplying = false;
		this.markerScaleFactor = 0.18;
		this.temporaryPointZoomEnabled = false;
		this.temporaryPointZoomFactor = 2.0;
		this.temporaryPointZoomOriginalSizes = new Map();
		this.active = false;
		this.mouseDown = new THREE.Vector2();
		this.mouseDownButton = null;
		this.touchTap = null;
		this.touchDragMarker = null;
		this.suspendedTouchControls = null;
		this.pendingTouchWaypoint = null;
		this.lastTouchTap = {
			time: 0,
			position: new THREE.Vector2(),
		};
		this.skipCurrentTouchTap = false;
		this.consumeCurrentTouch = false;
		this.lastTouchHandledAt = 0;
		this.ignoreNextRightClickFinish = false;
		this.pathSegments = [];
		this.selectedWaypoint = null;
		this.insertionMode = "normal";
		this.surfaceScanActive = false;
		this.surfaceScanMouseDown = new THREE.Vector2();
		this.surfaceScanTouch = null;
		this.surfaceScanSamples = [];
		this.surfaceScanObservationSamples = [];
		this.light = new THREE.PointLight(0xffffff, 1.0);
		this.touchEventOptions = {capture: true, passive: false};

		this.scene.add(this.light);
		this.viewer.inputHandler.registerInteractiveScene(this.scene);

		this.onMouseDown = this.onMouseDown.bind(this);
		this.onMouseUp = this.onMouseUp.bind(this);
		this.onTouchStart = this.onTouchStart.bind(this);
		this.onTouchMove = this.onTouchMove.bind(this);
		this.onTouchEnd = this.onTouchEnd.bind(this);
		this.onKeyDown = this.onKeyDown.bind(this);
		this.onSurfaceScanMouseDown = this.onSurfaceScanMouseDown.bind(this);
		this.onSurfaceScanMouseUp = this.onSurfaceScanMouseUp.bind(this);
		this.onSurfaceScanTouchStart = this.onSurfaceScanTouchStart.bind(this);
		this.onSurfaceScanTouchMove = this.onSurfaceScanTouchMove.bind(this);
		this.onSurfaceScanTouchEnd = this.onSurfaceScanTouchEnd.bind(this);
		this.onSurfaceScanKeyDown = this.onSurfaceScanKeyDown.bind(this);
		this.onGeometrySelectionMouseDown = this.onGeometrySelectionMouseDown.bind(this);
		this.onGeometrySelectionMouseUp = this.onGeometrySelectionMouseUp.bind(this);
		this.onGeometrySelectionTouchStart = this.onGeometrySelectionTouchStart.bind(this);
		this.onGeometrySelectionTouchEnd = this.onGeometrySelectionTouchEnd.bind(this);
		this.onGeometrySelectionKeyDown = this.onGeometrySelectionKeyDown.bind(this);

		viewer.addEventListener("render.pass.perspective_overlay", this.render.bind(this));
		viewer.addEventListener("update", this.update.bind(this));
		viewer.addEventListener("cancel_insertions", () => {
			this.stopInsertion();
			this.stopSurfaceScan();
			this.stopGeometryRouteSelection();
		});
	}

	getVisiblePointCloudBox(){
		const scene = this.viewer.scene;
		const box = new THREE.Box3();
		let hasBox = false;

		for(const pointcloud of scene.pointclouds || []){
			if(!pointcloud.visible){
				continue;
			}

			const pointcloudBox = this.viewer.getBoundingBox([pointcloud]);

			if(!pointcloudBox.isEmpty()){
				box.union(pointcloudBox);
				hasBox = true;
			}
		}

		for(const pointcloud of scene.localPointclouds || []){
			if(!pointcloud.visible){
				continue;
			}

			pointcloud.updateMatrixWorld(true);
			const pointcloudBox = new THREE.Box3().setFromObject(pointcloud);

			if(!pointcloudBox.isEmpty()){
				box.union(pointcloudBox);
				hasBox = true;
			}
		}

		return hasBox ? box : null;
	}

	getSceneMetrics(){
		const box = this.getVisiblePointCloudBox();

		if(!box){
			return {
				scale: 1,
				diagonal: 1,
				center: new THREE.Vector3(),
			};
		}

		const diagonal = box.getSize(new THREE.Vector3()).length();
		const scale = 0.82 + Math.log10(Math.max(diagonal, 1)) * 0.13;

		return {
			scale: THREE.Math.clamp(scale, 0.75, 1.35),
			diagonal: Math.max(diagonal, 1),
			center: box.getCenter(new THREE.Vector3()),
		};
	}

	getMarkerZoomBoost(sceneDiagonal){
		const viewRadius = this.viewer.scene.view.radius || 1;
		const zoomRatio = viewRadius / Math.max(sceneDiagonal * 0.18, 1);
		const boost = 1 + Math.log2(Math.max(zoomRatio, 1)) * 0.38;

		return THREE.Math.clamp(boost, 1, 2.6);
	}

	setOffsetDistance(value){
		const nextValue = Math.max(0.1, Number(value));

		if(nextValue === this.offsetDistance || !Number.isFinite(nextValue)){
			return;
		}

		this.offsetDistance = nextValue;
		this.dispatchEvent({
			type: "offset_changed",
			distance: this.offsetDistance,
		});
	}

	setGeometryRouteType(type){
		const nextType = type === "cylinder" ? "cylinder" : "box";

		if(this.geometryRouteType === nextType){
			return;
		}

		this.geometryRouteType = nextType;

		if(this.geometrySelectionActive || this.geometrySelectionPoints.length > 0 || this.geometrySelectionVolume){
			this.clearGeometryRouteSelection();
		}

		this.dispatchEvent({
			type: "geometry_route_config_changed",
			geometryType: this.geometryRouteType,
			spacing: this.geometryRouteSpacing,
		});
	}

	setGeometryRouteSpacing(value){
		const nextValue = Math.max(0.2, Number(value));

		if(nextValue === this.geometryRouteSpacing || !Number.isFinite(nextValue)){
			return;
		}

		this.geometryRouteSpacing = nextValue;
		this.dispatchEvent({
			type: "geometry_route_config_changed",
			geometryType: this.geometryRouteType,
			spacing: this.geometryRouteSpacing,
		});
	}

	getGeometryRouteConfig(){
		return {
			geometryType: this.geometryRouteType,
			spacing: this.geometryRouteSpacing,
		};
	}

	setMarkerScaleFactor(value){
		const nextValue = THREE.Math.clamp(Number(value), 0.25, 2.0);

		if(nextValue === this.markerScaleFactor || !Number.isFinite(nextValue)){
			return;
		}

		this.markerScaleFactor = nextValue;
		this.dispatchEvent({
			type: "marker_scale_changed",
			scale: this.markerScaleFactor,
		});
	}

	getPointCloudMaterials(){
		const scene = this.viewer.scene;
		const pointclouds = [
			...(scene.pointclouds || []),
			...(scene.localPointclouds || []),
		];
		const materials = [];
		const seen = new Set();

		const addMaterial = material => {
			if(Array.isArray(material)){
				for(const item of material){
					addMaterial(item);
				}
				return;
			}

			if(!material || seen.has(material) || !Number.isFinite(Number(material.size))){
				return;
			}

			seen.add(material);
			materials.push(material);
		};

		for(const pointcloud of pointclouds){
			if(pointcloud){
				addMaterial(pointcloud.material);
			}
		}

		return materials;
	}

	applyTemporaryPointZoom(){
		if(!this.temporaryPointZoomEnabled){
			this.restoreTemporaryPointZoom();
			return;
		}

		for(const material of this.getPointCloudMaterials()){
			if(!this.temporaryPointZoomOriginalSizes.has(material)){
				this.temporaryPointZoomOriginalSizes.set(material, material.size);
			}

			const originalSize = this.temporaryPointZoomOriginalSizes.get(material);
			material.size = originalSize * this.temporaryPointZoomFactor;
			material.needsUpdate = true;
		}
	}

	restoreTemporaryPointZoom(){
		for(const [material, originalSize] of this.temporaryPointZoomOriginalSizes){
			if(material && Number.isFinite(Number(originalSize))){
				material.size = originalSize;
				material.needsUpdate = true;
			}
		}

		this.temporaryPointZoomOriginalSizes.clear();
	}

	setTemporaryPointZoomEnabled(enabled){
		const nextEnabled = enabled === true;

		if(this.temporaryPointZoomEnabled === nextEnabled){
			if(nextEnabled){
				this.applyTemporaryPointZoom();
			}else{
				this.restoreTemporaryPointZoom();
			}
			return;
		}

		this.temporaryPointZoomEnabled = nextEnabled;

		if(nextEnabled){
			this.applyTemporaryPointZoom();
		}else{
			this.restoreTemporaryPointZoom();
		}

		this.dispatchEvent({
			type: "temporary_point_zoom_changed",
			enabled: this.temporaryPointZoomEnabled,
			factor: this.temporaryPointZoomFactor,
		});
	}

	setTemporaryPointZoomFactor(value){
		const nextValue = THREE.Math.clamp(Number(value), 1.0, 5.0);

		if(!Number.isFinite(nextValue) || nextValue === this.temporaryPointZoomFactor){
			return;
		}

		this.temporaryPointZoomFactor = nextValue;

		if(this.temporaryPointZoomEnabled){
			this.applyTemporaryPointZoom();
		}

		this.dispatchEvent({
			type: "temporary_point_zoom_changed",
			enabled: this.temporaryPointZoomEnabled,
			factor: this.temporaryPointZoomFactor,
		});
	}

	disableTemporaryPointZoom(){
		this.setTemporaryPointZoomEnabled(false);
	}

	isWaypointModeActive(){
		return this.active || this.surfaceScanActive;
	}

	startWaypointMode(){
		if(this.insertionMode === "surface"){
			this.startSurfaceScan();
		}else{
			this.startInsertion();
		}
	}

	stopWaypointMode(){
		this.stopInsertion();
		this.stopSurfaceScan();
	}

	toggleWaypointMode(){
		if(this.isWaypointModeActive()){
			this.stopWaypointMode();
		}else{
			this.startWaypointMode();
		}
	}

	setInsertionMode(mode){
		const nextMode = mode === "surface" ? "surface" : "normal";

		if(nextMode === this.insertionMode){
			return;
		}

		const wasActive = this.isWaypointModeActive();

		if(wasActive){
			this.stopWaypointMode();
		}

		this.insertionMode = nextMode;
		this.dispatchEvent({
			type: "insertion_mode_changed",
			mode: this.insertionMode,
		});

		if(wasActive){
			this.startWaypointMode();
		}
	}

	startInsertion(){
		if(this.active){
			return;
		}

		this.insertionMode = "normal";

		this.viewer.dispatchEvent({
			type: "cancel_insertions",
		});
		this.deselectGeometryTransform();

		const domElement = this.viewer.renderer.domElement;
		this.clearPendingTouchWaypoint();
		domElement.addEventListener("mousedown", this.onMouseDown, false);
		domElement.addEventListener("mouseup", this.onMouseUp, false);
		domElement.addEventListener("touchstart", this.onTouchStart, this.touchEventOptions);
		domElement.addEventListener("touchmove", this.onTouchMove, this.touchEventOptions);
		domElement.addEventListener("touchend", this.onTouchEnd, this.touchEventOptions);
		domElement.addEventListener("touchcancel", this.onTouchEnd, this.touchEventOptions);
		domElement.addEventListener("keydown", this.onKeyDown, false);
		domElement.focus();

		this.active = true;
		this.dispatchEvent({type: "insertion_started"});

		this.viewer.postMessage(
			"UAV打点：鼠标左键或单指轻点新增，右键或长按航点删除，右键空白处结束。",
			{duration: 3500}
		);
	}

	stopInsertion(){
		if(!this.active){
			return;
		}

		const domElement = this.viewer.renderer.domElement;
		domElement.removeEventListener("mousedown", this.onMouseDown, false);
		domElement.removeEventListener("mouseup", this.onMouseUp, false);
		domElement.removeEventListener("touchstart", this.onTouchStart, this.touchEventOptions);
		domElement.removeEventListener("touchmove", this.onTouchMove, this.touchEventOptions);
		domElement.removeEventListener("touchend", this.onTouchEnd, this.touchEventOptions);
		domElement.removeEventListener("touchcancel", this.onTouchEnd, this.touchEventOptions);
		domElement.removeEventListener("keydown", this.onKeyDown, false);

		this.active = false;
		this.touchTap = null;
		this.skipCurrentTouchTap = false;
		this.consumeCurrentTouch = false;
		this.releaseTouchControls();
		this.lastTouchTap.time = 0;
		this.clearPendingTouchWaypoint();
		this.ignoreNextRightClickFinish = false;
		this.disableTemporaryPointZoom();
		this.dispatchEvent({type: "insertion_finished"});
	}

	startSurfaceScan(){
		if(this.surfaceScanActive){
			return;
		}

		this.insertionMode = "surface";

		this.viewer.dispatchEvent({
			type: "cancel_insertions",
		});
		this.deselectGeometryTransform();

		const domElement = this.viewer.renderer.domElement;
		domElement.addEventListener("mousedown", this.onSurfaceScanMouseDown, false);
		domElement.addEventListener("mouseup", this.onSurfaceScanMouseUp, false);
		domElement.addEventListener("touchstart", this.onSurfaceScanTouchStart, this.touchEventOptions);
		domElement.addEventListener("touchmove", this.onSurfaceScanTouchMove, this.touchEventOptions);
		domElement.addEventListener("touchend", this.onSurfaceScanTouchEnd, this.touchEventOptions);
		domElement.addEventListener("touchcancel", this.onSurfaceScanTouchEnd, this.touchEventOptions);
		domElement.addEventListener("keydown", this.onSurfaceScanKeyDown, false);
		domElement.focus();

		this.surfaceScanActive = true;
		this.dispatchEvent({type: "surface_scan_started"});
		this.viewer.postMessage("精细面点：点击表面位置自动拟合周围点云平面；右键或确认按钮生成 UAV 航点。", {duration: 4500});
	}

	stopSurfaceScan(){
		if(!this.surfaceScanActive){
			return;
		}

		const domElement = this.viewer.renderer.domElement;
		domElement.removeEventListener("mousedown", this.onSurfaceScanMouseDown, false);
		domElement.removeEventListener("mouseup", this.onSurfaceScanMouseUp, false);
		domElement.removeEventListener("touchstart", this.onSurfaceScanTouchStart, this.touchEventOptions);
		domElement.removeEventListener("touchmove", this.onSurfaceScanTouchMove, this.touchEventOptions);
		domElement.removeEventListener("touchend", this.onSurfaceScanTouchEnd, this.touchEventOptions);
		domElement.removeEventListener("touchcancel", this.onSurfaceScanTouchEnd, this.touchEventOptions);
		domElement.removeEventListener("keydown", this.onSurfaceScanKeyDown, false);

		this.surfaceScanActive = false;
		this.surfaceScanTouch = null;
		this.clearSurfaceScanSamples();
		this.disableTemporaryPointZoom();
		this.dispatchEvent({type: "surface_scan_finished"});
	}

	onSurfaceScanMouseDown(e){
		if(e.button !== THREE.MOUSE.LEFT){
			return;
		}

		this.surfaceScanMouseDown.copy(this.eventToMouse(e));
	}

	onSurfaceScanMouseUp(e){
		if(e.button === THREE.MOUSE.RIGHT){
			if(!this.confirmSurfaceScanGroup()){
				this.stopSurfaceScan();
			}
			e.preventDefault();
			return;
		}

		if(e.button !== THREE.MOUSE.LEFT){
			return;
		}

		const mouse = this.eventToMouse(e);

		if(mouse.distanceTo(this.surfaceScanMouseDown) > 4){
			return;
		}

		if(this.addSurfaceScanSampleAtMouse(mouse)){
			e.preventDefault();
		}
	}

	onSurfaceScanTouchStart(e){
		if(e.touches.length !== 1){
			this.surfaceScanTouch = null;
			return;
		}

		const touch = e.touches[0];
		const mouse = this.touchToMouse(touch);
		const markerHit = this.getWaypointMarkerAtMouse(mouse);

		this.surfaceScanMouseDown.copy(mouse);
		this.surfaceScanTouch = {
			identifier: touch.identifier,
			start: mouse.clone(),
			current: mouse.clone(),
			startTime: Date.now(),
			moved: false,
			dragging: false,
			markerHit,
			dragMarker: markerHit ? {
				identifier: touch.identifier,
				start: mouse.clone(),
				current: mouse.clone(),
				waypoint: markerHit.waypoint,
				marker: markerHit.marker,
				dragging: false,
				startWaypointPosition: markerHit.waypoint.waypointPosition.clone(),
				right: null,
				up: null,
				metersPerPixel: 1,
			} : null,
		};

		if(markerHit){
			this.selectWaypoint(markerHit.waypoint);
			this.consumeTouchEvent(e);
		}
	}

	onSurfaceScanTouchMove(e){
		if(!this.surfaceScanTouch){
			return;
		}

		if(e.touches.length !== 1){
			this.surfaceScanTouch = null;
			return;
		}

		const touch = this.getTrackedTouch(e.touches, this.surfaceScanTouch.identifier);

		if(!touch){
			this.surfaceScanTouch = null;
			return;
		}

		const mouse = this.touchToMouse(touch);
		this.surfaceScanTouch.current.copy(mouse);

		if(mouse.distanceTo(this.surfaceScanTouch.start) > TOUCH_TAP_MAX_DISTANCE){
			this.surfaceScanTouch.moved = true;
		}

		if(this.surfaceScanTouch.markerHit){
			if(this.surfaceScanTouch.moved && this.surfaceScanTouch.dragMarker){
				this.surfaceScanTouch.dragging = true;
				this.surfaceScanTouch.dragMarker.dragging = true;
				this.surfaceScanTouch.dragMarker.current.copy(mouse);
				this.applyTouchMarkerDrag(this.surfaceScanTouch.dragMarker, mouse);
				this.lastTouchHandledAt = Date.now();
			}

			this.consumeTouchEvent(e);
		}
	}

	onSurfaceScanTouchEnd(e){
		if(e.touches.length > 0 || !e.changedTouches || e.changedTouches.length === 0){
			this.surfaceScanTouch = null;
			return;
		}

		const tracked = this.surfaceScanTouch;
		const touch = tracked
			? this.getTrackedTouch(e.changedTouches, tracked.identifier)
			: e.changedTouches[0];

		if(!touch){
			this.surfaceScanTouch = null;
			return;
		}

		const mouse = this.touchToMouse(touch);
		const duration = tracked ? Date.now() - tracked.startTime : 0;
		const movement = tracked
			? Math.max(mouse.distanceTo(tracked.start), tracked.current.distanceTo(tracked.start))
			: mouse.distanceTo(this.surfaceScanMouseDown);

		this.surfaceScanTouch = null;

		if(tracked && tracked.markerHit){
			if(tracked.dragging){
				this.dispatchEvent({
					type: "waypoint_moved",
					waypoint: tracked.markerHit.waypoint,
				});
				this.lastTouchHandledAt = Date.now();
			}else if(duration >= TOUCH_LONG_PRESS_DURATION && movement <= TOUCH_TAP_MAX_DISTANCE && this.removeWaypoint(tracked.markerHit.waypoint)){
				this.lastTouchHandledAt = Date.now();
				this.viewer.postMessage("Removed UAV waypoint.", {duration: 1200});
			}

			this.consumeTouchEvent(e);
			return;
		}

		if(movement <= TOUCH_TAP_MAX_DISTANCE){
			this.addSurfaceScanSampleAtMouse(mouse);
			this.lastTouchHandledAt = Date.now();
			this.consumeTouchEvent(e);
		}
	}

	onSurfaceScanKeyDown(e){
		const undoLast = (e.keyCode === 90 && (e.ctrlKey || e.metaKey)) || e.keyCode === 8;

		if(e.keyCode === 13){
			this.confirmSurfaceScanGroup();
			e.preventDefault();
			return;
		}

		if(e.keyCode === 27){
			this.stopSurfaceScan();
			e.preventDefault();
			return;
		}

		if(undoLast && this.removeLastSurfaceScanSample()){
			e.preventDefault();
		}
	}

	addSurfaceScanSampleAtMouse(mouse){
		const I = Utils.getMousePointCloudIntersection(
			mouse,
			this.viewer.scene.getActiveCamera(),
			this.viewer,
			this.viewer.scene.pointclouds,
			{pickClipped: true}
		);

		if(!I){
			this.viewer.postMessage("未在点击位置找到点云表面。", {duration: 1400});
			return false;
		}

		const position = I.location.clone();
		const localSurface = this.estimateLocalSurface(position, I.pointcloud);
		const marker = makeSphere(SURFACE_SAMPLE_COLOR);
		marker.name = `Surface scan sample ${this.surfaceScanSamples.length + 1}`;
		marker.position.copy(position);
		this.scene.add(marker);

		const sample = {
			position,
			marker,
			confirmed: false,
			waypoint: null,
			connector: null,
			normal: localSurface ? localSurface.normal.clone() : null,
			localSurfacePointCount: localSurface ? localSurface.count : 0,
		};
		this.surfaceScanSamples.push(sample);
		this.surfaceScanObservationSamples.push(sample);
		this.updateSurfaceScanSamples();

		return true;
	}

	updateSurfaceSampleConnector(sample){
		if(!sample || !sample.connector || !sample.waypoint){
			return;
		}

		const end = sample.waypoint.waypointPosition;
		sample.connector.position.copy(sample.position);
		sample.connector.geometry.setPositions([
			0, 0, 0,
			...end.clone().sub(sample.position).toArray(),
		]);
		sample.connector.geometry.computeBoundingSphere();
		sample.connector.computeLineDistances();
	}

	attachSurfaceSampleConnector(sample, waypoint){
		if(!sample || !waypoint){
			return;
		}

		if(!sample.connector){
			sample.connector = makeLine(SURFACE_CONNECTOR_COLOR, 1.2, true);
			sample.connector.name = "Surface scan connector";
			this.scene.add(sample.connector);
		}

		sample.waypoint = waypoint;
		this.updateSurfaceSampleConnector(sample);
	}

	removeSurfaceScanSample(sample){
		if(!sample){
			return false;
		}

		this.scene.remove(sample.marker);

		if(sample.connector){
			this.scene.remove(sample.connector);
			sample.connector = null;
		}

		this.surfaceScanSamples = this.surfaceScanSamples.filter(item => item !== sample);
		this.surfaceScanObservationSamples = this.surfaceScanObservationSamples.filter(item => item !== sample);

		return true;
	}

	removeLastSurfaceScanSample(){
		const sample = this.surfaceScanSamples.pop();

		if(!sample){
			return false;
		}

		this.removeSurfaceScanSample(sample);
		this.updateSurfaceScanSamples();

		return true;
	}

	clearSurfaceScanSamples(){
		const samples = [...this.surfaceScanSamples];

		for(const sample of samples){
			this.removeSurfaceScanSample(sample);
		}

		this.updateSurfaceScanSamples();
	}

	clearSurfaceScanObservations(){
		const samples = [...this.surfaceScanObservationSamples];

		for(const sample of samples){
			this.removeSurfaceScanSample(sample);
		}

		this.updateSurfaceScanSamples();
	}

	getSurfaceFitRadius(pointcloud = null){
		const metrics = this.getSceneMetrics();
		const spacing = pointcloud && Number.isFinite(pointcloud.spacing) ? pointcloud.spacing : 0;
		const bySpacing = spacing > 0 ? spacing * 10 : 0;
		const byOffset = Math.max(this.offsetDistance * 0.35, 0.25);
		const byScene = metrics.diagonal * 0.006;

		return THREE.Math.clamp(Math.max(bySpacing, byOffset, byScene), metrics.diagonal * 0.0015, metrics.diagonal * 0.04);
	}

	collectNeighborhoodPoints(center, sourcePointcloud = null, radius = this.getSurfaceFitRadius(sourcePointcloud)){
		const radiusSq = radius * radius;
		const points = [];
		const maxPoints = 2400;
		const sourcePointclouds = sourcePointcloud
			? [sourcePointcloud]
			: [...(this.viewer.scene.pointclouds || []), ...(this.viewer.scene.localPointclouds || [])];

		const addPoint = position => {
			if(position.distanceToSquared(center) <= radiusSq){
				points.push(position.clone());
			}
		};

		for(const pointcloud of sourcePointclouds){
			if(!pointcloud || pointcloud.visible === false || points.length >= maxPoints){
				continue;
			}

			if(pointcloud.isLocalLasPointCloud && pointcloud.geometry){
				const positions = pointcloud.geometry.getAttribute("position");

				if(!positions){
					continue;
				}

				const step = Math.max(1, Math.ceil(positions.count / 12000));
				const position = new THREE.Vector3();

				for(let i = 0; i < positions.count && points.length < maxPoints; i += step){
					position.fromBufferAttribute(positions, i).applyMatrix4(pointcloud.matrixWorld);
					addPoint(position);
				}

				continue;
			}

			for(const node of pointcloud.visibleNodes || []){
				if(points.length >= maxPoints || !node.sceneNode || !node.geometryNode || !node.geometryNode.geometry){
					continue;
				}

				const sphere = node.getBoundingSphere ? node.getBoundingSphere().clone() : null;
				if(sphere){
					sphere.applyMatrix4(node.sceneNode.matrixWorld);
					if(sphere.center.distanceTo(center) > sphere.radius + radius){
						continue;
					}
				}

				const positions = node.geometryNode.geometry.getAttribute && node.geometryNode.geometry.getAttribute("position");
				if(!positions){
					continue;
				}

				const step = Math.max(1, Math.ceil(positions.count / 5000));
				const position = new THREE.Vector3();

				for(let i = 0; i < positions.count && points.length < maxPoints; i += step){
					position.fromBufferAttribute(positions, i).applyMatrix4(node.sceneNode.matrixWorld);
					addPoint(position);
				}
			}
		}

		return points;
	}

	fitNormalFromPoints(points){
		if(!points || points.length < 3){
			return null;
		}

		const centroid = new THREE.Vector3();
		for(const point of points){
			centroid.add(point);
		}
		centroid.divideScalar(points.length);

		let xx = 0;
		let xy = 0;
		let xz = 0;
		let yy = 0;
		let yz = 0;
		let zz = 0;

		for(const point of points){
			const x = point.x - centroid.x;
			const y = point.y - centroid.y;
			const z = point.z - centroid.z;

			xx += x * x;
			xy += x * y;
			xz += x * z;
			yy += y * y;
			yz += y * z;
			zz += z * z;
		}

		const matrix = [
			[xx, xy, xz],
			[xy, yy, yz],
			[xz, yz, zz],
		];
		const eigenvectors = [
			[1, 0, 0],
			[0, 1, 0],
			[0, 0, 1],
		];

		for(let iteration = 0; iteration < 12; iteration++){
			let p = 0;
			let q = 1;
			let max = Math.abs(matrix[0][1]);

			for(const [a, b] of [[0, 2], [1, 2]]){
				const value = Math.abs(matrix[a][b]);
				if(value > max){
					max = value;
					p = a;
					q = b;
				}
			}

			if(max < 1e-9){
				break;
			}

			const theta = (matrix[q][q] - matrix[p][p]) / (2 * matrix[p][q]);
			const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
			const c = 1 / Math.sqrt(t * t + 1);
			const s = t * c;
			const app = matrix[p][p];
			const aqq = matrix[q][q];
			const apq = matrix[p][q];

			matrix[p][p] = app - t * apq;
			matrix[q][q] = aqq + t * apq;
			matrix[p][q] = 0;
			matrix[q][p] = 0;

			for(let k = 0; k < 3; k++){
				if(k === p || k === q){
					continue;
				}

				const akp = matrix[k][p];
				const akq = matrix[k][q];
				matrix[k][p] = c * akp - s * akq;
				matrix[p][k] = matrix[k][p];
				matrix[k][q] = s * akp + c * akq;
				matrix[q][k] = matrix[k][q];
			}

			for(let k = 0; k < 3; k++){
				const vkp = eigenvectors[k][p];
				const vkq = eigenvectors[k][q];
				eigenvectors[k][p] = c * vkp - s * vkq;
				eigenvectors[k][q] = s * vkp + c * vkq;
			}
		}

		let minIndex = 0;
		if(matrix[1][1] < matrix[minIndex][minIndex]){
			minIndex = 1;
		}
		if(matrix[2][2] < matrix[minIndex][minIndex]){
			minIndex = 2;
		}

		const normal = new THREE.Vector3(
			eigenvectors[0][minIndex],
			eigenvectors[1][minIndex],
			eigenvectors[2][minIndex]
		);

		if(normal.lengthSq() < 1e-9){
			return null;
		}

		return {
			normal: normal.normalize(),
			centroid,
			count: points.length,
		};
	}

	estimateLocalSurface(position, pointcloud = null){
		const points = this.collectNeighborhoodPoints(position, pointcloud);
		const fit = this.fitNormalFromPoints(points);

		if(!fit){
			return null;
		}

		const sceneCenter = this.getSceneMetrics().center;
		const outward = position.clone().sub(sceneCenter);

		if(outward.lengthSq() > 0 && fit.normal.dot(outward) < 0){
			fit.normal.multiplyScalar(-1);
		}

		return fit;
	}

	computeSurfaceScanResult(){
		const positions = this.surfaceScanSamples.map(sample => sample.position);

		if(positions.length === 0){
			return null;
		}

		const centroid = new THREE.Vector3();
		for(const position of positions){
			centroid.add(position);
		}
		centroid.divideScalar(positions.length);

		let normal = new THREE.Vector3();
		let normalCount = 0;

		for(const sample of this.surfaceScanSamples){
			if(!sample.normal){
				continue;
			}

			const sampleNormal = sample.normal.clone();

			if(normalCount > 0 && normal.dot(sampleNormal) < 0){
				sampleNormal.multiplyScalar(-1);
			}

			normal.add(sampleNormal);
			normalCount++;
		}

		if(normal.lengthSq() > 0.000001){
			normal.normalize();
		}

		let bestArea = 0;

		if(normal.lengthSq() < 0.000001 && positions.length >= 3){
			for(let i = 0; i < positions.length - 2; i++){
				for(let j = i + 1; j < positions.length - 1; j++){
					for(let k = j + 1; k < positions.length; k++){
						const a = positions[j].clone().sub(positions[i]);
						const b = positions[k].clone().sub(positions[i]);
						const candidate = new THREE.Vector3().crossVectors(a, b);
						const area = candidate.lengthSq();

						if(area > bestArea){
							bestArea = area;
							normal.copy(candidate);
						}
					}
				}
			}
		}

		if(normal.lengthSq() < 0.000001){
			return null;
		}

		normal.normalize();

		const camera = this.viewer.scene.getActiveCamera();
		const viewSide = camera && camera.position
			? camera.position.clone().sub(centroid)
			: new THREE.Vector3();
		if(viewSide.lengthSq() > 0 && normal.dot(viewSide) < 0){
			normal.multiplyScalar(-1);
		}

		return {
			targetPosition: centroid,
			waypointPosition: centroid.clone().add(normal.clone().multiplyScalar(this.offsetDistance)),
			normal,
		};
	}

	projectWaypointToSurfaceConstraint(waypoint, candidatePosition){
		const constraint = waypoint && waypoint.surfaceScanConstraint;

		if(!constraint){
			return candidatePosition;
		}

		const normal = constraint.normal.clone().normalize();
		let distance = candidatePosition.clone().sub(constraint.center).dot(normal);
		const minDistance = Math.max(0.2, this.offsetDistance * 0.05);

		distance = Math.max(distance, minDistance);

		return constraint.center.clone().add(normal.multiplyScalar(distance));
	}

	flipSurfaceConstrainedWaypoint(waypoint = this.selectedWaypoint){
		if(!waypoint || !waypoint.surfaceScanConstraint){
			this.viewer.postMessage("Select a precision waypoint first.", {duration: 1400});
			return false;
		}

		const constraint = waypoint.surfaceScanConstraint;
		const currentOffset = waypoint.waypointPosition.clone().sub(constraint.center);
		const currentDistance = Math.abs(currentOffset.dot(constraint.normal));
		const nextDistance = Math.max(currentDistance, this.offsetDistance, 0.2);

		constraint.normal.multiplyScalar(-1).normalize();
		waypoint.manualWaypoint = true;
		waypoint.waypointPosition.copy(
			constraint.center.clone().add(constraint.normal.clone().multiplyScalar(nextDistance))
		);
		waypoint.update();
		this.updatePathLine();
		this.dispatchEvent({
			type: "waypoint_moved",
			waypoint,
		});
		this.viewer.postMessage("已反向航点到表面另一侧。", {duration: 1400});

		return true;
	}

	updateSurfaceScanSamples(){
		const result = this.computeSurfaceScanResult();
		const count = this.surfaceScanSamples.length;

		if(!result){
			this.dispatchEvent({type: "surface_scan_samples_changed", count});
			if(count > 0){
				this.viewer.postMessage(`已选择 ${count} 个点，局部点云太稀时请再点几个点辅助拟合。`, {duration: 1200});
			}
			return;
		}

		this.dispatchEvent({type: "surface_scan_samples_changed", count});
		this.viewer.postMessage(`已选择 ${count} 个点，已拟合局部面，可确认生成 UAV 航点。`, {duration: 1000});
	}

	confirmSurfaceScanGroup(){
		const result = this.computeSurfaceScanResult();

		if(!result){
			this.viewer.postMessage("还没有拟合出可用平面，请在同一表面附近再选择几个点。", {duration: 1600});
			return false;
		}

		const waypoint = this.addWaypoint(
			result.targetPosition,
			result.waypointPosition,
			true,
			"pass"
		);
		waypoint.precisionRoute = true;
		waypoint.surfaceScanConstraint = {
			center: result.targetPosition.clone(),
			normal: result.normal.clone(),
		};
		for(const sample of this.surfaceScanSamples){
			sample.confirmed = true;
			this.attachSurfaceSampleConnector(sample, waypoint);
		}
		this.surfaceScanSamples = [];
		this.updateSurfaceScanSamples();
		this.updateSelectionVisuals();
		this.disableTemporaryPointZoom();
		this.viewer.postMessage("已按当前视角生成外侧 UAV 航点。", {duration: 1800});

		return true;
	}

	suspendTouchControls(){
		const controls = this.viewer.scene && this.viewer.scene.touchControls;

		if(!controls || this.suspendedTouchControls){
			return;
		}

		this.suspendedTouchControls = {
			controls,
			enabled: controls.enabled,
		};

		if(controls.stop){
			controls.stop();
		}

		if(this.viewer.inputHandler){
			this.viewer.inputHandler.drag = null;
		}

		controls.enabled = false;
	}

	releaseTouchControls(){
		if(!this.suspendedTouchControls){
			return;
		}

		this.suspendedTouchControls.controls.enabled = this.suspendedTouchControls.enabled;
		this.suspendedTouchControls = null;
	}

	selectWaypoint(waypoint){
		const nextWaypoint = this.waypoints.includes(waypoint) ? waypoint : null;

		if(this.selectedWaypoint === nextWaypoint){
			return;
		}

		this.selectedWaypoint = nextWaypoint;
		this.updateSelectionVisuals();
		this.dispatchEvent({
			type: "waypoint_selected",
			waypoint: this.selectedWaypoint,
		});
	}

	updateSelectionVisuals(){
		for(const waypoint of this.waypoints){
			const selected = waypoint === this.selectedWaypoint;
			waypoint.targetSphere.material.color.setHex(TARGET_COLOR);
			waypoint.waypointSphere.material.color.setHex(WAYPOINT_COLOR);
			waypoint.targetSphere.material.emissive.setHex(selected ? 0x331600 : 0x000000);
			waypoint.waypointSphere.material.emissive.setHex(selected ? 0x113355 : 0x000000);
		}
	}

	setWaypointAction(waypoint, action){
		if(!this.waypoints.includes(waypoint)){
			return;
		}

		waypoint.setAction(action);
	}

	consumeTouchEvent(e){
		if(!e){
			return;
		}

		e.preventDefault();

		if(e.stopImmediatePropagation){
			e.stopImmediatePropagation();
		}else if(e.stopPropagation){
			e.stopPropagation();
		}
	}

	focusTouchLocation(mouse){
		const controls = this.viewer.scene && this.viewer.scene.touchControls;

		if(controls && controls.zoomToLocation){
			controls.zoomToLocation(mouse);
		}
	}

	onMouseDown(e){
		if(Date.now() - this.lastTouchHandledAt < 700){
			return;
		}

		const mouse = this.eventToMouse(e);
		this.mouseDown.copy(mouse);
		this.mouseDownButton = e.button;
	}

	onMouseUp(e){
		if(Date.now() - this.lastTouchHandledAt < 700){
			return;
		}

		const mouse = this.eventToMouse(e);
		const movement = mouse.distanceTo(this.mouseDown);

		if(e.button === THREE.MOUSE.RIGHT){
			if(this.ignoreNextRightClickFinish){
				this.ignoreNextRightClickFinish = false;
				e.preventDefault();
				return;
			}

			if(this.removeWaypointAtMouse(mouse)){
				e.preventDefault();
				return;
			}

			if(this.mouseDownButton === THREE.MOUSE.RIGHT && movement <= 4){
				this.stopInsertion();
			}

			return;
		}

		if(e.button !== THREE.MOUSE.LEFT){
			return;
		}

		if(movement > 4){
			return;
		}

		const markerHit = this.getWaypointMarkerAtMouse(mouse);
		if(markerHit){
			this.selectWaypoint(markerHit.waypoint);
			e.preventDefault();
			return;
		}

		const waypoint = this.addWaypointAtMouse(mouse);
		if(waypoint){
			e.preventDefault();
		}
	}

	onTouchStart(e){
		if(e.touches.length !== 1){
			this.touchTap = null;
			this.skipCurrentTouchTap = false;
			return;
		}

		const touch = e.touches[0];
		const mouse = this.touchToMouse(touch);
		const markerHit = this.getWaypointMarkerAtMouse(mouse);
		const now = Date.now();
		const isDoubleTap = this.pendingTouchWaypoint
			&& now - this.lastTouchTap.time <= TOUCH_DOUBLE_TAP_DELAY
			&& mouse.distanceTo(this.lastTouchTap.position) <= TOUCH_DOUBLE_TAP_DISTANCE;

		if(isDoubleTap){
			this.clearPendingTouchWaypoint();
			this.skipCurrentTouchTap = true;
			this.consumeCurrentTouch = true;
			this.lastTouchTap.time = 0;
			this.focusTouchLocation(mouse);
			this.consumeTouchEvent(e);
			this.touchTap = null;
			this.touchDragMarker = null;
			return;
		}else{
			this.skipCurrentTouchTap = false;
			this.consumeCurrentTouch = false;
		}

		if(markerHit){
			this.selectWaypoint(markerHit.waypoint);
			this.clearPendingTouchWaypoint();
			this.suspendTouchControls();
			this.consumeTouchEvent(e);
		}

		this.touchTap = {
			identifier: touch.identifier,
			start: mouse.clone(),
			current: mouse.clone(),
			startTime: Date.now(),
			moved: false,
		};
		this.touchDragMarker = markerHit ? {
			identifier: touch.identifier,
			start: mouse.clone(),
			current: mouse.clone(),
			waypoint: markerHit.waypoint,
			marker: markerHit.marker,
			dragging: false,
			startWaypointPosition: markerHit.waypoint.waypointPosition.clone(),
			right: null,
			up: null,
			metersPerPixel: 1,
		} : null;
	}

	onTouchMove(e){
		if(this.consumeCurrentTouch){
			this.consumeTouchEvent(e);
			return;
		}

		if(!this.touchTap && !this.touchDragMarker){
			return;
		}

		if(e.touches.length !== 1){
			this.touchTap = null;
			this.touchDragMarker = null;
			this.releaseTouchControls();
			return;
		}

		const touch = this.getTrackedTouch(e.touches);
		if(!touch){
			this.touchTap = null;
			this.skipCurrentTouchTap = false;
			this.touchDragMarker = null;
			this.releaseTouchControls();
			return;
		}

		const mouse = this.touchToMouse(touch);

		if(this.touchTap){
			this.touchTap.current.copy(mouse);

			if(mouse.distanceTo(this.touchTap.start) > TOUCH_TAP_MAX_DISTANCE){
				this.touchTap.moved = true;
			}
		}

		if(this.touchDragMarker){
			this.consumeTouchEvent(e);
			this.touchDragMarker.current.copy(mouse);

			if(!this.touchDragMarker.dragging && mouse.distanceTo(this.touchDragMarker.start) > TOUCH_TAP_MAX_DISTANCE){
				this.touchDragMarker.dragging = true;
				this.clearPendingTouchWaypoint();
			}

			if(this.touchDragMarker.dragging){
				this.applyTouchMarkerDrag(this.touchDragMarker, mouse);
				this.lastTouchHandledAt = Date.now();
			}
		}
	}

	onTouchEnd(e){
		if(this.consumeCurrentTouch){
			this.consumeCurrentTouch = false;
			this.consumeTouchEvent(e);
			return;
		}

		if(!this.touchTap && !this.touchDragMarker){
			return;
		}

		const touch = this.getTrackedTouch(e.changedTouches);
		if(!touch || e.touches.length > 0){
			this.touchTap = null;
			this.touchDragMarker = null;
			this.releaseTouchControls();
			return;
		}

		const mouse = this.touchToMouse(touch);
		const touchDragMarker = this.touchDragMarker;
		const touchTap = this.touchTap;
		const duration = touchTap ? Date.now() - touchTap.startTime : 0;
		const movement = touchTap ? Math.max(
			mouse.distanceTo(touchTap.start),
			touchTap.current.distanceTo(touchTap.start)
		) : 0;
		const shouldSkipTap = this.skipCurrentTouchTap;

		this.touchTap = null;
		this.touchDragMarker = null;
		this.skipCurrentTouchTap = false;
		this.releaseTouchControls();

		if(touchDragMarker && touchDragMarker.dragging){
			this.dispatchEvent({
				type: "waypoint_moved",
				waypoint: touchDragMarker.waypoint,
			});
			this.lastTouchHandledAt = Date.now();
			this.consumeTouchEvent(e);
			return;
		}

		if(shouldSkipTap){
			this.lastTouchHandledAt = Date.now();
			e.preventDefault();
			return;
		}

		if(touchDragMarker){
			if(duration >= TOUCH_LONG_PRESS_DURATION && this.removeWaypoint(touchDragMarker.waypoint)){
				this.lastTouchHandledAt = Date.now();
				this.consumeTouchEvent(e);
				this.viewer.postMessage("已删除该 UAV 航点。", {duration: 1200});
			}else{
				this.consumeTouchEvent(e);
			}

			return;
		}

		if(movement > TOUCH_TAP_MAX_DISTANCE){
			return;
		}

		if(duration >= TOUCH_LONG_PRESS_DURATION){
			if(this.removeWaypointAtMouse(mouse)){
				this.lastTouchHandledAt = Date.now();
				e.preventDefault();
				this.viewer.postMessage("已删除该 UAV 航点。", {duration: 1200});
			}

			return;
		}

		this.scheduleTouchWaypoint(mouse);
		e.preventDefault();
	}

	onKeyDown(e){
		const undoLast = (e.keyCode === 90 && (e.ctrlKey || e.metaKey)) || e.keyCode === 8;

		if(!undoLast){
			return;
		}

		if(this.removeLastWaypoint()){
			e.preventDefault();
			this.viewer.postMessage("Removed last drone waypoint.", {duration: 1200});
		}
	}

	eventToMouse(e){
		const rect = this.viewer.renderer.domElement.getBoundingClientRect();

		return new THREE.Vector2(
			e.clientX - rect.left,
			e.clientY - rect.top
		);
	}

	touchToMouse(touch){
		const rect = this.viewer.renderer.domElement.getBoundingClientRect();

		return new THREE.Vector2(
			touch.clientX - rect.left,
			touch.clientY - rect.top
		);
	}

	getTrackedTouch(touches, identifier = null){
		const trackedIdentifier = identifier !== null
			? identifier
			: this.touchTap && this.touchTap.identifier;

		if(trackedIdentifier === null){
			return null;
		}

		for(let i = 0; i < touches.length; i++){
			const touch = touches[i];

			if(touch.identifier === trackedIdentifier){
				return touch;
			}
		}

		return null;
	}

	getWaypointMarkerAtMouse(mouse){
		const domElement = this.viewer.renderer.domElement;
		const camera = this.viewer.scene.getActiveCamera();
		const normalizedMouse = {
			x: (mouse.x / domElement.clientWidth) * 2 - 1,
			y: -(mouse.y / domElement.clientHeight) * 2 + 1,
		};

		const raycaster = new THREE.Raycaster();
		raycaster.setFromCamera(normalizedMouse, camera);

		const markers = [];
		for(const waypoint of this.waypoints){
			markers.push(waypoint.targetSphere, waypoint.waypointSphere);
		}

		const intersections = raycaster.intersectObjects(markers, false);

		for(const intersection of intersections){
			const waypoint = this.getWaypointFromObject(intersection.object);

			if(!waypoint){
				continue;
			}

			return {
				waypoint,
				marker: intersection.object === waypoint.targetSphere ? "target" : "waypoint",
				object: intersection.object,
			};
		}

		return null;
	}

	applyTouchMarkerDrag(drag, mouse){
		const waypoint = drag.waypoint;

		if(drag.marker === "target"){
			const I = Utils.getMousePointCloudIntersection(
				mouse,
				this.viewer.scene.getActiveCamera(),
				this.viewer,
				this.viewer.scene.pointclouds,
				{pickClipped: true}
			);

			if(!I){
				return;
			}

			waypoint.targetPosition.copy(I.location);

			if(!waypoint.manualWaypoint){
				waypoint.waypointPosition.copy(this.computeWaypointPosition(waypoint.targetPosition));
			}
		}else{
			const camera = this.viewer.scene.getActiveCamera();

			if(!drag.right){
				drag.right = new THREE.Vector3()
					.setFromMatrixColumn(camera.matrixWorld, 0)
					.normalize();
				drag.up = new THREE.Vector3()
					.setFromMatrixColumn(camera.matrixWorld, 1)
					.normalize();

				const startDistance = Math.max(
					waypoint.waypointPosition.distanceTo(waypoint.targetPosition),
					this.offsetDistance,
					1
				);
				drag.metersPerPixel = THREE.Math.clamp(startDistance / 180, 0.01, 0.35);
			}

			const dx = mouse.x - drag.start.x;
			const dy = mouse.y - drag.start.y;
			const rightOffset = drag.right.clone().multiplyScalar(dx * drag.metersPerPixel);
			const upOffset = drag.up.clone().multiplyScalar(-dy * drag.metersPerPixel);
			const candidatePosition = drag.startWaypointPosition.clone().add(rightOffset).add(upOffset);

			waypoint.manualWaypoint = true;
			waypoint.waypointPosition.copy(this.projectWaypointToSurfaceConstraint(waypoint, candidatePosition));
		}

		waypoint.update();
		this.updatePathLine();
	}

	clearPendingTouchWaypoint(){
		if(!this.pendingTouchWaypoint){
			return;
		}

		clearTimeout(this.pendingTouchWaypoint.timer);
		this.pendingTouchWaypoint = null;
	}

	scheduleTouchWaypoint(mouse){
		this.clearPendingTouchWaypoint();

		const tapMouse = mouse.clone();
		this.lastTouchTap.time = Date.now();
		this.lastTouchTap.position.copy(tapMouse);
		this.lastTouchHandledAt = Date.now();

		this.pendingTouchWaypoint = {
			mouse: tapMouse,
			timer: setTimeout(() => {
				this.pendingTouchWaypoint = null;

				if(!this.active){
					return;
				}

				const waypoint = this.addWaypointAtMouse(tapMouse);
				if(waypoint){
					this.lastTouchHandledAt = Date.now();
				}
			}, TOUCH_SINGLE_TAP_DELAY),
		};
	}

	getGeometrySelectionRequiredPointCount(type = this.geometryRouteType){
		return type === "cylinder" ? 3 : 5;
	}

	getGeometrySelectionInstruction(type = this.geometryRouteType, pointCount = this.geometrySelectionPoints.length){
		if(type === "cylinder"){
			const steps = ["底面中心", "底面半径点", "高度点"];
			return pointCount >= steps.length ? "圆柱体范围已确认" : `请选择${steps[pointCount]}`;
		}

		if(pointCount < 4){
			return `请选择底面第 ${pointCount + 1} 个点`;
		}

		return pointCount === 4 ? "请选择高度点" : "长方体范围已确认";
	}

	getGeometrySelectionState(){
		const requiredPointCount = this.getGeometrySelectionRequiredPointCount();

		return {
			active: this.geometrySelectionActive,
			geometryType: this.geometryRouteType,
			pointCount: this.geometrySelectionPoints.length,
			requiredPointCount,
			ready: Boolean(this.geometrySelectionVolume && this.geometrySelectionVolume.type === this.geometryRouteType),
			instruction: this.getGeometrySelectionInstruction(),
			volume: this.geometrySelectionVolume,
		};
	}

	dispatchGeometrySelectionChanged(){
		this.dispatchEvent({
			type: "geometry_selection_changed",
			...this.getGeometrySelectionState(),
		});
	}

	getGeometryTransformVertices(volume){
		if(!volume){
			return [];
		}

		if(volume.type === "box"){
			return [...volume.bottom, ...volume.top].map(point => point.clone());
		}

		const vertices = [];
		for(const center of [volume.bottomCenter, volume.topCenter]){
			vertices.push(
				center.clone().add(volume.radialU.clone().multiplyScalar(volume.radius)),
				center.clone().add(volume.radialU.clone().multiplyScalar(-volume.radius)),
				center.clone().add(volume.radialV.clone().multiplyScalar(volume.radius)),
				center.clone().add(volume.radialV.clone().multiplyScalar(-volume.radius))
			);
		}

		return vertices;
	}

	getGeometryTransformBasis(volume){
		if(volume.type === "cylinder"){
			return {
				x: volume.radialU.clone().normalize(),
				y: volume.radialV.clone().normalize(),
				z: volume.axis.clone().normalize(),
			};
		}

		const z = volume.normal.clone().normalize();
		let x = volume.bottom[1].clone().sub(volume.bottom[0]);
		x.addScaledVector(z, -x.dot(z));

		if(x.lengthSq() < 1e-8){
			x.set(1, 0, 0);
			x.addScaledVector(z, -x.dot(z));
		}

		x.normalize();
		const y = new THREE.Vector3().crossVectors(z, x).normalize();

		return {x, y, z};
	}

	detachGeometryTransform(){
		const object = this.geometryTransformObject;

		if(!object){
			return;
		}

		if(this.viewer.inputHandler && this.viewer.inputHandler.isSelected(object)){
			this.viewer.inputHandler.deselect(object);
		}
		if(this.viewer.inputHandler){
			this.viewer.inputHandler.blacklist.delete(object);
		}

		this.scene.remove(object);
		this.geometryTransformObject = null;
		this.geometryTransformBasePoints = [];
		this.geometryTransformApplying = false;
	}

	selectGeometryTransform(){
		const object = this.geometryTransformObject;
		const inputHandler = this.viewer.inputHandler;

		if(!object || !inputHandler){
			return false;
		}

		if(!inputHandler.isSelected(object)){
			inputHandler.deselectAll();
			inputHandler.toggleSelection(object);
		}

		return true;
	}

	isGeometryTransformSelected(){
		const object = this.geometryTransformObject;
		const inputHandler = this.viewer.inputHandler;

		return Boolean(object && inputHandler && inputHandler.isSelected(object));
	}

	toggleGeometryTransform(){
		if(this.isGeometryTransformSelected()){
			this.deselectGeometryTransform();
			return false;
		}

		return this.selectGeometryTransform();
	}

	deselectGeometryTransform(){
		const object = this.geometryTransformObject;
		const inputHandler = this.viewer.inputHandler;

		if(!object || !inputHandler){
			return;
		}

		if(inputHandler.isSelected(object)){
			inputHandler.deselect(object);
		}
		inputHandler.blacklist.delete(object);
	}

	attachGeometryTransform(volume){
		this.detachGeometryTransform();

		if(!volume){
			return;
		}

		if(volume.type === "cylinder"){
			this.geometrySelectionPoints[0].copy(volume.bottomCenter);
			this.geometrySelectionPoints[1].copy(
				volume.bottomCenter.clone().add(volume.radialU.clone().multiplyScalar(volume.radius))
			);
			this.geometrySelectionPoints[2].copy(volume.topCenter);

			for(let i = 0; i < this.geometrySelectionMarkers.length; i++){
				this.geometrySelectionMarkers[i].position.copy(this.geometrySelectionPoints[i]);
			}
		}

		const vertices = this.getGeometryTransformVertices(volume);
		const center = new THREE.Vector3();
		for(const vertex of vertices){
			center.add(vertex);
		}
		center.divideScalar(Math.max(vertices.length, 1));

		const basis = this.getGeometryTransformBasis(volume);
		const rotationMatrix = new THREE.Matrix4().makeBasis(basis.x, basis.y, basis.z);
		const object = new THREE.Object3D();
		object.name = "Geometry route transform";
		object.position.copy(center);
		object.quaternion.setFromRotationMatrix(rotationMatrix);
		object.scale.set(1, 1, 1);
		object.transformationToolScaleEnabled = false;
		object.transformationToolFocusEnabled = false;
		object.transformationToolFrameVisible = false;
		object.geometryRouteType = volume.type;
		this.scene.add(object);
		object.updateMatrixWorld(true);

		const inverse = object.matrixWorld.clone().invert();
		const localBox = new THREE.Box3();
		for(const vertex of vertices){
			localBox.expandByPoint(vertex.clone().applyMatrix4(inverse));
		}

		const size = localBox.getSize(new THREE.Vector3());
		for(const axis of ["x", "y", "z"]){
			if(size[axis] >= 0.05){
				continue;
			}
			localBox.min[axis] -= 0.025;
			localBox.max[axis] += 0.025;
		}

		object.boundingBox = localBox;
		object.addEventListener("position_changed", () => this.applyGeometryTransform());
		object.addEventListener("orientation_changed", () => this.applyGeometryTransform());
		this.geometryTransformObject = object;
		this.geometryTransformBasePoints = this.geometrySelectionPoints.map(point => point.clone().applyMatrix4(inverse));
		this.dispatchEvent({
			type: "geometry_transform_attached",
			object,
		});
	}

	applyGeometryTransform(){
		const object = this.geometryTransformObject;

		if(!object || this.geometryTransformApplying){
			return;
		}

		this.geometryTransformApplying = true;
		object.updateMatrixWorld(true);

		this.geometrySelectionPoints = this.geometryTransformBasePoints
			.map(point => point.clone().applyMatrix4(object.matrixWorld));

		for(let i = 0; i < this.geometrySelectionMarkers.length; i++){
			this.geometrySelectionMarkers[i].position.copy(this.geometrySelectionPoints[i]);
		}

		const hasGeneratedGeometryRoute = this.waypoints.some(waypoint => waypoint.geometryRoute);
		if(hasGeneratedGeometryRoute || this.lastGeometryRouteSummary){
			this.clearGeometryRouteWaypoints();
		}

		this.updateGeometrySelectionPreview({preserveTransform: true});
		this.geometryTransformApplying = false;
		this.dispatchGeometrySelectionChanged();
		this.dispatchEvent({
			type: "geometry_selection_transformed",
			...this.getGeometrySelectionState(),
		});
	}

	resetGeometrySelectionObjects(){
		this.detachGeometryTransform();

		for(const marker of this.geometrySelectionMarkers){
			this.scene.remove(marker);
		}

		this.geometrySelectionMarkers = [];
		this.geometrySelectionPoints = [];
		this.geometrySelectionVolume = null;
		this.clearGeometrySelectionPreview();
	}

	startGeometryRouteSelection(options = {}){
		const preserve = options.preserve === true;

		this.viewer.dispatchEvent({
			type: "cancel_insertions",
		});

		if(!preserve){
			this.resetGeometrySelectionObjects();
			this.lastGeometryRouteSummary = null;
		}

		const domElement = this.viewer.renderer.domElement;
		domElement.addEventListener("mousedown", this.onGeometrySelectionMouseDown, false);
		domElement.addEventListener("mouseup", this.onGeometrySelectionMouseUp, false);
		domElement.addEventListener("touchstart", this.onGeometrySelectionTouchStart, this.touchEventOptions);
		domElement.addEventListener("touchend", this.onGeometrySelectionTouchEnd, this.touchEventOptions);
		domElement.addEventListener("touchcancel", this.onGeometrySelectionTouchEnd, this.touchEventOptions);
		domElement.addEventListener("keydown", this.onGeometrySelectionKeyDown, false);
		domElement.focus();

		this.geometrySelectionActive = true;
		this.geometrySelectionTouch = null;
		this.dispatchEvent({
			type: "geometry_selection_started",
			...this.getGeometrySelectionState(),
		});
		this.dispatchGeometrySelectionChanged();

		const requiredPointCount = this.getGeometrySelectionRequiredPointCount();
		const description = this.geometryRouteType === "cylinder"
			? "依次选择底面中心、底面半径点和高度点"
			: "依次选择底面四个点和一个高度点";
		this.viewer.postMessage(`几何范围选点：${description}（共 ${requiredPointCount} 点）。`, {duration: 4200});
	}

	stopGeometryRouteSelection(completed = false){
		if(!this.geometrySelectionActive){
			return;
		}

		const domElement = this.viewer.renderer.domElement;
		domElement.removeEventListener("mousedown", this.onGeometrySelectionMouseDown, false);
		domElement.removeEventListener("mouseup", this.onGeometrySelectionMouseUp, false);
		domElement.removeEventListener("touchstart", this.onGeometrySelectionTouchStart, this.touchEventOptions);
		domElement.removeEventListener("touchend", this.onGeometrySelectionTouchEnd, this.touchEventOptions);
		domElement.removeEventListener("touchcancel", this.onGeometrySelectionTouchEnd, this.touchEventOptions);
		domElement.removeEventListener("keydown", this.onGeometrySelectionKeyDown, false);

		this.geometrySelectionActive = false;
		this.geometrySelectionTouch = null;
		this.dispatchEvent({
			type: "geometry_selection_finished",
			completed,
			...this.getGeometrySelectionState(),
		});
	}

	clearGeometryRouteSelection(){
		this.stopGeometryRouteSelection();
		this.resetGeometrySelectionObjects();
		this.dispatchGeometrySelectionChanged();
		this.dispatchEvent({type: "geometry_selection_cleared"});
	}

	removeLastGeometrySelectionPoint(){
		const marker = this.geometrySelectionMarkers.pop();
		const point = this.geometrySelectionPoints.pop();

		if(!point){
			return false;
		}

		if(marker){
			this.scene.remove(marker);
		}

		const shouldResume = !this.geometrySelectionActive && Boolean(this.geometrySelectionVolume);
		this.updateGeometrySelectionPreview();

		if(shouldResume){
			this.startGeometryRouteSelection({preserve: true});
		}else{
			this.dispatchGeometrySelectionChanged();
		}

		return true;
	}

	onGeometrySelectionMouseDown(e){
		if(e.button !== THREE.MOUSE.LEFT){
			return;
		}

		this.geometrySelectionMouseDown.copy(this.eventToMouse(e));
	}

	onGeometrySelectionMouseUp(e){
		if(e.button !== THREE.MOUSE.LEFT){
			return;
		}

		const mouse = this.eventToMouse(e);

		if(mouse.distanceTo(this.geometrySelectionMouseDown) > 4){
			return;
		}

		if(this.addGeometrySelectionPointAtMouse(mouse)){
			e.preventDefault();
		}
	}

	onGeometrySelectionTouchStart(e){
		if(e.touches.length !== 1){
			this.geometrySelectionTouch = null;
			return;
		}

		const touch = e.touches[0];
		const mouse = this.touchToMouse(touch);
		this.geometrySelectionTouch = {
			identifier: touch.identifier,
			start: mouse.clone(),
			current: mouse.clone(),
		};
	}

	onGeometrySelectionTouchEnd(e){
		const tracked = this.geometrySelectionTouch;

		if(!tracked || e.touches.length > 0 || !e.changedTouches || e.changedTouches.length === 0){
			this.geometrySelectionTouch = null;
			return;
		}

		const touch = this.getTrackedTouch(e.changedTouches, tracked.identifier);
		this.geometrySelectionTouch = null;

		if(!touch){
			return;
		}

		const mouse = this.touchToMouse(touch);
		if(mouse.distanceTo(tracked.start) > TOUCH_TAP_MAX_DISTANCE){
			return;
		}

		if(this.addGeometrySelectionPointAtMouse(mouse)){
			this.consumeTouchEvent(e);
		}
	}

	onGeometrySelectionKeyDown(e){
		const undoLast = (e.keyCode === 90 && (e.ctrlKey || e.metaKey)) || e.keyCode === 8;

		if(e.keyCode === 27){
			this.stopGeometryRouteSelection();
			e.preventDefault();
			return;
		}

		if(undoLast && this.removeLastGeometrySelectionPoint()){
			e.preventDefault();
		}
	}

	addGeometrySelectionPointAtMouse(mouse){
		if(!this.geometrySelectionActive){
			return false;
		}

		const requiredPointCount = this.getGeometrySelectionRequiredPointCount();
		if(this.geometrySelectionPoints.length >= requiredPointCount){
			return false;
		}

		const I = Utils.getMousePointCloudIntersection(
			mouse,
			this.viewer.scene.getActiveCamera(),
			this.viewer,
			this.viewer.scene.pointclouds,
			{pickClipped: true}
		);

		if(!I){
			this.viewer.postMessage("未在点击位置找到点云。", {duration: 1500});
			return false;
		}

		const point = I.location.clone();
		const marker = makeSphere(GEOMETRY_SELECTION_COLOR);
		marker.name = `Geometry selection point ${this.geometrySelectionPoints.length + 1}`;
		marker.position.copy(point);
		this.geometrySelectionPoints.push(point);
		this.geometrySelectionMarkers.push(marker);
		this.scene.add(marker);

		this.updateGeometrySelectionPreview();

		if(this.geometrySelectionPoints.length === requiredPointCount && !this.geometrySelectionVolume){
			this.geometrySelectionPoints.pop();
			this.geometrySelectionMarkers.pop();
			this.scene.remove(marker);
			this.updateGeometrySelectionPreview();
			this.dispatchGeometrySelectionChanged();
			this.viewer.postMessage("最后一个点无法形成有效高度，请重新选择高度点。", {duration: 2200});
			return false;
		}

		this.dispatchGeometrySelectionChanged();

		if(this.geometrySelectionVolume){
			this.stopGeometryRouteSelection(true);
			this.dispatchEvent({
				type: "geometry_selection_ready",
				...this.getGeometrySelectionState(),
			});
			this.viewer.postMessage("几何范围已确认，现在可以生成全局航线。", {duration: 2200});
		}

		return true;
	}

	clearGeometrySelectionPreview(){
		for(const edge of this.geometrySelectionEdges){
			this.scene.remove(edge);
		}

		this.geometrySelectionEdges = [];

		if(this.geometrySelectionMesh){
			this.scene.remove(this.geometrySelectionMesh);
			this.geometrySelectionMesh = null;
		}
	}

	addGeometrySelectionEdge(start, end){
		const edge = makeLine(GEOMETRY_SELECTION_COLOR, 2, false);
		edge.position.copy(start);
		edge.geometry.setPositions([
			0, 0, 0,
			...end.clone().sub(start).toArray(),
		]);
		edge.geometry.computeBoundingSphere();
		edge.computeLineDistances();
		this.geometrySelectionEdges.push(edge);
		this.scene.add(edge);
	}

	buildBoxSelectionVolume(){
		if(this.geometrySelectionPoints.length < 5){
			return null;
		}

		const rawBottom = this.geometrySelectionPoints.slice(0, 4).map(point => point.clone());
		const heightPoint = this.geometrySelectionPoints[4].clone();
		const fit = this.fitNormalFromPoints(rawBottom);

		if(!fit){
			return null;
		}

		const center = fit.centroid.clone();
		const normal = fit.normal.clone();
		if(heightPoint.clone().sub(center).dot(normal) < 0){
			normal.multiplyScalar(-1);
		}

		let basisU = null;
		let longestRadiusSq = 0;
		for(const point of rawBottom){
			const radial = point.clone().sub(center);
			radial.addScaledVector(normal, -radial.dot(normal));
			if(radial.lengthSq() > longestRadiusSq){
				basisU = radial;
				longestRadiusSq = radial.lengthSq();
			}
		}

		if(!basisU || longestRadiusSq < 1e-8){
			return null;
		}

		basisU.normalize();
		const basisV = new THREE.Vector3().crossVectors(normal, basisU).normalize();
		const bottom = rawBottom
			.map(point => {
				const projected = point.clone().addScaledVector(normal, -point.clone().sub(center).dot(normal));
				const relative = projected.clone().sub(center);
				return {
					point: projected,
					angle: Math.atan2(relative.dot(basisV), relative.dot(basisU)),
				};
			})
			.sort((a, b) => a.angle - b.angle)
			.map(item => item.point);

		let twiceArea = 0;
		for(let i = 0; i < bottom.length; i++){
			const a = bottom[i].clone().sub(center);
			const b = bottom[(i + 1) % bottom.length].clone().sub(center);
			twiceArea += new THREE.Vector3().crossVectors(a, b).dot(normal);
		}

		const height = heightPoint.clone().sub(center).dot(normal);
		const minDimension = Math.max(0.02, this.getSceneMetrics().diagonal * 0.00001);

		if(Math.abs(twiceArea) < minDimension * minDimension || height < minDimension){
			return null;
		}

		const heightVector = normal.clone().multiplyScalar(height);
		const top = bottom.map(point => point.clone().add(heightVector));

		return {
			type: "box",
			bottom,
			top,
			center,
			normal,
			height,
			heightVector,
		};
	}

	buildCylinderSelectionVolume(){
		if(this.geometrySelectionPoints.length < 3){
			return null;
		}

		const bottomCenter = this.geometrySelectionPoints[0].clone();
		const radiusPoint = this.geometrySelectionPoints[1].clone();
		const heightPoint = this.geometrySelectionPoints[2].clone();
		const transformedCylinder = this.geometryTransformObject && this.geometryTransformObject.geometryRouteType === "cylinder";
		let axis = new THREE.Vector3();
		let height = 0;

		if(transformedCylinder){
			axis.copy(heightPoint).sub(bottomCenter);
			height = axis.length();
			if(height > 0){
				axis.divideScalar(height);
			}
		}else{
			height = Math.abs(heightPoint.z - bottomCenter.z);
			const direction = heightPoint.z >= bottomCenter.z ? 1 : -1;
			axis.set(0, 0, direction);
		}

		const radialU = radiusPoint.clone().sub(bottomCenter);
		radialU.addScaledVector(axis, -radialU.dot(axis));
		const radius = radialU.length();
		const minDimension = Math.max(0.02, this.getSceneMetrics().diagonal * 0.00001);

		if(radius < minDimension || height < minDimension){
			return null;
		}

		radialU.normalize();
		const radialV = new THREE.Vector3().crossVectors(axis, radialU).normalize();
		const topCenter = bottomCenter.clone().add(axis.clone().multiplyScalar(height));

		return {
			type: "cylinder",
			bottomCenter,
			topCenter,
			axis,
			height,
			radius,
			radialU,
			radialV,
		};
	}

	drawBoxSelectionVolume(volume){
		const vertices = [...volume.bottom, ...volume.top];
		const indices = [
			0, 2, 1, 0, 3, 2,
			4, 5, 6, 4, 6, 7,
			0, 1, 5, 0, 5, 4,
			1, 2, 6, 1, 6, 5,
			2, 3, 7, 2, 7, 6,
			3, 0, 4, 3, 4, 7,
		];

		this.geometrySelectionMesh = makeTransparentGeometryMesh(vertices, indices);
		this.geometrySelectionMesh.name = "Selected box geometry";
		this.scene.add(this.geometrySelectionMesh);

		const edges = [
			[0, 1], [1, 2], [2, 3], [3, 0],
			[4, 5], [5, 6], [6, 7], [7, 4],
			[0, 4], [1, 5], [2, 6], [3, 7],
		];

		for(const [start, end] of edges){
			this.addGeometrySelectionEdge(vertices[start], vertices[end]);
		}
	}

	drawCylinderSelectionVolume(volume){
		const segmentCount = 32;
		const vertices = [];

		for(let ring = 0; ring < 2; ring++){
			const center = ring === 0 ? volume.bottomCenter : volume.topCenter;
			for(let i = 0; i < segmentCount; i++){
				const angle = (i / segmentCount) * Math.PI * 2;
				vertices.push(
					center.clone()
						.add(volume.radialU.clone().multiplyScalar(Math.cos(angle) * volume.radius))
						.add(volume.radialV.clone().multiplyScalar(Math.sin(angle) * volume.radius))
				);
			}
		}

		const indices = [];
		for(let i = 1; i < segmentCount - 1; i++){
			indices.push(0, i + 1, i);
			indices.push(segmentCount, segmentCount + i, segmentCount + i + 1);
		}

		for(let i = 0; i < segmentCount; i++){
			const next = (i + 1) % segmentCount;
			indices.push(i, next, segmentCount + next, i, segmentCount + next, segmentCount + i);
		}

		this.geometrySelectionMesh = makeTransparentGeometryMesh(vertices, indices);
		this.geometrySelectionMesh.name = "Selected cylinder geometry";
		this.scene.add(this.geometrySelectionMesh);

		for(let i = 0; i < segmentCount; i++){
			const next = (i + 1) % segmentCount;
			this.addGeometrySelectionEdge(vertices[i], vertices[next]);
			this.addGeometrySelectionEdge(vertices[segmentCount + i], vertices[segmentCount + next]);
		}

		for(let i = 0; i < segmentCount; i += 8){
			this.addGeometrySelectionEdge(vertices[i], vertices[segmentCount + i]);
		}
	}

	updateGeometrySelectionPreview(options = {}){
		const preserveTransform = options.preserveTransform === true;
		this.clearGeometrySelectionPreview();
		this.geometrySelectionVolume = this.geometryRouteType === "cylinder"
			? this.buildCylinderSelectionVolume()
			: this.buildBoxSelectionVolume();

		if(this.geometrySelectionVolume){
			if(this.geometrySelectionVolume.type === "cylinder"){
				this.drawCylinderSelectionVolume(this.geometrySelectionVolume);
			}else{
				this.drawBoxSelectionVolume(this.geometrySelectionVolume);
			}

			if(!preserveTransform){
				this.attachGeometryTransform(this.geometrySelectionVolume);
			}
			return;
		}

		if(!preserveTransform){
			this.detachGeometryTransform();
		}

		if(this.geometryRouteType === "cylinder"){
			if(this.geometrySelectionPoints.length >= 2){
				this.addGeometrySelectionEdge(this.geometrySelectionPoints[0], this.geometrySelectionPoints[1]);
			}
			return;
		}

		for(let i = 0; i < this.geometrySelectionPoints.length - 1; i++){
			this.addGeometrySelectionEdge(this.geometrySelectionPoints[i], this.geometrySelectionPoints[i + 1]);
		}

		if(this.geometrySelectionPoints.length === 4){
			this.addGeometrySelectionEdge(this.geometrySelectionPoints[3], this.geometrySelectionPoints[0]);
		}
	}

	normalizeGeometryRouteOptions(options = {}){
		return {
			type: options.type === "cylinder" ? "cylinder" : "box",
			spacing: Math.max(0.2, Number(options.spacing || this.geometryRouteSpacing)),
			offset: Math.max(0.1, Number(options.offset || this.offsetDistance)),
		};
	}

	getGeometryAnchorPoints(){
		return this.waypoints
			.map(waypoint => waypoint && waypoint.targetPosition ? waypoint.targetPosition.clone() : null)
			.filter(point => point);
	}

	createGeometryBoxFromPoints(points){
		if(!points || points.length === 0){
			return null;
		}

		const box = new THREE.Box3();

		for(const point of points){
			box.expandByPoint(point);
		}

		return box.isEmpty() ? null : box;
	}

	ensureGeometryBoxSize(box, minSize){
		const nextBox = box.clone();
		const center = nextBox.getCenter(new THREE.Vector3());
		const size = nextBox.getSize(new THREE.Vector3());
		const axes = ["x", "y", "z"];

		for(const axis of axes){
			if(size[axis] >= minSize){
				continue;
			}

			nextBox.min[axis] = center[axis] - minSize / 2;
			nextBox.max[axis] = center[axis] + minSize / 2;
		}

		return nextBox;
	}

	getGeometrySourceBox(){
		const anchors = this.getGeometryAnchorPoints();
		let box = this.createGeometryBoxFromPoints(anchors);

		if(!box){
			const sceneBox = this.getVisiblePointCloudBox();
			box = sceneBox ? sceneBox.clone() : null;
		}

		if(!box){
			return null;
		}

		const minSize = Math.max(this.geometryRouteSpacing, this.offsetDistance, 0.5);
		return this.ensureGeometryBoxSize(box, minSize);
	}

	createGeometryAxisValues(min, max, spacing){
		const span = max - min;

		if(!Number.isFinite(span) || span <= 0){
			return [(min + max) / 2];
		}

		const steps = Math.max(1, Math.ceil(span / spacing));
		const values = [];

		for(let i = 0; i <= steps; i++){
			values.push(min + span * (i / steps));
		}

		return values;
	}

	createGeometryRoutePoint(targetPosition, normal, offset, surfaceName){
		const outward = normal.clone();

		if(outward.lengthSq() === 0){
			outward.set(0, 0, 1);
		}

		outward.normalize();

		return {
			targetPosition: targetPosition.clone(),
			waypointPosition: targetPosition.clone().add(outward.clone().multiplyScalar(offset)),
			normal: outward,
			surfaceName,
			action: "pass",
		};
	}

	appendGeometryRoutePoint(route, targetPosition, normal, offset, surfaceName){
		if(route.length >= GEOMETRY_ROUTE_MAX_WAYPOINTS){
			return false;
		}

		const point = this.createGeometryRoutePoint(targetPosition, normal, offset, surfaceName);
		const previous = route[route.length - 1];

		if(previous &&
			previous.targetPosition.distanceToSquared(point.targetPosition) < 1e-8 &&
			previous.waypointPosition.distanceToSquared(point.waypointPosition) < 1e-8){
			return true;
		}

		route.push(point);
		return true;
	}

	appendGeometryLine(route, start, end, normal, spacing, offset, surfaceName){
		const distance = start.distanceTo(end);
		const steps = Math.max(1, Math.ceil(distance / spacing));

		for(let i = 0; i <= steps; i++){
			const target = start.clone().lerp(end, i / steps);

			if(!this.appendGeometryRoutePoint(route, target, normal, offset, surfaceName)){
				return false;
			}
		}

		return true;
	}

	appendBoxOrbitRing(route, volume, level, spacing, offset){
		const surfaceNames = ["侧面 1", "侧面 2", "侧面 3", "侧面 4"];

		for(let i = 0; i < volume.bottom.length; i++){
			const next = (i + 1) % volume.bottom.length;
			const start = volume.bottom[i].clone().lerp(volume.top[i], level);
			const end = volume.bottom[next].clone().lerp(volume.top[next], level);
			const edgeDirection = end.clone().sub(start);
			const normal = new THREE.Vector3().crossVectors(edgeDirection, volume.normal).normalize();

			if(!this.appendGeometryLine(route, start, end, normal, spacing, offset, surfaceNames[i])){
				return false;
			}
		}

		return true;
	}

	appendBoxTopScan(route, volume, spacing, offset){
		const leftDistance = volume.top[0].distanceTo(volume.top[3]);
		const rightDistance = volume.top[1].distanceTo(volume.top[2]);
		const rowCount = Math.max(2, Math.ceil(Math.max(leftDistance, rightDistance) / spacing) + 1);

		for(let i = 0; i < rowCount; i++){
			const t = rowCount === 1 ? 0 : i / (rowCount - 1);
			const left = volume.top[0].clone().lerp(volume.top[3], t);
			const right = volume.top[1].clone().lerp(volume.top[2], t);
			const start = i % 2 === 0 ? left : right;
			const end = i % 2 === 0 ? right : left;

			if(!this.appendGeometryLine(route, start, end, volume.normal, spacing, offset, "顶面")){
				return false;
			}
		}

		return true;
	}

	generateBoxGeometryRoute(options = {}){
		const config = this.normalizeGeometryRouteOptions({
			...options,
			type: "box",
		});
		const volume = this.geometrySelectionVolume && this.geometrySelectionVolume.type === "box"
			? this.geometrySelectionVolume
			: null;

		if(!volume){
			return null;
		}

		const route = [];
		const levelCount = Math.max(2, Math.ceil(volume.height / config.spacing) + 1);
		const levels = [];
		for(let i = 0; i < levelCount; i++){
			levels.push(i / (levelCount - 1));
		}

		for(const level of levels){
			if(!this.appendBoxOrbitRing(route, volume, level, config.spacing, config.offset)){
				break;
			}
		}

		const topRowSpan = Math.max(
			volume.top[0].distanceTo(volume.top[3]),
			volume.top[1].distanceTo(volume.top[2])
		);
		const topRowCount = Math.max(2, Math.ceil(topRowSpan / config.spacing) + 1);
		if(route.length < GEOMETRY_ROUTE_MAX_WAYPOINTS){
			this.appendBoxTopScan(route, volume, config.spacing, config.offset);
		}

		return {
			route,
			summary: {
				type: "box",
				label: GEOMETRY_ROUTE_TYPES.box,
				selectedPointCount: this.geometrySelectionPoints.length,
				orbitCount: levels.length,
				topRowCount,
				surfaceCount: 5,
				waypointCount: route.length,
				spacing: config.spacing,
				offset: config.offset,
				height: volume.height,
				truncated: route.length >= GEOMETRY_ROUTE_MAX_WAYPOINTS,
			},
		};
	}

	getGeometrySourceCylinder(){
		return this.geometrySelectionVolume && this.geometrySelectionVolume.type === "cylinder"
			? this.geometrySelectionVolume
			: null;
	}

	appendCylinderOrbitRing(route, cylinder, level, spacing, offset, ringIndex){
		const circumference = 2 * Math.PI * cylinder.radius;
		const segmentCount = Math.max(8, Math.ceil(circumference / spacing));
		const direction = ringIndex % 2 === 0 ? 1 : -1;
		const center = cylinder.bottomCenter.clone().lerp(cylinder.topCenter, level);

		for(let i = 0; i <= segmentCount; i++){
			const angle = direction * (i / segmentCount) * Math.PI * 2;
			const normal = cylinder.radialU.clone().multiplyScalar(Math.cos(angle))
				.add(cylinder.radialV.clone().multiplyScalar(Math.sin(angle)))
				.normalize();
			const target = center.clone().add(normal.clone().multiplyScalar(cylinder.radius));

			if(!this.appendGeometryRoutePoint(route, target, normal, offset, "圆柱侧面")){
				return false;
			}
		}

		return true;
	}

	appendCylinderTopScan(route, cylinder, spacing, offset){
		const yValues = this.createGeometryAxisValues(-cylinder.radius, cylinder.radius, spacing);

		for(let i = 0; i < yValues.length; i++){
			const y = yValues[i];
			const halfWidth = Math.sqrt(Math.max(0, cylinder.radius * cylinder.radius - y * y));
			const rowCenter = cylinder.topCenter.clone().add(cylinder.radialV.clone().multiplyScalar(y));
			const left = rowCenter.clone().add(cylinder.radialU.clone().multiplyScalar(-halfWidth));
			const right = rowCenter.clone().add(cylinder.radialU.clone().multiplyScalar(halfWidth));
			const start = i % 2 === 0 ? left : right;
			const end = i % 2 === 0 ? right : left;

			if(!this.appendGeometryLine(route, start, end, cylinder.axis, spacing, offset, "圆柱顶面")){
				return false;
			}
		}

		return true;
	}

	generateCylinderGeometryRoute(options = {}){
		const config = this.normalizeGeometryRouteOptions({
			...options,
			type: "cylinder",
		});
		const cylinder = this.getGeometrySourceCylinder();

		if(!cylinder){
			return null;
		}

		const route = [];
		const levelCount = Math.max(2, Math.ceil(cylinder.height / config.spacing) + 1);
		const levels = [];
		for(let i = 0; i < levelCount; i++){
			levels.push(i / (levelCount - 1));
		}

		for(let i = 0; i < levels.length; i++){
			if(!this.appendCylinderOrbitRing(route, cylinder, levels[i], config.spacing, config.offset, i)){
				break;
			}
		}

		const topRows = this.createGeometryAxisValues(-cylinder.radius, cylinder.radius, config.spacing);
		if(route.length < GEOMETRY_ROUTE_MAX_WAYPOINTS){
			this.appendCylinderTopScan(route, cylinder, config.spacing, config.offset);
		}

		return {
			route,
			summary: {
				type: "cylinder",
				label: GEOMETRY_ROUTE_TYPES.cylinder,
				selectedPointCount: this.geometrySelectionPoints.length,
				orbitCount: levels.length,
				topRowCount: topRows.length,
				surfaceCount: 2,
				waypointCount: route.length,
				spacing: config.spacing,
				offset: config.offset,
				radius: cylinder.radius,
				truncated: route.length >= GEOMETRY_ROUTE_MAX_WAYPOINTS,
			},
		};
	}

	isPrecisionRouteWaypoint(waypoint){
		return Boolean(
			waypoint &&
			!waypoint.geometryRoute &&
			(waypoint.precisionRoute === true || waypoint.surfaceScanConstraint)
		);
	}

	removeWaypointBatch(predicate){
		const removed = this.waypoints.filter(predicate);

		if(removed.length === 0){
			return removed;
		}

		const removedSet = new Set(removed);
		for(const sample of [...this.surfaceScanObservationSamples]){
			if(sample.waypoint && removedSet.has(sample.waypoint)){
				this.removeSurfaceScanSample(sample);
			}
		}

		for(const waypoint of removed){
			this.scene.remove(waypoint);
		}

		this.waypoints = this.waypoints.filter(waypoint => !removedSet.has(waypoint));
		if(this.selectedWaypoint && removedSet.has(this.selectedWaypoint)){
			this.selectedWaypoint = null;
		}

		this.renumberWaypoints();
		this.updatePathLine();

		return removed;
	}

	clearGeometryRouteWaypoints(){
		const hadGeometryRoute = Boolean(
			this.lastGeometryRouteSummary ||
			this.waypoints.some(waypoint => waypoint.geometryRoute)
		);
		const removed = this.removeWaypointBatch(waypoint => Boolean(waypoint.geometryRoute));

		this.lastGeometryRouteSummary = null;
		if(!this.selectedWaypoint && this.waypoints.length > 0){
			this.selectWaypoint(this.waypoints[0]);
		}else if(!this.selectedWaypoint){
			this.dispatchEvent({type: "waypoint_selected", waypoint: null});
		}

		if(removed.length > 0){
			this.dispatchEvent({
				type: "waypoint_removed",
				waypoint: null,
				bulk: true,
			});
		}

		if(hadGeometryRoute){
			this.dispatchEvent({
				type: "geometry_route_cleared",
				preservedPrecisionCount: this.waypoints.filter(waypoint => this.isPrecisionRouteWaypoint(waypoint)).length,
			});
		}

		return removed.length;
	}

	replaceWaypointsWithGeometryRoute(route, summary){
		this.stopWaypointMode();
		this.stopGeometryRouteSelection();

		const precisionWaypoints = this.waypoints.filter(waypoint => this.isPrecisionRouteWaypoint(waypoint));
		this.removeWaypointBatch(waypoint => !this.isPrecisionRouteWaypoint(waypoint));
		const geometryWaypoints = [];

		for(const point of route){
			const waypoint = new DroneWaypoint(this, point.targetPosition, point.waypointPosition);
			waypoint.manualWaypoint = true;
			waypoint.action = WAYPOINT_ACTIONS[point.action] ? point.action : "pass";
			waypoint.geometryRoute = {
				type: summary.type,
				surfaceName: point.surfaceName,
				normal: point.normal.clone(),
			};
			waypoint.surfaceScanConstraint = {
				center: point.targetPosition.clone(),
				normal: point.normal.clone(),
			};
			waypoint.update();
			geometryWaypoints.push(waypoint);
			this.scene.add(waypoint);
		}

		this.waypoints = [...geometryWaypoints, ...precisionWaypoints];

		this.renumberWaypoints();
		this.updatePathLine();
		this.selectWaypoint(this.waypoints[0] || null);
		this.lastGeometryRouteSummary = summary;
		this.dispatchEvent({
			type: "waypoint_added",
			waypoint: this.selectedWaypoint,
			bulk: true,
		});
		this.dispatchEvent({
			type: "geometry_route_generated",
			summary,
		});
	}

	generateGlobalGeometryRoute(type = this.geometryRouteType, options = {}){
		const geometryType = type === "cylinder" ? "cylinder" : "box";
		this.setGeometryRouteType(geometryType);

		if(!this.geometrySelectionVolume || this.geometrySelectionVolume.type !== geometryType){
			this.viewer.postMessage("请先点击“确认并选择范围”，在点云上完成几何体选点。", {duration: 2200});
			this.dispatchEvent({
				type: "geometry_route_failed",
				geometryType,
				reason: "selection_required",
			});
			return null;
		}

		const result = geometryType === "cylinder"
			? this.generateCylinderGeometryRoute(options)
			: this.generateBoxGeometryRoute(options);

		if(!result || result.route.length === 0){
			this.viewer.postMessage("当前几何范围无法生成航线，请检查范围尺寸和航线间距。", {duration: 1800});
			this.dispatchEvent({
				type: "geometry_route_failed",
				geometryType,
			});
			return null;
		}

		this.replaceWaypointsWithGeometryRoute(result.route, result.summary);

		const truncatedText = result.summary.truncated ? "，已按上限截断" : "";
		this.viewer.postMessage(
			`${result.summary.label}全局航线已生成：侧面 ${result.summary.orbitCount} 圈，顶面 ${result.summary.topRowCount} 条，航点 ${result.summary.waypointCount} 个${truncatedText}。`,
			{duration: 2600}
		);

		return result.summary;
	}

	addWaypointAtMouse(mouse){
		const I = Utils.getMousePointCloudIntersection(
			mouse,
			this.viewer.scene.getActiveCamera(),
			this.viewer,
			this.viewer.scene.pointclouds,
			{pickClipped: true}
		);

		if(!I){
			this.viewer.postMessage("No point cloud target found under the cursor.", {duration: 1600});
			return null;
		}

		const target = I.location.clone();
		const waypointPosition = this.computeWaypointPosition(target);
		const waypoint = this.addWaypoint(target, waypointPosition, false);
		this.disableTemporaryPointZoom();
		return waypoint;
	}

	addWaypoint(targetPosition, waypointPosition, manualWaypoint = false, action = "pass"){
		const waypoint = new DroneWaypoint(this, targetPosition, waypointPosition);
		waypoint.manualWaypoint = manualWaypoint;
		waypoint.action = WAYPOINT_ACTIONS[action] ? action : "pass";
		waypoint.update();

		this.waypoints.push(waypoint);
		this.scene.add(waypoint);
		this.selectWaypoint(waypoint);
		this.updatePathLine();

		this.dispatchEvent({
			type: "waypoint_added",
			waypoint,
		});

		return waypoint;
	}

	getWaypointFromObject(object){
		let node = object;

		while(node){
			if(node instanceof DroneWaypoint){
				return node;
			}

			node = node.parent;
		}

		return null;
	}

	removeWaypointAtMouse(mouse){
		const domElement = this.viewer.renderer.domElement;
		const camera = this.viewer.scene.getActiveCamera();
		const normalizedMouse = {
			x: (mouse.x / domElement.clientWidth) * 2 - 1,
			y: -(mouse.y / domElement.clientHeight) * 2 + 1,
		};

		const raycaster = new THREE.Raycaster();
		raycaster.setFromCamera(normalizedMouse, camera);

		const markers = [];
		for(const waypoint of this.waypoints){
			markers.push(waypoint.targetSphere, waypoint.waypointSphere);
		}

		const intersections = raycaster.intersectObjects(markers, false);
		const hit = intersections.find(intersection => this.getWaypointFromObject(intersection.object));

		if(!hit){
			return false;
		}

		return this.removeWaypoint(this.getWaypointFromObject(hit.object));
	}

	removeWaypoint(waypoint){
		const index = this.waypoints.indexOf(waypoint);

		if(index === -1){
			return false;
		}

		if(this.selectedWaypoint === waypoint){
			this.selectedWaypoint = null;
		}

		const linkedSamples = this.surfaceScanObservationSamples.filter(sample => sample.waypoint === waypoint);
		for(const sample of linkedSamples){
			this.removeSurfaceScanSample(sample);
		}

		this.scene.remove(waypoint);
		this.waypoints.splice(index, 1);
		this.renumberWaypoints();
		this.selectWaypoint(this.waypoints[Math.min(index, this.waypoints.length - 1)] || null);
		this.updatePathLine();

		this.dispatchEvent({
			type: "waypoint_removed",
			waypoint,
			index,
		});

		return true;
	}

	removeLastWaypoint(){
		const waypoint = this.waypoints[this.waypoints.length - 1];

		if(!waypoint){
			return false;
		}

		return this.removeWaypoint(waypoint);
	}

	renumberWaypoints(){
		for(let i = 0; i < this.waypoints.length; i++){
			const waypoint = this.waypoints[i];
			waypoint.name = `Drone waypoint ${i + 1}`;
			waypoint.targetSphere.name = `${waypoint.name} target`;
			waypoint.waypointSphere.name = `${waypoint.name} camera`;
			waypoint.update();
		}
	}

	computeWaypointPosition(target){
		const camera = this.viewer.scene.getActiveCamera();
		const direction = camera.position.clone().sub(target);

		if(direction.lengthSq() === 0){
			direction.copy(camera.getWorldDirection(new THREE.Vector3())).multiplyScalar(-1);
		}

		if(direction.lengthSq() === 0){
			direction.set(0, 0, 1);
		}

		return target.clone().add(direction.normalize().multiplyScalar(this.offsetDistance));
	}

	updatePathLine(){
		const requiredSegments = Math.max(0, this.waypoints.length - 1);

		while(this.pathSegments.length < requiredSegments){
			const segment = makeLine(PATH_LINE_COLOR, 3, false);
			this.pathSegments.push(segment);
			this.scene.add(segment);
		}

		while(this.pathSegments.length > requiredSegments){
			const segment = this.pathSegments.pop();
			this.scene.remove(segment);
		}

		for(let i = 0; i < requiredSegments; i++){
			const start = this.waypoints[i].waypointPosition;
			const end = this.waypoints[i + 1].waypointPosition;
			const segment = this.pathSegments[i];

			segment.visible = true;
			segment.position.copy(start);
			segment.geometry.setPositions([
				0, 0, 0,
				...end.clone().sub(start).toArray(),
			]);
			segment.geometry.computeBoundingSphere();
			segment.computeLineDistances();
		}
	}

	clear(){
		for(const waypoint of this.waypoints){
			this.scene.remove(waypoint);
		}

		this.waypoints = [];
		this.selectedWaypoint = null;
		this.lastGeometryRouteSummary = null;
		this.clearSurfaceScanObservations();
		this.updatePathLine();
		this.dispatchEvent({type: "waypoints_cleared"});
		this.dispatchEvent({type: "waypoint_selected", waypoint: null});
		this.dispatchEvent({type: "geometry_route_cleared"});
	}

	update(){
		const camera = this.viewer.scene.getActiveCamera();
		const renderAreaSize = this.viewer.renderer.getSize(new THREE.Vector2());
		const width = renderAreaSize.width;
		const height = renderAreaSize.height;

		this.light.position.copy(camera.position);
		if(this.temporaryPointZoomEnabled){
			this.applyTemporaryPointZoom();
		}
		const sceneMetrics = this.getSceneMetrics();
		const sceneScale = sceneMetrics.scale;
		const zoomBoost = this.getMarkerZoomBoost(sceneMetrics.diagonal);

		for(const segment of this.pathSegments){
			segment.material.resolution.set(width, height);
		}

		for(const edge of this.geometrySelectionEdges){
			edge.material.resolution.set(width, height);
		}

		for(const waypoint of this.waypoints){
			waypoint.setResolution(width, height);
			waypoint.setMarkerScale(camera, width, height, sceneScale, zoomBoost, this.markerScaleFactor);
		}

		for(const sample of this.surfaceScanObservationSamples){
			if(sample.connector){
				sample.connector.material.resolution.set(width, height);
				this.updateSurfaceSampleConnector(sample);
			}

			const distance = Math.max(camera.position.distanceTo(sample.position), camera.near * 8, 0.2);
			const projected = Utils.projectedRadius(1, camera, distance, width, height);
			const pixels = (sample.confirmed ? 7 : 9) * this.markerScaleFactor;
			const maxWorldSize = Math.max(0.65 * sceneScale * zoomBoost * this.markerScaleFactor, distance * 0.035 * this.markerScaleFactor);
			const scale = projected > 0 && Number.isFinite(projected)
				? THREE.Math.clamp((pixels * sceneScale * zoomBoost) / projected, 0.014 * sceneScale * this.markerScaleFactor, maxWorldSize)
				: 0.035 * sceneScale * this.markerScaleFactor;
			sample.marker.scale.set(scale, scale, scale);
		}

		for(const marker of this.geometrySelectionMarkers){
			const distance = Math.max(camera.position.distanceTo(marker.position), camera.near * 8, 0.2);
			const projected = Utils.projectedRadius(1, camera, distance, width, height);
			const pixels = 9 * this.markerScaleFactor;
			const maxWorldSize = Math.max(0.7 * sceneScale * zoomBoost * this.markerScaleFactor, distance * 0.04 * this.markerScaleFactor);
			const scale = projected > 0 && Number.isFinite(projected)
				? THREE.Math.clamp((pixels * sceneScale * zoomBoost) / projected, 0.016 * sceneScale * this.markerScaleFactor, maxWorldSize)
				: 0.04 * sceneScale * this.markerScaleFactor;
			marker.scale.set(scale, scale, scale);
		}
	}

	render(){
		const renderer = this.viewer.renderer;

		renderer.clearDepth();
		renderer.render(this.scene, this.viewer.scene.getActiveCamera());
	}
}
