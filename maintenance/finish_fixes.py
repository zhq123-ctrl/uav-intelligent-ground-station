from pathlib import Path
root=Path(r'E:\点云web\potree')
p=root/'src/viewer/sidebar.js'
t=p.read_text(encoding='utf-8')
t=t.replace('''        if(firstImported){
            this.focusPointCloudModel(firstImported);
            try{ await this.saveCurrentScene(); }''','''        if(firstImported){
            await new Promise(resolve => {
                const finished = () => { this.viewer.removeEventListener("focusing_finished", finished); resolve(); };
                this.viewer.addEventListener("focusing_finished", finished);
                this.focusPointCloudModel(firstImported);
            });
            try{ await this.saveCurrentScene(); }''',1)
p.write_text(t,encoding='utf-8')
print('Import snapshot now waits for camera focus.')
