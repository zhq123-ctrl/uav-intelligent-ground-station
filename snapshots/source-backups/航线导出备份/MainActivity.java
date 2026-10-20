package com.pointcloud.rc2;

import android.app.Activity;
import android.content.Intent;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 4210;
    private static final int LOCAL_PORT = 8765;

    private WebView webView;
    private AssetHttpServer assetServer;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        assetServer = new AssetHttpServer(getAssets(), getFilesDir(), LOCAL_PORT, this::notifyModelReceived);
        assetServer.start();

        webView = new WebView(this);
        setContentView(webView, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        configureWebView(webView);
        webView.loadUrl("http://127.0.0.1:" + LOCAL_PORT + "/examples/viewer.html");
    }

    private void configureWebView(WebView view) {
        WebView.setWebContentsDebuggingEnabled(true);

        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);

        view.setWebViewClient(new WebViewClient());
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                Log.d("RC2_WEB", consoleMessage.messageLevel()
                        + " " + consoleMessage.sourceId()
                        + ":" + consoleMessage.lineNumber()
                        + " " + consoleMessage.message());
                return super.onConsoleMessage(consoleMessage);
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }

                MainActivity.this.filePathCallback = filePathCallback;

                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                startActivityForResult(Intent.createChooser(intent, "选择点云或巡检照片"), FILE_CHOOSER_REQUEST);
                return true;
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode != FILE_CHOOSER_REQUEST || filePathCallback == null) {
            return;
        }

        Uri[] results = null;

        if (resultCode == RESULT_OK && data != null) {
            List<Uri> uris = new ArrayList<>();

            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                for (int i = 0; i < count; i++) {
                    uris.add(data.getClipData().getItemAt(i).getUri());
                }
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }

            results = uris.toArray(new Uri[0]);
        }

        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (webView == null) { super.onBackPressed(); return; }
        webView.evaluateJavascript(
                "(function(){var p=document.getElementById('rc2-detection-panel');if(p&&p.style.display!=='none'){var f=p.querySelector('iframe');try{if(f&&f.contentWindow.rc2CloseReport&&f.contentWindow.rc2CloseReport())return true;}catch(e){}if(window.rc2CloseDetection){window.rc2CloseDetection();return true;}}return false;})()",
                value -> {
                    if ("true".equals(value)) return;
                    if (webView.canGoBack()) webView.goBack();
                    else MainActivity.super.onBackPressed();
                }
        );
    }

    @Override
    protected void onDestroy() {
        if (assetServer != null) {
            assetServer.stopServer();
        }

        if (webView != null) {
            webView.destroy();
        }

        super.onDestroy();
    }

    private void notifyModelReceived(String modelJson) {
        if (webView == null) {
            return;
        }

        runOnUiThread(() -> webView.evaluateJavascript(
                "window.rc2Bridge && window.rc2Bridge.onModelReceived && window.rc2Bridge.onModelReceived(" + modelJson + ");",
                null
        ));
    }

    private interface ModelUploadListener {
        void onModelUploaded(String modelJson);
    }

    private static final class AssetHttpServer extends Thread {
        private static final int BUFFER_SIZE = 64 * 1024;
        private static final long MAX_MULTIPART_BYTES = 64L * 1024L * 1024L;
        private static final long MAX_CRACK_REQUEST_BYTES = 180L * 1024L * 1024L;

        private final AssetManager assets;
        private final File modelRoot;
        private final int port;
        private final ModelUploadListener uploadListener;
        private final CrackDetector crackDetector;
        private volatile boolean running = true;
        private ServerSocket serverSocket;

        AssetHttpServer(AssetManager assets, File filesDir, int port, ModelUploadListener uploadListener) {
            this.assets = assets;
            this.modelRoot = new File(filesDir, "uploaded_models");
            this.crackDetector = new CrackDetector(assets, filesDir);
            this.port = port;
            this.uploadListener = uploadListener;
            setName("rc2-asset-server");
        }

        @Override
        public void run() {
            try {
                serverSocket = new ServerSocket(port, 16);

                while (running) {
                    Socket socket = serverSocket.accept();
                    new Thread(() -> handle(socket), "rc2-asset-request").start();
                }
            } catch (IOException ignored) {
            }
        }

        void stopServer() {
            running = false;

            if (serverSocket != null) {
                try {
                    serverSocket.close();
                } catch (IOException ignored) {
                }
            }
        }

        private void handle(Socket socket) {
            try (Socket s = socket) {
                InputStream input = s.getInputStream();
                OutputStream output = s.getOutputStream();
                String requestLine = readAsciiLine(input);

                if (requestLine == null || requestLine.length() == 0) {
                    return;
                }

                String[] parts = requestLine.split(" ");
                if (parts.length < 2) {
                    sendText(output, 400, "Bad request");
                    return;
                }

                String method = parts[0].toUpperCase(Locale.ROOT);
                Map<String, String> headers = readHeaders(input);
                String target = parts[1];
                String query = "";
                String path = target;
                int queryIndex = path.indexOf('?');
                if (queryIndex >= 0) {
                    query = path.substring(queryIndex + 1);
                    path = path.substring(0, queryIndex);
                }

                path = URLDecoder.decode(path, "UTF-8");

                if ("GET".equals(method) && "/api/status".equals(path)) {
                    sendJson(output, 200, createStatusJson());
                    return;
                }

                if ("GET".equals(method) && "/api/models".equals(path)) {
                    sendJson(output, 200, createModelListJson());
                    return;
                }

                if ("POST".equals(method) && "/api/models".equals(path)) {
                    handleModelUpload(input, output, headers, query);
                    return;
                }

                if ("POST".equals(method) && "/api/crack/jobs".equals(path)) {
                    handleCrackDetection(input, output, headers);
                    return;
                }

                if ("GET".equals(method) && path.startsWith("/api/crack/jobs/")) {
                    try { sendJson(output, 200, crackDetector.status(path.substring("/api/crack/jobs/".length()))); }
                    catch(Exception error) { sendJson(output, 404, "{\"error\":\"" + jsonEscape(error.getMessage()) + "\"}"); }
                    return;
                }

                if ("GET".equals(method) && path.startsWith("/generated/")) {
                    sendGeneratedFile(output, path);
                    return;
                }

                if ("GET".equals(method) && path.startsWith("/uploaded/")) {
                    sendUploadedModel(output, path);
                    return;
                }

                if (!"GET".equals(method) && !"HEAD".equals(method)) {
                    sendText(output, 405, "Method not allowed");
                    return;
                }

                if (path.equals("/")) {
                    path = "/examples/viewer.html";
                }

                path = path.replace('\\', '/');
                while (path.startsWith("/")) {
                    path = path.substring(1);
                }

                if (path.contains("..")) {
                    sendText(output, 403, "Forbidden");
                    return;
                }

                sendAsset(output, "www/" + path);
            } catch (IOException ignored) {
            }
        }

        private String readAsciiLine(InputStream input) throws IOException {
            ByteArrayOutputStream line = new ByteArrayOutputStream(128);
            int previous = -1;
            int current;

            while ((current = input.read()) != -1) {
                if (previous == '\r' && current == '\n') {
                    byte[] bytes = line.toByteArray();
                    int length = bytes.length;

                    if (length > 0 && bytes[length - 1] == '\r') {
                        length--;
                    }

                    return new String(bytes, 0, length, StandardCharsets.ISO_8859_1);
                }

                line.write(current);
                previous = current;
            }

            if (line.size() == 0) {
                return null;
            }

            return new String(line.toByteArray(), StandardCharsets.ISO_8859_1);
        }

        private Map<String, String> readHeaders(InputStream input) throws IOException {
            Map<String, String> headers = new LinkedHashMap<>();
            String line;

            while ((line = readAsciiLine(input)) != null && line.length() > 0) {
                int separator = line.indexOf(':');

                if (separator <= 0) {
                    continue;
                }

                String name = line.substring(0, separator).trim().toLowerCase(Locale.ROOT);
                String value = line.substring(separator + 1).trim();
                headers.put(name, value);
            }

            return headers;
        }

        private void handleModelUpload(
                InputStream input,
                OutputStream output,
                Map<String, String> headers,
                String query
        ) throws IOException {
            long contentLength = parseLong(headers.get("content-length"), -1);

            if (contentLength <= 0) {
                sendText(output, 411, "Content-Length required");
                return;
            }

            String contentType = headers.getOrDefault("content-type", "");

            if (contentType.toLowerCase(Locale.ROOT).startsWith("multipart/form-data")) {
                handleMultipartUpload(input, output, headers, query, contentLength, contentType);
                return;
            }

            String name = firstNonEmpty(
                    queryValue(query, "name"),
                    headers.get("x-file-name"),
                    "model.pcd"
            );
            storeUploadedModel(input, output, contentLength, sanitizeFileName(name));
        }

        private void handleCrackDetection(
                InputStream input,
                OutputStream output,
                Map<String, String> headers
        ) throws IOException {
            long contentLength = parseLong(headers.get("content-length"), -1);
            if (contentLength <= 0) {
                sendText(output, 411, "Content-Length required");
                return;
            }
            if (contentLength > MAX_CRACK_REQUEST_BYTES || contentLength > Integer.MAX_VALUE) {
                sendText(output, 413, "Photo request is too large");
                return;
            }
            byte[] body = readFixedBytes(input, (int) contentLength);
            if (body.length != contentLength) {
                sendText(output, 400, "Incomplete request");
                return;
            }
            try {
                sendJson(output, 202, crackDetector.start(new String(body, StandardCharsets.UTF_8)));
            } catch (IllegalArgumentException error) {
                sendJson(output, 400, "{\"error\":\"" + jsonEscape(error.getMessage()) + "\"}");
            } catch (Throwable error) {
                Log.e("RC2_CRACK", "Mobile inference failed", error);
                sendJson(output, 500, "{\"error\":\"移动端检测失败：" + jsonEscape(error.getMessage()) + "\"}");
            }
        }

        private void sendGeneratedFile(OutputStream output, String requestPath) throws IOException {
            String relative = requestPath.substring("/generated/".length());
            try {
                File file = crackDetector.resolve(relative);
                if (!file.isFile()) {
                    sendText(output, 404, "Not found");
                    return;
                }
                sendFile(output, file, mime(file.getName()));
            } catch (SecurityException error) {
                sendText(output, 403, "Forbidden");
            }
        }

        private void handleMultipartUpload(
                InputStream input,
                OutputStream output,
                Map<String, String> headers,
                String query,
                long contentLength,
                String contentType
        ) throws IOException {
            if (contentLength > MAX_MULTIPART_BYTES) {
                sendText(output, 413, "Use raw application/octet-stream upload for PCD files larger than 64 MB");
                return;
            }

            String boundary = extractBoundary(contentType);
            if (boundary.length() == 0) {
                sendText(output, 400, "Missing multipart boundary");
                return;
            }

            byte[] body = readFixedBytes(input, (int) contentLength);
            MultipartFilePart part = findMultipartFile(body, boundary);

            if (part == null || part.data.length == 0) {
                sendText(output, 400, "Missing file part");
                return;
            }

            String name = firstNonEmpty(queryValue(query, "name"), part.fileName, "model.pcd");
            storeUploadedModel(new java.io.ByteArrayInputStream(part.data), output, part.data.length, sanitizeFileName(name));
        }

        private void storeUploadedModel(
                InputStream input,
                OutputStream output,
                long contentLength,
                String fileName
        ) throws IOException {
            String lowerFileName = fileName.toLowerCase(Locale.ROOT);
            boolean isPcd = lowerFileName.endsWith(".pcd");
            boolean isLas = lowerFileName.endsWith(".las") || lowerFileName.endsWith(".laz");

            if (!isPcd && !isLas) {
                sendText(output, 415, "Only .pcd, .las, and .laz model uploads are supported");
                return;
            }

            if (!modelRoot.exists() && !modelRoot.mkdirs()) {
                sendText(output, 500, "Cannot create model storage");
                return;
            }

            String modelId = "pcd_" + System.currentTimeMillis();
            File modelDir = new File(modelRoot, modelId);

            if (!modelDir.mkdirs()) {
                sendText(output, 500, "Cannot create model folder");
                return;
            }

            String storedFileName = isPcd ? "model.pcd" : (lowerFileName.endsWith(".laz") ? "model.laz" : "model.las");
            File modelFile = new File(modelDir, storedFileName);
            long written;

            try (FileOutputStream fileOutput = new FileOutputStream(modelFile)) {
                written = copyFixedLength(input, fileOutput, contentLength);
            }

            if (written != contentLength) {
                modelFile.delete();
                modelDir.delete();
                sendText(output, 400, "Incomplete upload");
                return;
            }

            String modelJson = "{"
                    + "\"id\":\"" + jsonEscape(modelId) + "\","
                    + "\"name\":\"" + jsonEscape(fileName) + "\","
                    + "\"type\":\"" + (isPcd ? "pcd" : (lowerFileName.endsWith(".laz") ? "laz" : "las")) + "\","
                    + "\"size\":" + written + ","
                    + "\"uploadedAt\":\"" + jsonEscape(utcNow()) + "\","
                    + "\"url\":\"/uploaded/" + jsonEscape(modelId) + "/" + jsonEscape(storedFileName) + "\""
                    + "}";

            try (FileOutputStream metadataOutput = new FileOutputStream(new File(modelDir, "model.json"))) {
                metadataOutput.write(modelJson.getBytes(StandardCharsets.UTF_8));
            }

            sendJson(output, 201, modelJson);

            if (uploadListener != null) {
                uploadListener.onModelUploaded(modelJson);
            }
        }

        private long copyFixedLength(InputStream input, OutputStream output, long length) throws IOException {
            byte[] buffer = new byte[BUFFER_SIZE];
            long remaining = length;
            long written = 0;

            while (remaining > 0) {
                int toRead = (int) Math.min(buffer.length, remaining);
                int read = input.read(buffer, 0, toRead);

                if (read == -1) {
                    break;
                }

                output.write(buffer, 0, read);
                remaining -= read;
                written += read;
            }

            output.flush();
            return written;
        }

        private byte[] readFixedBytes(InputStream input, int length) throws IOException {
            byte[] bytes = new byte[length];
            int offset = 0;

            while (offset < length) {
                int read = input.read(bytes, offset, length - offset);

                if (read == -1) {
                    break;
                }

                offset += read;
            }

            if (offset == length) {
                return bytes;
            }

            byte[] partial = new byte[offset];
            System.arraycopy(bytes, 0, partial, 0, offset);
            return partial;
        }

        private MultipartFilePart findMultipartFile(byte[] body, String boundary) {
            String text = new String(body, StandardCharsets.ISO_8859_1);
            String marker = "--" + boundary;
            int searchFrom = 0;

            while (true) {
                int partStart = text.indexOf(marker, searchFrom);

                if (partStart < 0) {
                    return null;
                }

                partStart += marker.length();

                if (partStart + 1 < text.length() && text.charAt(partStart) == '-' && text.charAt(partStart + 1) == '-') {
                    return null;
                }

                if (text.startsWith("\r\n", partStart)) {
                    partStart += 2;
                }

                int headerEnd = text.indexOf("\r\n\r\n", partStart);

                if (headerEnd < 0) {
                    return null;
                }

                String partHeaders = text.substring(partStart, headerEnd);
                int dataStart = headerEnd + 4;
                int nextBoundary = text.indexOf("\r\n" + marker, dataStart);

                if (nextBoundary < 0) {
                    return null;
                }

                String lowerHeaders = partHeaders.toLowerCase(Locale.ROOT);

                if (lowerHeaders.contains("filename=") || lowerHeaders.contains("name=\"file\"")) {
                    byte[] data = new byte[nextBoundary - dataStart];
                    System.arraycopy(body, dataStart, data, 0, data.length);
                    return new MultipartFilePart(extractMultipartFileName(partHeaders), data);
                }

                searchFrom = nextBoundary + 2;
            }
        }

        private String extractMultipartFileName(String headers) {
            String lower = headers.toLowerCase(Locale.ROOT);
            int index = lower.indexOf("filename=");

            if (index < 0) {
                return "";
            }

            int valueStart = index + "filename=".length();

            if (valueStart < headers.length() && headers.charAt(valueStart) == '"') {
                int valueEnd = headers.indexOf('"', valueStart + 1);
                return valueEnd > valueStart ? headers.substring(valueStart + 1, valueEnd) : "";
            }

            int valueEnd = headers.indexOf(';', valueStart);
            if (valueEnd < 0) {
                valueEnd = headers.length();
            }

            return headers.substring(valueStart, valueEnd).trim();
        }

        private String extractBoundary(String contentType) {
            String[] parts = contentType.split(";");

            for (String part : parts) {
                String trimmed = part.trim();

                if (trimmed.toLowerCase(Locale.ROOT).startsWith("boundary=")) {
                    String boundary = trimmed.substring("boundary=".length());

                    if (boundary.startsWith("\"") && boundary.endsWith("\"") && boundary.length() > 1) {
                        boundary = boundary.substring(1, boundary.length() - 1);
                    }

                    return boundary;
                }
            }

            return "";
        }

        private String createStatusJson() {
            StringBuilder addresses = new StringBuilder();
            StringBuilder uploadUrls = new StringBuilder();
            List<String> localAddresses = getLocalIpv4Addresses();

            for (int i = 0; i < localAddresses.size(); i++) {
                if (i > 0) {
                    addresses.append(',');
                    uploadUrls.append(',');
                }

                String address = localAddresses.get(i);
                addresses.append('"').append(jsonEscape(address)).append('"');
                uploadUrls.append('"')
                        .append(jsonEscape("http://" + address + ":" + port + "/api/models"))
                        .append('"');
            }

            return "{"
                    + "\"crackRuntime\":\"android-onnx-cpu\",\"supportsAsyncCrackJobs\":true,"
                    + "\"port\":" + port + ","
                    + "\"addresses\":[" + addresses + "],"
                    + "\"uploadUrls\":[" + uploadUrls + "]"
                    + "}";
        }

        private List<String> getLocalIpv4Addresses() {
            List<String> addresses = new ArrayList<>();

            try {
                List<NetworkInterface> interfaces = Collections.list(NetworkInterface.getNetworkInterfaces());

                for (NetworkInterface networkInterface : interfaces) {
                    if (!networkInterface.isUp() || networkInterface.isLoopback()) {
                        continue;
                    }

                    for (InetAddress address : Collections.list(networkInterface.getInetAddresses())) {
                        if (address instanceof Inet4Address && !address.isLoopbackAddress()) {
                            addresses.add(address.getHostAddress());
                        }
                    }
                }
            } catch (Exception ignored) {
            }

            return addresses;
        }

        private String createModelListJson() {
            StringBuilder builder = new StringBuilder();
            builder.append("{\"models\":[");

            File[] folders = modelRoot.listFiles(File::isDirectory);
            int count = 0;

            if (folders != null) {
                for (File folder : folders) {
                    File pcdFile = findStoredModelFile(folder);
                    File metadataFile = new File(folder, "model.json");

                    if (!pcdFile.isFile()) {
                        continue;
                    }

                    if (count > 0) {
                        builder.append(',');
                    }

                    String metadata = readFileText(metadataFile);

                    if (metadata.length() > 0) {
                        builder.append(metadata);
                    } else {
                        builder.append("{")
                                .append("\"id\":\"").append(jsonEscape(folder.getName())).append("\",")
                                .append("\"name\":\"").append(jsonEscape(pcdFile.getName())).append("\",")
                                .append("\"type\":\"").append(jsonEscape(extensionOf(pcdFile.getName()))).append("\",")
                                .append("\"size\":").append(pcdFile.length()).append(',')
                                .append("\"url\":\"/uploaded/").append(jsonEscape(folder.getName())).append("/")
                                .append(jsonEscape(pcdFile.getName())).append("\"")
                                .append("}");
                    }

                    count++;
                }
            }

            builder.append("]}");
            return builder.toString();
        }

        private void sendUploadedModel(OutputStream output, String path) throws IOException {
            String[] parts = path.split("/");

            if (parts.length != 4 || !"uploaded".equals(parts[1])) {
                sendText(output, 404, "Not found");
                return;
            }

            String modelId = parts[2];

            if (!modelId.matches("[A-Za-z0-9._-]+")) {
                sendText(output, 403, "Forbidden");
                return;
            }

            String requestedFile = parts[3];

            if (!requestedFile.matches("model\\.(pcd|las|laz)")) {
                sendText(output, 403, "Forbidden");
                return;
            }

            File pcdFile = new File(new File(modelRoot, modelId), requestedFile);

            if (!pcdFile.isFile()) {
                sendText(output, 404, "Not found");
                return;
            }

            sendFile(output, pcdFile, "application/octet-stream");
        }

        private File findStoredModelFile(File folder) {
            for (String fileName : new String[]{"model.pcd", "model.las", "model.laz"}) {
                File file = new File(folder, fileName);

                if (file.isFile()) {
                    return file;
                }
            }

            return new File(folder, "model.pcd");
        }

        private String extensionOf(String fileName) {
            int index = fileName.lastIndexOf('.');

            if (index < 0 || index == fileName.length() - 1) {
                return "";
            }

            return fileName.substring(index + 1).toLowerCase(Locale.ROOT);
        }

        private void sendAsset(OutputStream output, String assetPath) throws IOException {
            try (InputStream input = new BufferedInputStream(assets.open(assetPath))) {
                String header = "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: " + mime(assetPath) + "\r\n"
                        + "Cache-Control: no-cache\r\n"
                        + "Connection: close\r\n\r\n";
                output.write(header.getBytes(StandardCharsets.UTF_8));

                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    output.write(buffer, 0, read);
                }
                output.flush();
            } catch (IOException e) {
                sendText(output, 404, "Not found");
            }
        }

        private void sendFile(OutputStream output, File file, String contentType) throws IOException {
            String header = "HTTP/1.1 200 OK\r\n"
                    + "Content-Type: " + contentType + "\r\n"
                    + "Content-Length: " + file.length() + "\r\n"
                    + "Cache-Control: no-cache\r\n"
                    + "Access-Control-Allow-Origin: *\r\n"
                    + "Connection: close\r\n\r\n";
            output.write(header.getBytes(StandardCharsets.UTF_8));

            try (InputStream input = new BufferedInputStream(new FileInputStream(file))) {
                byte[] buffer = new byte[BUFFER_SIZE];
                int read;

                while ((read = input.read(buffer)) != -1) {
                    output.write(buffer, 0, read);
                }
            }

            output.flush();
        }

        private void sendJson(OutputStream output, int status, String body) throws IOException {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            String header = "HTTP/1.1 " + status + " " + reasonPhrase(status) + "\r\n"
                    + "Content-Type: application/json; charset=utf-8\r\n"
                    + "Content-Length: " + bytes.length + "\r\n"
                    + "Cache-Control: no-cache\r\n"
                    + "Access-Control-Allow-Origin: *\r\n"
                    + "Connection: close\r\n\r\n";
            output.write(header.getBytes(StandardCharsets.UTF_8));
            output.write(bytes);
            output.flush();
        }

        private void sendText(OutputStream output, int status, String body) throws IOException {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            String header = "HTTP/1.1 " + status + " " + reasonPhrase(status) + "\r\n"
                    + "Content-Type: text/plain; charset=utf-8\r\n"
                    + "Content-Length: " + bytes.length + "\r\n"
                    + "Access-Control-Allow-Origin: *\r\n"
                    + "Connection: close\r\n\r\n";
            output.write(header.getBytes(StandardCharsets.UTF_8));
            output.write(bytes);
            output.flush();
        }

        private String reasonPhrase(int status) {
            switch (status) {
                case 200:
                    return "OK";
                case 201:
                    return "Created";
                case 400:
                    return "Bad Request";
                case 403:
                    return "Forbidden";
                case 404:
                    return "Not Found";
                case 405:
                    return "Method Not Allowed";
                case 411:
                    return "Length Required";
                case 413:
                    return "Payload Too Large";
                case 415:
                    return "Unsupported Media Type";
                case 500:
                    return "Internal Server Error";
                default:
                    return "Status";
            }
        }

        private String mime(String path) {
            String lower = path.toLowerCase(Locale.ROOT);

            if (lower.endsWith(".html")) return "text/html; charset=utf-8";
            if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript; charset=utf-8";
            if (lower.endsWith(".css")) return "text/css; charset=utf-8";
            if (lower.endsWith(".json")) return "application/json; charset=utf-8";
            if (lower.endsWith(".csv")) return "text/csv; charset=utf-8";
            if (lower.endsWith(".wasm")) return "application/wasm";
            if (lower.endsWith(".png")) return "image/png";
            if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
            if (lower.endsWith(".svg")) return "image/svg+xml";
            if (lower.endsWith(".gif")) return "image/gif";
            if (lower.endsWith(".ico")) return "image/x-icon";
            if (lower.endsWith(".las") || lower.endsWith(".laz") || lower.endsWith(".pcd") || lower.endsWith(".bin")) return "application/octet-stream";

            return "application/octet-stream";
        }

        private String sanitizeFileName(String name) {
            String sanitized = firstNonEmpty(name, "model.pcd")
                    .replace('\\', '/');
            int slashIndex = sanitized.lastIndexOf('/');

            if (slashIndex >= 0) {
                sanitized = sanitized.substring(slashIndex + 1);
            }

            sanitized = sanitized.replaceAll("[^A-Za-z0-9._-]", "_");

            if (sanitized.length() == 0) {
                sanitized = "model.pcd";
            }

            return sanitized;
        }

        private String queryValue(String query, String key) {
            if (query == null || query.length() == 0) {
                return "";
            }

            String[] pairs = query.split("&");

            for (String pair : pairs) {
                int separator = pair.indexOf('=');
                String name = separator >= 0 ? pair.substring(0, separator) : pair;

                try {
                    name = URLDecoder.decode(name, "UTF-8");

                    if (!key.equals(name)) {
                        continue;
                    }

                    String value = separator >= 0 ? pair.substring(separator + 1) : "";
                    return URLDecoder.decode(value, "UTF-8");
                } catch (Exception ignored) {
                }
            }

            return "";
        }

        private String firstNonEmpty(String... values) {
            for (String value : values) {
                if (value != null && value.trim().length() > 0) {
                    return value.trim();
                }
            }

            return "";
        }

        private long parseLong(String value, long fallback) {
            try {
                return Long.parseLong(value);
            } catch (Exception ignored) {
                return fallback;
            }
        }

        private String readFileText(File file) {
            if (file == null || !file.isFile()) {
                return "";
            }

            try (InputStream input = new FileInputStream(file)) {
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                byte[] buffer = new byte[BUFFER_SIZE];
                int read;

                while ((read = input.read(buffer)) != -1) {
                    output.write(buffer, 0, read);
                }

                return output.toString("UTF-8");
            } catch (IOException ignored) {
                return "";
            }
        }

        private String utcNow() {
            SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT);
            format.setTimeZone(TimeZone.getTimeZone("UTC"));
            return format.format(new java.util.Date());
        }

        private String jsonEscape(String value) {
            if (value == null) {
                return "";
            }

            StringBuilder builder = new StringBuilder(value.length() + 8);

            for (int i = 0; i < value.length(); i++) {
                char c = value.charAt(i);

                switch (c) {
                    case '\\':
                        builder.append("\\\\");
                        break;
                    case '"':
                        builder.append("\\\"");
                        break;
                    case '\n':
                        builder.append("\\n");
                        break;
                    case '\r':
                        builder.append("\\r");
                        break;
                    case '\t':
                        builder.append("\\t");
                        break;
                    default:
                        if (c < 0x20) {
                            builder.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                        } else {
                            builder.append(c);
                        }
                        break;
                }
            }

            return builder.toString();
        }

        private static final class MultipartFilePart {
            final String fileName;
            final byte[] data;

            MultipartFilePart(String fileName, byte[] data) {
                this.fileName = fileName;
                this.data = data;
            }
        }
    }
}
