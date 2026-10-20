const SCENE_STORAGE_KEY = "potree.viewer.savedScene.v1";
const DB_NAME = "potree-local-scene";
const DB_VERSION = 2;
const HANDLE_STORE = "fileHandles";
const PREVIEW_STORE = "pointcloudPreviews";

export function supportsFileHandles(){
	return typeof window !== "undefined"
		&& typeof window.showOpenFilePicker === "function"
		&& typeof indexedDB !== "undefined";
}

export function getSavedScene(){
	let raw = localStorage.getItem(SCENE_STORAGE_KEY);

	if(!raw){
		return null;
	}

	try{
		return JSON.parse(raw);
	}catch(e){
		console.warn("Failed to parse saved scene", e);
		return null;
	}
}

export function saveScene(data){
	localStorage.setItem(SCENE_STORAGE_KEY, JSON.stringify(data));
}

export function clearSavedScene(){
	localStorage.removeItem(SCENE_STORAGE_KEY);
}

export function createFileId(file){
	return `${file.name}:${file.size}:${file.lastModified || 0}`;
}

function openDatabase(){
	return new Promise((resolve, reject) => {
		let request = indexedDB.open(DB_NAME, DB_VERSION);

		request.onupgradeneeded = () => {
			let db = request.result;

			if(!db.objectStoreNames.contains(HANDLE_STORE)){
				db.createObjectStore(HANDLE_STORE);
			}

			if(!db.objectStoreNames.contains(PREVIEW_STORE)){
				db.createObjectStore(PREVIEW_STORE);
			}
		};

		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

function transaction(storeName, mode, callback){
	return openDatabase().then(db => {
		return new Promise((resolve, reject) => {
			let tx = db.transaction(storeName, mode);
			let store = tx.objectStore(storeName);
			let request = callback(store);

			tx.oncomplete = () => {
				db.close();
				resolve(request && request.result);
			};
			tx.onerror = () => {
				db.close();
				reject(tx.error);
			};
		});
	});
}

export async function storeFileHandle(id, handle){
	if(!supportsFileHandles() || !handle){
		return;
	}

	await transaction(HANDLE_STORE, "readwrite", store => store.put(handle, id));
}

export async function getFileHandle(id){
	if(!supportsFileHandles() || !id){
		return null;
	}

	return transaction(HANDLE_STORE, "readonly", store => store.get(id));
}

export async function clearFileHandles(){
	if(!supportsFileHandles()){
		return;
	}

	await transaction(HANDLE_STORE, "readwrite", store => store.clear());
}

export async function storePointCloudPreview(id, data){
	if(typeof indexedDB === "undefined" || !id || !data){
		return;
	}

	await transaction(PREVIEW_STORE, "readwrite", store => store.put(data, id));
}

export async function getPointCloudPreview(id){
	if(typeof indexedDB === "undefined" || !id){
		return null;
	}

	return transaction(PREVIEW_STORE, "readonly", store => store.get(id));
}

export async function clearPointCloudPreviews(){
	if(typeof indexedDB === "undefined"){
		return;
	}

	await transaction(PREVIEW_STORE, "readwrite", store => store.clear());
}

export async function hasReadPermission(handle){
	if(!handle || !handle.queryPermission){
		return true;
	}

	return await handle.queryPermission({mode: "read"}) === "granted";
}

export async function requestReadPermission(handle){
	if(!handle || !handle.queryPermission || !handle.requestPermission){
		return true;
	}

	if(await hasReadPermission(handle)){
		return true;
	}

	return await handle.requestPermission({mode: "read"}) === "granted";
}
