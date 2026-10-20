import * as THREE from "../../libs/three.js/build/three.module.js";
import {Utils} from "../utils.js";
import {EventDispatcher} from "../EventDispatcher.js";

export class TouchControls extends EventDispatcher{
	constructor(viewer){
		super();

		this.viewer = viewer;
		this.renderer = viewer.renderer;

		this.scene = null;
		this.sceneControls = new THREE.Scene();

		this.rotationSpeed = 4.0;
		this.panSpeed = 3.0;
		this.elevationSpeed = 3.0;
		this.minRadius = 0.2;
		this.minMoveSpeed = 5;
		this.zoomRadiusFloor = 1.0;
		this.enabled = true;

		this.previousTouches = [];
		this.zoomAnchor = null;
		this.tweens = [];
		this.lastTap = {
			time: 0,
			position: new THREE.Vector2(),
		};

		this.addEventListener("touchstart", e => this.onTouchStart(e));
		this.addEventListener("touchmove", e => this.onTouchMove(e));
		this.addEventListener("touchend", e => this.onTouchEnd(e));
	}

	setScene(scene){
		this.scene = scene;
	}

	stop(){
		this.previousTouches = [];
		this.stopTweens();
	}

	stopTweens(){
		this.tweens.forEach(e => e.stop());
		this.tweens = [];
	}

	update(){
	}

	handleTouchError(error){
		console.error("TouchControls error", error);
		this.previousTouches = [];
		this.zoomAnchor = null;
		this.stopTweens();

		if(this.viewer && this.viewer.orbitControls){
			this.viewer.setControls(this.viewer.orbitControls);
		}

		if(this.viewer && this.viewer.postMessage){
			this.viewer.postMessage("触控事件异常，已自动切回轨道控制。", {duration: 3500});
		}
	}

	getTouches(e){
		const rect = this.renderer.domElement.getBoundingClientRect();

		return Array.from(e.touches || []).map(touch => {
			const x = touch.clientX !== undefined ? touch.clientX : touch.pageX;
			const y = touch.clientY !== undefined ? touch.clientY : touch.pageY;

			return new THREE.Vector2(x - rect.left, y - rect.top);
		}).filter(touch => Number.isFinite(touch.x) && Number.isFinite(touch.y));
	}

	getCenter(touches){
		const center = new THREE.Vector2();

		for(const touch of touches){
			center.add(touch);
		}

		return center.multiplyScalar(1 / touches.length);
	}

	getDistance(touches){
		if(touches.length < 2){
			return 0;
		}

		return touches[0].distanceTo(touches[1]);
	}

	getNavigationRadius(){
		if(!this.scene || !this.scene.view){
			return this.minRadius;
		}

		return Math.max(this.scene.view.radius, this.minRadius);
	}

	updateMoveSpeedForRadius(radius){
		if(!this.viewer || !this.viewer.setMoveSpeed){
			return;
		}

		const currentSpeed = this.viewer.getMoveSpeed ? this.viewer.getMoveSpeed() : NaN;
		const nextSpeed = Math.max(radius, this.minMoveSpeed);

		if(!Number.isFinite(currentSpeed) || currentSpeed < this.minMoveSpeed){
			this.viewer.setMoveSpeed(nextSpeed);
		}
	}

	setNavigationRadius(radius){
		if(!this.scene || !this.scene.view){
			return;
		}

		const view = this.scene.view;
		const pivot = view.getPivot();
		const nextRadius = Math.max(radius, this.minRadius);
		const position = new THREE.Vector3().addVectors(
			pivot,
			view.direction.multiplyScalar(-nextRadius)
		);

		view.radius = nextRadius;
		view.position.copy(position);
		this.updateMoveSpeedForRadius(nextRadius);
	}

	getZoomAnchor(mouse){
		if(!this.scene || !this.scene.view || !this.scene.getActiveCamera){
			return null;
		}

		const camera = this.scene.getActiveCamera();
		const I = Utils.getMousePointCloudIntersection(
			mouse,
			camera,
			this.viewer,
			this.scene.pointclouds,
			{pickClipped: true}
		);

		if(I){
			return I.location.clone();
		}

		const domElement = this.renderer.domElement;
		const ray = Utils.mouseToRay(mouse, camera, domElement.clientWidth, domElement.clientHeight);
		const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
			this.scene.view.direction,
			this.scene.view.getPivot()
		);
		const fallback = new THREE.Vector3();

