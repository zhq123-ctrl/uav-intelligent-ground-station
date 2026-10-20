import * as THREE from "../../libs/three.js/build/three.module.js";

const DEFAULT_MAX_POINTS = 2000000;
const DEFAULT_BATCH_BYTES = 64 * 1024 * 1024;

function getDefaultColor(index){
	const palette = [
		[90, 180, 255],
		[255, 180, 90],
		[130, 220, 130],
		[230, 130, 255],
		[255, 120, 120],
		[120, 230, 230],
	];

	return palette[index % palette.length];
}

function readAscii(view, offset, length){
	let text = "";

	for(let i = 0; i < length && offset + i < view.byteLength; i++){
		let charCode = view.getUint8(offset + i);

		if(charCode === 0){
			break;
		}

		text += String.fromCharCode(charCode);
	}

	return text;
}

function readUint64(view, offset){
	if(offset + 8 > view.byteLength){
		return 0;
	}

	if(view.getBigUint64){
		let value = view.getBigUint64(offset, true);
		return Number(value);
	}

	let low = view.getUint32(offset, true);
	let high = view.getUint32(offset + 4, true);
	return high * 4294967296 + low;
}

function getFloat64(view, offset, fallback = 0){
	if(offset + 8 > view.byteLength){
		return fallback;
	}

	return view.getFloat64(offset, true);
}

function getUint32(view, offset, fallback = 0){
	if(offset + 4 > view.byteLength){
		return fallback;
	}

	return view.getUint32(offset, true);
}

function getUint16(view, offset, fallback = 0){
	if(offset + 2 > view.byteLength){
		return fallback;
	}

	return view.getUint16(offset, true);
}

function parseLasHeader(buffer, totalByteLength = buffer.byteLength){
	let view = new DataView(buffer);
	let signature = readAscii(view, 0, 4);

	if(signature !== "LASF"){
		throw new Error("The selected file is not a LAS file.");
	}

	let majorVersion = view.getUint8(24);
	let minorVersion = view.getUint8(25);
	let pointDataOffset = getUint32(view, 96);
	let rawPointFormat = view.getUint8(104);
	let isCompressed = (rawPointFormat & 0x80) !== 0;
	let pointFormat = rawPointFormat & 0x3f;
	let pointRecordLength = getUint16(view, 105);
	let legacyPointCount = getUint32(view, 107);
	let pointCount = legacyPointCount;

	if(majorVersion > 1 || minorVersion >= 4){
		let extendedPointCount = readUint64(view, 247);

		if(extendedPointCount > 0){
			pointCount = extendedPointCount;
		}
	}

	let scale = [
		getFloat64(view, 131, 0.01),
		getFloat64(view, 139, 0.01),
		getFloat64(view, 147, 0.01),
	];
	let offset = [
		getFloat64(view, 155, 0),
		getFloat64(view, 163, 0),
		getFloat64(view, 171, 0),
	];
	let maxs = [
		getFloat64(view, 179, 0),
		getFloat64(view, 195, 0),
		getFloat64(view, 211, 0),
	];
	let mins = [
		getFloat64(view, 187, 0),
		getFloat64(view, 203, 0),
		getFloat64(view, 219, 0),
	];

	if(isCompressed){
		throw new Error("Compressed LAS/LAZ files are not supported by the local preview importer.");
	}

	if(pointDataOffset <= 0 || pointRecordLength <= 0){
		throw new Error("The LAS file has invalid point record metadata.");
	}

	let availablePointCount = Math.floor(Math.max(0, totalByteLength - pointDataOffset) / pointRecordLength);

	if(pointCount === 0 || pointCount > availablePointCount){
		pointCount = availablePointCount;
	}

	return {
		majorVersion,
		minorVersion,
		pointDataOffset,
		pointFormat,
		pointRecordLength,
		pointCount,
		scale,
		offset,
		mins,
		maxs,
	};
}

function getColorOffset(pointFormat){
	switch(pointFormat){
		case 2:
			return 20;
		case 3:
		case 5:
			return 28;
		case 7:
		case 8:
		case 10:
			return 30;
		default:
			return null;
	}
}

function normalizeColorComponent(value){
	if(value > 255){
		return Math.min(255, Math.round(value / 256));
	}

	return value;
}

function readPoint(view, byteOffset, header, origin, fallbackColor, colorOffset){
	let x = view.getInt32(byteOffset + 0, true) * header.scale[0] + header.offset[0];
	let y = view.getInt32(byteOffset + 4, true) * header.scale[1] + header.offset[1];
	let z = view.getInt32(byteOffset + 8, true) * header.scale[2] + header.offset[2];
	let color = fallbackColor;

	if(colorOffset !== null && colorOffset + 5 < header.pointRecordLength){
		let r = view.getUint16(byteOffset + colorOffset + 0, true);
		let g = view.getUint16(byteOffset + colorOffset + 2, true);
		let b = view.getUint16(byteOffset + colorOffset + 4, true);

		color = [
			normalizeColorComponent(r),
			normalizeColorComponent(g),
			normalizeColorComponent(b),
		];
	}

	return {
		x: x - origin.x,
		y: y - origin.y,
		z: z - origin.z,
		color,
	};
}

