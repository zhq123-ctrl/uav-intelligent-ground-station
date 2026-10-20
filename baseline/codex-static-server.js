const http = require("http");
const fs = require("fs");
const path = require("path");

const root = process.cwd();
const port = Number(process.env.PORT || 1234);
const host = "127.0.0.1";
const mimeTypes = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".wasm": "application/wasm",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".svg": "image/svg+xml",
	".gif": "image/gif",
	".ico": "image/x-icon",
	".bin": "application/octet-stream",
	".las": "application/octet-stream",
	".laz": "application/octet-stream",
};

function sendFile(file, response){
	const extension = path.extname(file).toLowerCase();

	response.writeHead(200, {
		"Content-Type": mimeTypes[extension] || "application/octet-stream",
	});
	fs.createReadStream(file).pipe(response);
}

const server = http.createServer((request, response) => {
	try{
		const url = new URL(request.url, `http://${host}:${port}`);
		let pathname = decodeURIComponent(url.pathname);

		if(pathname === "/"){
			pathname = "/examples/viewer.html";
		}

		let file = path.normalize(path.join(root, `.${pathname}`));

		if(!file.startsWith(root)){
			response.writeHead(403);
			response.end("Forbidden");
			return;
		}

		fs.stat(file, (error, stats) => {
			if(error){
				response.writeHead(404);
				response.end("Not found");
				return;
			}

			if(stats.isDirectory()){
				file = path.join(file, "index.html");
			}

			sendFile(file, response);
		});
	}catch(error){
		response.writeHead(500);
		response.end(error.message);
	}
});

server.listen(port, host, () => {
	console.log(`Static server running at http://${host}:${port}`);
});