		return ray.intersectPlane(plane, fallback) || this.scene.view.getPivot();
	}

	zoomAt(mouse, zoomFactor, anchor = null){
		if(!this.scene || !this.scene.view){
			return;
		}

		const view = this.scene.view;
		const currentRadius = this.getNavigationRadius();
		const zoomRadius = Math.max(currentRadius, this.zoomRadiusFloor);
		const nextRadius = Math.max(currentRadius + (zoomFactor - 1) * zoomRadius, this.minRadius);
		anchor = anchor || this.getZoomAnchor(mouse);
		if(!anchor){
			this.setNavigationRadius(nextRadius);
			return;
		}
		const anchorToCamera = new THREE.Vector3().subVectors(view.position, anchor);
		const anchorDistance = anchorToCamera.length();

		if(anchorDistance > 0){
			const distanceForStep = Math.max(anchorDistance, this.zoomRadiusFloor);
			const nextDistance = Math.max(anchorDistance + (zoomFactor - 1) * distanceForStep, this.minRadius);

			view.position.copy(anchor).add(anchorToCamera.normalize().multiplyScalar(nextDistance));
			view.radius = nextRadius;
			this.updateMoveSpeedForRadius(nextRadius);
		}else{
			this.setNavigationRadius(nextRadius);
		}
	}

	onTouchStart(e){
		try{
			if(!this.enabled){
				this.previousTouches = [];
				this.zoomAnchor = null;
				return;
			}

			const touches = this.getTouches(e);

			if(touches.length === 0){
				this.previousTouches = [];
				this.zoomAnchor = null;
				return;
			}

			if(touches.length === 2){
				this.zoomAnchor = this.getZoomAnchor(this.getCenter(touches));
			}else{
				this.zoomAnchor = null;
			}

			if(touches.length === 1){
				const now = Date.now();
				const tapDistance = touches[0].distanceTo(this.lastTap.position);

				if(now - this.lastTap.time < 350 && tapDistance < 25){
					this.zoomToLocation(touches[0]);
					this.lastTap.time = 0;
				}else{
					this.lastTap.time = now;
					this.lastTap.position.copy(touches[0]);
				}
			}

			if(this.previousTouches.length === 0 && touches.length > 0){
				this.dispatchEvent({type: "start"});
			}

			this.previousTouches = touches;
		}catch(error){
			this.handleTouchError(error);
		}
	}

	onTouchMove(e){
		try{
			if(!this.enabled){
				this.previousTouches = [];
				this.zoomAnchor = null;
				return;
			}

			const touches = this.getTouches(e);

			if(touches.length === 0){
				this.previousTouches = [];
				return;
			}

			if(touches.length !== this.previousTouches.length){
				if(touches.length === 2){
					this.zoomAnchor = this.getZoomAnchor(this.getCenter(touches));
				}else{
					this.zoomAnchor = null;
				}

				this.previousTouches = touches;
				return;
			}

			this.stopTweens();

			if(touches.length === 1){
				this.rotate(touches[0], this.previousTouches[0]);
			}else if(touches.length === 2){
				this.zoomAndPan(touches, this.previousTouches);
			}else{
				this.elevate(touches, this.previousTouches);
			}

			this.previousTouches = touches;
		}catch(error){
			this.handleTouchError(error);
		}
	}

	onTouchEnd(e){
		try{
			if(!this.enabled){
				this.previousTouches = [];
				this.zoomAnchor = null;
				return;
			}

			this.previousTouches = this.getTouches(e);

			if(this.previousTouches.length < 2){
				this.zoomAnchor = null;
			}

			if(this.previousTouches.length === 0){
				this.dispatchEvent({type: "end"});
			}
		}catch(error){
			this.handleTouchError(error);
		}
	}

	rotate(touch, previousTouch){
		if(!this.scene || !this.scene.view || !previousTouch){
			return;
		}

		const view = this.scene.view;
		const pivot = view.getPivot();
		const domElement = this.renderer.domElement;
		const delta = new THREE.Vector2().subVectors(touch, previousTouch);

		if(!Number.isFinite(delta.x) || !Number.isFinite(delta.y)){
			return;
		}

		view.yaw -= (delta.x / domElement.clientWidth) * this.rotationSpeed;
		view.pitch -= (delta.y / domElement.clientHeight) * this.rotationSpeed;

		const position = new THREE.Vector3().addVectors(
			pivot,
			view.direction.multiplyScalar(-view.radius)
		);

		view.position.copy(position);
	}

	zoomAndPan(touches, previousTouches){
		if(!this.scene || !this.scene.view || previousTouches.length < 2){
			return;
		}

		const view = this.scene.view;
		const domElement = this.renderer.domElement;
		const previousDistance = this.getDistance(previousTouches);
		const currentDistance = this.getDistance(touches);

		if(previousDistance > 0 && currentDistance > 0){
			const zoomFactor = THREE.Math.clamp(previousDistance / currentDistance, 0.2, 5.0);
			const currentCenter = this.getCenter(touches);

			this.zoomAt(currentCenter, zoomFactor);
		}

		const previousCenter = this.getCenter(previousTouches);
		const currentCenter = this.getCenter(touches);
		const delta = new THREE.Vector2().subVectors(currentCenter, previousCenter);
		const panDistance = Math.max(this.getNavigationRadius(), this.minMoveSpeed) * this.panSpeed;

		view.pan(
			-(delta.x / domElement.clientWidth) * panDistance,
			(delta.y / domElement.clientHeight) * panDistance
		);
	}

	elevate(touches, previousTouches){
		if(!this.scene || !this.scene.view || previousTouches.length === 0){
			return;
		}

		const view = this.scene.view;
		const domElement = this.renderer.domElement;
		const previousCenter = this.getCenter(previousTouches);
		const currentCenter = this.getCenter(touches);
		const delta = new THREE.Vector2().subVectors(currentCenter, previousCenter);
		const dz = -(delta.y / domElement.clientHeight) * this.getNavigationRadius() * this.elevationSpeed;

		view.translateWorld(0, 0, dz);
	}

	zoomToLocation(mouse){
		if(!this.scene || !this.scene.getActiveCamera){
			return;
		}

		const camera = this.scene.getActiveCamera();
		const I = Utils.getMousePointCloudIntersection(
			mouse,
			camera,
			this.viewer,
			this.scene.pointclouds,
			{pickClipped: true}
		);

		if(I === null){
			return;
		}

		let targetRadius = 0;

		{
			const minimumJumpDistance = 0.2;
			const domElement = this.renderer.domElement;
			const ray = Utils.mouseToRay(mouse, camera, domElement.clientWidth, domElement.clientHeight);
			let radius = Math.max(minimumJumpDistance, I.distance * 0.2);

			if(I.pointcloud.nodesOnRay && I.pointcloud.visibleNodes){
				const nodes = I.pointcloud.nodesOnRay(I.pointcloud.visibleNodes, ray);
				const lastNode = nodes[nodes.length - 1];

				if(lastNode){
					radius = lastNode.getBoundingSphere(new THREE.Sphere()).radius;
				}
			}

			targetRadius = Math.min(this.scene.view.radius, radius);
			targetRadius = Math.max(minimumJumpDistance, targetRadius);
		}

		const direction = this.scene.view.direction.multiplyScalar(-1);
		const cameraTargetPosition = new THREE.Vector3().addVectors(
			I.location,
			direction.multiplyScalar(targetRadius)
		);
		const animationDuration = 500;
		const easing = TWEEN.Easing.Quartic.Out;
		const value = {x: 0};
		const tween = new TWEEN.Tween(value).to({x: 1}, animationDuration);

		tween.easing(easing);
		this.tweens.push(tween);

		const startPos = this.scene.view.position.clone();
		const targetPos = cameraTargetPosition.clone();
		const startRadius = this.scene.view.radius;
		const nextRadius = cameraTargetPosition.distanceTo(I.location);

		tween.onUpdate(() => {
			const t = value.x;

			this.scene.view.position.x = (1 - t) * startPos.x + t * targetPos.x;
			this.scene.view.position.y = (1 - t) * startPos.y + t * targetPos.y;
			this.scene.view.position.z = (1 - t) * startPos.z + t * targetPos.z;
			this.scene.view.radius = (1 - t) * startRadius + t * nextRadius;
			this.updateMoveSpeedForRadius(this.scene.view.radius);
		});

		tween.onComplete(() => {
			this.tweens = this.tweens.filter(e => e !== tween);
		});

		tween.start();
	}
}