async function buildPointCloudFromLasRecords(name, header, readByteRange, options = {}){
	let maxPoints = parseInt(options.maxPoints || DEFAULT_MAX_POINTS);

	if(!Number.isFinite(maxPoints)){
		maxPoints = DEFAULT_MAX_POINTS;
	}

	maxPoints = Math.max(1000, maxPoints);
	let fallbackColor = getDefaultColor(options.colorIndex || 0);
	let totalPoints = header.pointCount;
	let skip = Math.max(1, Math.ceil(totalPoints / maxPoints));
	let previewPoints = Math.ceil(totalPoints / skip);
	let positions = new Float32Array(previewPoints * 3);
	let colors = new Uint8Array(previewPoints * 3);
	let origin = new THREE.Vector3(
		(header.mins[0] + header.maxs[0]) / 2,
		(header.mins[1] + header.maxs[1]) / 2,
		(header.mins[2] + header.maxs[2]) / 2,
	);
	let localMin = new THREE.Vector3(Infinity, Infinity, Infinity);
	let localMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
	let colorOffset = getColorOffset(header.pointFormat);
	let maxBatchBytes = options.batchBytes || DEFAULT_BATCH_BYTES;
	let samplesPerBatch = Math.max(1, Math.floor(maxBatchBytes / (header.pointRecordLength * skip)));
	let written = 0;

	for(let firstSample = 0; firstSample < previewPoints; firstSample += samplesPerBatch){
		let sampleCount = Math.min(samplesPerBatch, previewPoints - firstSample);
		let sourceStart = firstSample * skip;
		let sourceEnd = Math.min(totalPoints - 1, (firstSample + sampleCount - 1) * skip);
		let byteStart = header.pointDataOffset + sourceStart * header.pointRecordLength;
		let byteEnd = header.pointDataOffset + (sourceEnd + 1) * header.pointRecordLength;
		let buffer = await readByteRange(byteStart, byteEnd);
		let view = new DataView(buffer);

		for(let i = 0; i < sampleCount && written < previewPoints; i++){
			let sourceIndex = (firstSample + i) * skip;
			let localByteOffset = (sourceIndex - sourceStart) * header.pointRecordLength;

			if(localByteOffset + header.pointRecordLength > view.byteLength){
				continue;
			}

			let point = readPoint(view, localByteOffset, header, origin, fallbackColor, colorOffset);
			let positionIndex = written * 3;

			positions[positionIndex + 0] = point.x;
			positions[positionIndex + 1] = point.y;
			positions[positionIndex + 2] = point.z;
			colors[positionIndex + 0] = point.color[0];
			colors[positionIndex + 1] = point.color[1];
			colors[positionIndex + 2] = point.color[2];

			if(point.x < localMin.x) localMin.x = point.x;
			if(point.y < localMin.y) localMin.y = point.y;
			if(point.z < localMin.z) localMin.z = point.z;
			if(point.x > localMax.x) localMax.x = point.x;
			if(point.y > localMax.y) localMax.y = point.y;
			if(point.z > localMax.z) localMax.z = point.z;

			written++;
		}

		if(options.onProgress){
			options.onProgress(Math.min(1, written / previewPoints));
		}

		await new Promise(resolve => setTimeout(resolve, 0));
	}

	if(written === 0){
		localMin.set(0, 0, 0);
		localMax.set(0, 0, 0);
	}

	let geometry = new THREE.BufferGeometry();
	geometry.setAttribute("position", new THREE.BufferAttribute(positions.subarray(0, written * 3), 3));
	geometry.setAttribute("color", new THREE.BufferAttribute(colors.subarray(0, written * 3), 3, true));
	geometry.boundingBox = new THREE.Box3(localMin, localMax);
	geometry.computeBoundingSphere();

	let diagonal = geometry.boundingBox.getSize(new THREE.Vector3()).length();
	let size = Math.max(0.08, diagonal / 2200);
	let material = new THREE.PointsMaterial({
		size,
		vertexColors: true,
		sizeAttenuation: true,
	});
	let pointcloud = new LocalLasPointCloud(geometry, material, {
		name,
		sourceType: "LAS",
		totalPointCount: totalPoints,
		pointCount: written,
		skip,
		spacing: size,
		boundingBox: geometry.boundingBox,
		header,
	});

	pointcloud.position.copy(origin);
	return pointcloud;
}

