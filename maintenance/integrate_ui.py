from pathlib import Path
from shutil import copy2
r=Path(r'E:\点云web\potree'); b=Path(r'E:\无人机\界面整合备份');b.mkdir(exist_ok=True)
p=r/'src/viewer/sidebar.js';copy2(p,b/'sidebar.js');t=p.read_text(encoding='utf-8')
needle="\t\t$('#potree_version_number').html(Potree.version.major + \".\" + Potree.version.minor + Potree.version.suffix);"
assert needle in t;t=t.replace(needle,needle+'\n        this.initGroundStationLayout();',1)
method=r'''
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

'''
anchor='\tinitToolbar(){';assert anchor in t;t=t.replace(anchor,method+anchor,1);p.write_text(t,encoding='utf-8')
p=r/'src/viewer/potree.css';copy2(p,b/'potree.css');t=p.read_text(encoding='utf-8');t+=r'''
/* Ground station workspace: original controls retain their event handlers. */
#potree_sidebar_container:has(.gs-layout){background:#0d1826;border-right:1px solid #26394d;scrollbar-color:#375068 #0d1826;scrollbar-width:thin}
.gs-layout{--font-color:#d7e3ee;--bg-color:#0d1826;--bg-color-2:#16273a;--bg-hover-color:#213b52;color:#d7e3ee!important;font-family:"Microsoft YaHei",system-ui,sans-serif!important;font-size:14px!important}
.gs-layout *{box-sizing:border-box}
.gs-header{padding:24px 18px 18px;background:linear-gradient(145deg,#17324a,#0d1826);border-bottom:1px solid #293c50}
.gs-eyebrow{font-size:11px;color:#77c9c4;letter-spacing:2px;margin-bottom:9px}.gs-header h1{font-size:21px;font-weight:650;color:#f1f7fb;margin:0 0 18px;line-height:1.4}
.gs-quick,.gs-action-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.gs-tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;padding:10px 12px;position:sticky;top:0;z-index:10;background:#0d1826;border-bottom:1px solid #243749}
.gs-layout button{min-height:44px;border:1px solid #365169;border-radius:8px;background:#1a3045;color:#d9e7f2;font-family:inherit;font-size:13px;padding:10px 12px;cursor:pointer;touch-action:manipulation;line-height:1.4;transition:background .15s}
.gs-layout button:hover{background:#284861}.gs-layout button:focus-visible,.gs-layout input:focus-visible,.gs-layout select:focus-visible,.gs-layout summary:focus-visible{outline:2px solid #54d1c4;outline-offset:2px}
.gs-layout button:disabled{opacity:.45;cursor:wait}.gs-tabs button{background:transparent;border-color:transparent;font-size:14px;font-weight:600;padding:10px 6px;color:#91aabe}.gs-tabs button[aria-selected="true"]{background:#1c4a50;border-color:#397c7c;color:#aaf7e8}
.gs-panel{padding:16px 14px 24px}.gs-panel[hidden]{display:none!important}.gs-intro{margin:0 0 18px}.gs-intro h2{font-size:18px;color:#f1f6fa;margin:2px 0 8px;font-weight:600}.gs-intro p{margin:0;color:#91aabe;font-size:12px;line-height:1.7}
.gs-group{border:1px solid #2c4155;border-radius:10px;margin:12px 0;background:#112235;overflow:hidden}.gs-group summary{min-height:48px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;padding:12px;color:#dceaf5;font-size:14px;font-weight:600;list-style:none}.gs-group summary::-webkit-details-marker{display:none}.gs-group summary:after{content:'+';font-size:20px;font-weight:400;color:#76aea9}.gs-group[open] summary:after{content:'−'}.gs-group[open] summary{border-bottom:1px solid #2c4155}.gs-group-body{padding:14px;display:grid;gap:12px}
.gs-group-body>div{max-width:none!important;margin-top:0!important;border-top:0!important;padding-top:0!important}.gs-layout input:not([type=checkbox]):not([type=radio]):not([type=file]),.gs-layout select{min-height:42px;min-width:0;max-width:100%;width:100%;border:1px solid #3a5166;border-radius:6px;background:#0b1928;color:#e5edf5;padding:8px;font-size:13px;font-family:inherit}.gs-layout label{font-size:12px!important;color:#a5bfd1;line-height:1.7}.gs-layout .gs-primary{background:#34b8a3;border-color:#34b8a3;color:#052b26;font-weight:700}.gs-layout .gs-primary:hover{background:#67d4c2}.gs-layout .gs-danger{color:#f0a6a5;border-color:#64464c;background:#302630}
.gs-layout .divider{background:none;border:0;margin:14px 0 10px;text-align:left;color:#80a8bf;font-size:12px}.gs-layout .divider:before,.gs-layout .divider:after{display:none}.gs-layout #pointcloud_model_manager{padding:0!important}.gs-layout #pointcloud_model_manager>div{margin-bottom:12px!important;gap:8px!important}.gs-layout #pointcloud_model_pick_file{width:100%}.gs-layout #pointcloud_model_status{color:#90bbc9;font-size:12px!important;line-height:1.7;overflow-wrap:anywhere;margin:12px 0}
.gs-layout #pointcloud_model_list>div{border-color:#304a60!important;background:#122639;padding:12px!important;border-radius:8px;margin:10px 0!important}.gs-layout #pointcloud_model_list button{min-height:38px;padding:8px;font-size:12px}.gs-layout .ui-slider{margin:12px 8px;background:#30495e;border:0;height:6px}.gs-layout .ui-slider-handle{width:22px;height:22px;top:-8px;background:#7dcdbf;border:2px solid #112235;border-radius:50%}.gs-layout .gs-action-row img{width:18px;height:18px;vertical-align:middle;margin-right:8px}.gs-layout #navigation img{width:38px;height:38px;object-fit:contain;padding:6px;margin:3px;border-radius:6px;background:#1c354b}
.gs-detection-steps{display:grid;gap:12px;margin:22px 0}.gs-detection-steps>div{display:flex;align-items:center;gap:14px;padding:16px 12px;border-bottom:1px solid #263e52}.gs-detection-steps b{font-size:19px;color:#55bfad}.gs-detection-steps span{font-size:14px;color:#c8dbe8}.gs-layout #open_crack_detection{width:100%;margin:12px 0!important}.gs-layout #potree_menu{margin:0}.gs-layout #potree_menu>h3{background:#182d40;border:1px solid #2b4559;border-radius:7px;padding:12px;font-size:14px;margin:10px 0;color:#bdd2e1}.gs-layout #potree_menu>div{padding:10px 6px}.gs-layout #sidebar_header{margin-top:24px;font-size:11px}.gs-layout .potree_sidebar_brand{margin:0;flex-wrap:wrap}.gs-layout #potree_languages{padding:8px 0}.gs-layout #scene_objects{font-size:12px}
''';p.write_text(t,encoding='utf-8')
p=r/'android-rc2/app/build.gradle';copy2(p,b/'build.gradle');t=p.read_text(encoding='utf-8').replace('versionCode 22','versionCode 23').replace('versionName "rc2-operations4"','versionName "rc2-operations5"');p.write_text(t,encoding='utf-8')
print('Integrated workspace tabs and touch layout; existing control IDs and handlers preserved.')
