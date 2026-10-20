from pathlib import Path
p=Path(r'E:\点云web\potree\src\viewer\potree.css')
s=p.read_text(encoding='utf-8');s+='\n.gs-layout .gs-action-row button{display:flex;align-items:center;justify-content:center;gap:6px;padding:10px 6px;white-space:nowrap;font-size:12px}.gs-layout .gs-action-row button img{width:18px!important;height:18px!important;margin:0!important;flex-shrink:0}.gs-layout .gs-action-row button span{white-space:nowrap}\n';p.write_text(s,encoding='utf-8')
