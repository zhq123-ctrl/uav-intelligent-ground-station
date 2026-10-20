from pathlib import Path
root=Path(r'E:\点云web\potree')
p=root/'src/viewer/viewer.js';t=p.read_text(encoding='utf-8')
anchor='\tloop(timestamp){\n'
assert anchor in t
t=t.replace(anchor,anchor+'\n        if(this.renderingSuspended){ this.clock.getDelta(); return; }\n',1)
p.write_text(t,encoding='utf-8')
p=root/'src/viewer/sidebar.js';t=p.read_text(encoding='utf-8')
t=t.replace('window.rc2CloseDetection = () => { panel.style.display = "none"; };','window.rc2CloseDetection = () => { panel.style.display = "none"; this.viewer.renderingSuspended = false; };',1)
t=t.replace('                    panel.style.display = "flex";','                    this.viewer.renderingSuspended = true;\n                    panel.style.display = "flex";',1)
p.write_text(t,encoding='utf-8')
print('Point cloud rendering pauses while the detection panel is visible.')
