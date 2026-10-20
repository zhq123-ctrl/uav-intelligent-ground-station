from pathlib import Path
p=Path(r'E:\点云web\potree\examples\crack_detection.html')
t=p.read_text(encoding='utf-8')
t=t.replace('<button id="clear" class="secondary" disabled>清空</button>','<button id="clear" class="secondary" disabled>清空</button><button id="resume" class="secondary hidden">查看正在运行的检测</button>')
t=t.replace("document.querySelector('#runtimeNotice').textContent = '内置双模型", "if(sessionStorage.getItem('rc2ActiveCrackTask')) document.querySelector('#resume').classList.remove('hidden');\n                document.querySelector('#runtimeNotice').textContent = '内置双模型")
t=t.replace('const fetchJson = async (url, options = {}) => {','const fetchJson = async (url, options = {}, timeoutMs = 30000) => {')
t=t.replace("const response = await fetch(url, {...options,signal:AbortSignal.timeout(30000)});", "const response = await fetch(url, timeoutMs ? {...options,signal:AbortSignal.timeout(timeoutMs)} : options);")
t=t.replace('if(!response.ok) throw new Error(data.error || `检测服务 HTTP ${response.status}`);','if(!response.ok){const error = new Error(data.error || `检测服务 HTTP ${response.status}`); error.status = response.status; throw error;}')
t=t.replace('runButton.addEventListener("click", async () => {','async function runDetection(){')
t=t.replace('const images = await Promise.all(files.map(readFile));',"const pending = localRuntime ? JSON.parse(sessionStorage.getItem('rc2ActiveCrackTask') || 'null') : null;\n                const images = pending ? [] : await Promise.all(files.map(readFile));")
t=t.replace('let data = await fetchJson(`${serviceBase}/api/crack/jobs`,', 'let data = pending ? await fetchJson(`${serviceBase}/api/crack/jobs/${encodeURIComponent(pending.taskId)}`,{cache:\'no-store\'}) : await fetchJson(`${serviceBase}/api/crack/jobs`,')
t=t.replace('maxEdge:localRuntime?selectedQuality:0})});','maxEdge:localRuntime?selectedQuality:0})},localRuntime?30000:0);')
t=t.replace("if(data.state === 'failed') throw new Error(data.error || '平板检测失败');", "if(data.state === 'failed'){sessionStorage.removeItem('rc2ActiveCrackTask');throw new Error(data.error || '平板检测失败');}")
t=t.replace('}catch(error){ status.className = "status error";', '}catch(error){ if(error.status === 404) sessionStorage.removeItem("rc2ActiveCrackTask"); status.className = "status error";')
t=t.replace('finally{ busy = false; input.disabled = false; runButton.disabled = files.length === 0; clearButton.disabled = files.length === 0; }', 'finally{ busy = false; input.disabled = false; runButton.disabled = files.length === 0; clearButton.disabled = files.length === 0; document.querySelector("#resume").classList.toggle("hidden",!sessionStorage.getItem("rc2ActiveCrackTask")); }')
end=t.rfind('\n\t\t});\n\t</script>')
assert end>=0
t=t[:end]+'''\n        }
        runButton.addEventListener('click',runDetection);
        document.querySelector('#resume').addEventListener('click',runDetection);
\t</script>'''+t[end+len('\n\t\t});\n\t</script>'):]
p.write_text(t,encoding='utf-8')
print('Resume handling and desktop compatibility finished.')