export class LocalLasPointCloud extends THREE.Points{
	constructor(geometry, material, metadata){
		super(geometry, material);

		this.name = metadata.name;
		this.metadata = metadata;
		this.isLocalLasPointCloud = true;
		this.boundingBox = metadata.boundingBox.clone();
		this.spacing = metadata.spacing;
		this.profileRequests = [];
		this.visibleNodes = [];
		this.visibleGeometry = [];
		this.boundingBoxNodes = [];
		this.numVisibleNodes = 1;
		this.numVisiblePoints = metadata.pointCount;
		this.deepestVisibleLevel = 0;
		this.frustumCulled = false;
	}

	initialized(){
		return true;
	}

	updateMaterial(){
	}

	updateVisibleBounds(){
	}

	pick(viewer, camera, ray, params = {}){
		if(!this.visible){
			return null;
		}

		let raycaster = new THREE.Raycaster();
		raycaster.ray.copy(ray);
		raycaster.params.Points.threshold = Math.max(this.material.size * 2, this.spacing * 2, 0.05);

		let intersections = raycaster.intersectObject(this, false);
		if(intersections.length === 0){
			return null;
		}

		let hit = intersections[0];

		return {
			position: hit.point.clone(),
			index: hit.index,
			distance: hit.distance,
			pointcloud: this,
		};
	}

	static async fromFile(file, options = {}){
		let headerBytes = Math.min(file.size, 4096);
		let headerBuffer = await file.slice(0, headerBytes).arrayBuffer();
		let header = parseLasHeader(headerBuffer, file.size);

		return LocalLasPointCloud.fromParsedHeader(file.name, header, (byteStart, byteEnd) => {
			return file.slice(byteStart, byteEnd).arrayBuffer();
		}, options);
	}

	static async fromArrayBuffer(buffer, name, options = {}){
		let header = parseLasHeader(buffer, buffer.byteLength);

		return LocalLasPointCloud.fromParsedHeader(name, header, (byteStart, byteEnd) => {
			return Promise.resolve(buffer.slice(byteStart, byteEnd));
		}, options);
	}

	static async fromParsedHeader(name, header, readByteRange, options = {}){
		return buildPointCloudFromLasRecords(name, header, readByteRange, options);
	}

	static fromPreviewData(data){
		let geometry = new THREE.BufferGeometry();
		let positions = new Float32Array(data.positions);
		let colors = new Uint8Array(data.colors);
		let min = new THREE.Vector3(...data.boundingBox.min);
		let max = new THREE.Vector3(...data.boundingBox.max);

		geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
		geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3, true));
		geometry.boundingBox = new THREE.Box3(min, max);
		geometry.computeBoundingSphere();

		let material = new THREE.PointsMaterial({
			size: data.materialSize || Math.max(0.04, geometry.boundingBox.getSize(new THREE.Vector3()).length() / 3000),
			vertexColors: true,
			sizeAttenuation: true,
		});
		let pointcloud = new LocalLasPointCloud(geometry, material, {
			name: data.name,
			sourceType: "LAS",
			totalPointCount: data.totalPointCount || data.pointCount,
			pointCount: data.pointCount,
			skip: data.skip || 1,
			spacing: data.spacing || material.size,
			boundingBox: geometry.boundingBox,
			header: data.header || null,
		});

		pointcloud.position.fromArray(data.position);
		pointcloud.visible = data.visible !== false;
		pointcloud.metadata.previewId = data.previewId || null;
		pointcloud.metadata.maxPoints = data.maxPoints || data.pointCount;
		pointcloud.metadata.fileName = data.fileName || data.name;
		pointcloud.metadata.fileSize = data.fileSize || null;
		pointcloud.metadata.fileLastModified = data.fileLastModified || null;
		pointcloud.metadata.sourceURL = data.sourceURL || null;
		pointcloud.metadata.fileId = data.fileId || null;

		return pointcloud;
	}

	toPreviewData(extra = {}){
		let positions = this.geometry.getAttribute("position");
		let colors = this.geometry.getAttribute("color");
		let boundingBox = this.geometry.boundingBox || this.boundingBox;

		return {
			name: this.name,
			positions: positions.array.buffer.slice(0),
			colors: colors.array.buffer.slice(0),
			position: this.position.toArray(),
			visible: this.visible,
			boundingBox: {
				min: boundingBox.min.toArray(),
				max: boundingBox.max.toArray(),
			},
			materialSize: this.material.size,
			totalPointCount: this.metadata.totalPointCount,
			pointCount: this.metadata.pointCount,
			skip: this.metadata.skip,
			spacing: this.metadata.spacing,
			header: this.metadata.header,
			maxPoints: this.metadata.maxPoints,
			fileId: this.metadata.fileId,
			fileName: this.metadata.fileName,
			fileSize: this.metadata.fileSize,
			fileLastModified: this.metadata.fileLastModified,
			sourceURL: this.metadata.sourceURL,
			...extra,
		};
	}
}
