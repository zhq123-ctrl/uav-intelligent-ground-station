from pathlib import Path
p=Path(r'E:\点云web\potree\src\viewer\sidebar.js')
s=p.read_text(encoding='utf-8')
old='<button id="route_export_refresh" type="button">刷新可导出路线</button>'
assert old in s
s=s.replace(old,old+'<button id="route_export_test_coordinates" type="button">从首航点填入测试坐标</button><p class="gs-export-note">测试按钮只填入 X、Y、Z（首航点 Z 减 10），用于检查文件生成，不能用于实际飞行。</p>',1)
old="        window.rc2RouteSaveResult=(ok,message)=>"
insert='''        container.querySelector('#route_export_test_coordinates').onclick=()=>{
            const first=this.droneWaypointTool.waypoints[0];
            if(!first){status.textContent='还没有航点，请先生成或添加航点。';status.style.color='#f0a6a5';return;}
            const coordinates=first.waypointPosition.toArray();
            if(!coordinates.every(Number.isFinite)){status.textContent='首航点坐标无效，无法填入。';status.style.color='#f0a6a5';return;}
            const values={x:coordinates[0],y:coordinates[1],z:coordinates[2]-10};
            for(const field of fields)if(Object.prototype.hasOwnProperty.call(values,field.dataset.routeField))field.value=String(values[field.dataset.routeField]);
            container.querySelector('#route_export_confirm').checked=false;
            container.querySelector('details').open=true;
            status.textContent=`测试坐标已填入：X=${values.x}，Y=${values.y}，Z=${values.z}。仅用于检查文件生成，不能用于实际飞行。`;
            status.style.color='#f0c875';
        };
'''
assert old in s
s=s.replace(old,insert+old,1)
p.write_text(s,encoding='utf-8')
p=Path(r'E:\点云web\potree\android-rc2\app\build.gradle');s=p.read_text();s=s.replace('versionCode 24','versionCode 25').replace('rc2-operations6','rc2-operations7');p.write_text(s)
