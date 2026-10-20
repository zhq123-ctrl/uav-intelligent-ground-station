// WPML waypoint export. Point cloud coordinates must be georeferenced in metres.
export const AIRCRAFT = {m30:[67,0,52],m30t:[67,1,53],m3e:[77,0,66],m3t:[77,1,67]};
const tag=(name,value)=>`<wpml:${name}>${value}</wpml:${name}>`;
const wrap=s=>`<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.2"><Document>${s}</Document></kml>`;
function finite(value,label,min=-Infinity,max=Infinity){if(value==null||String(value).trim()===''||!Number.isFinite(Number(value))||Number(value)<min||Number(value)>max)throw new Error(`请正确填写${label}`);return Number(value);}
export function validateExportConfig(c){
 if(!AIRCRAFT[c.aircraft])throw new Error('请选择目标机型');
 return {...c,lat:finite(c.lat,'起飞点纬度',-85,85),lon:finite(c.lon,'起飞点经度',-180,180),alt:finite(c.alt,'起飞点椭球高度（不是海拔）'),x:finite(c.x,'起飞点点云X'),y:finite(c.y,'起飞点点云Y'),z:finite(c.z,'起飞点点云Z'),yaw:finite(c.yaw,'点云+Y方位角',-180,180),speed:finite(c.speed,'航速',.1,15),security:finite(c.security,'安全起飞高度',1.2,1500),hover:finite(c.hover,'悬停时间',.1,3600),finish:['goHome','noAction'].includes(c.finish)?c.finish:'goHome'};
}
export function localToGeographic(point,c){
 if(!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite))throw new Error('航点坐标无效');
 const dx=point[0]-c.x,dy=point[1]-c.y,up=point[2]-c.z,r=c.yaw*Math.PI/180;
 const east=dx*Math.cos(r)+dy*Math.sin(r),north=-dx*Math.sin(r)+dy*Math.cos(r);
 if(Math.hypot(east,north)>10000)throw new Error('航线距离起飞点超过10公里，请检查米制坐标与基准');
 const lat=c.lat*Math.PI/180,lon=c.lon*Math.PI/180,a=6378137,e2=6.69437999014e-3,N=a/Math.sqrt(1-e2*Math.sin(lat)**2);
 let X=(N+c.alt)*Math.cos(lat)*Math.cos(lon)-Math.sin(lon)*east-Math.sin(lat)*Math.cos(lon)*north+Math.cos(lat)*Math.cos(lon)*up;
 let Y=(N+c.alt)*Math.cos(lat)*Math.sin(lon)+Math.cos(lon)*east-Math.sin(lat)*Math.sin(lon)*north+Math.cos(lat)*Math.sin(lon)*up;
 let Z=(N*(1-e2)+c.alt)*Math.sin(lat)+Math.cos(lat)*north+Math.sin(lat)*up;
 const p=Math.hypot(X,Y);let phi=Math.atan2(Z,p*(1-e2));
 for(let i=0;i<8;i++){const n=a/Math.sqrt(1-e2*Math.sin(phi)**2);phi=Math.atan2(Z+e2*n*Math.sin(phi),p);}
 const ellipsoid=p/Math.cos(phi)-a/Math.sqrt(1-e2*Math.sin(phi)**2);
 return {lon:Math.atan2(Y,X)*180/Math.PI,lat:phi*180/Math.PI,height:up,ellipsoid};
}
export function buildRouteDocuments(points,config){
 const c=validateExportConfig(config);if(points.length<2||points.length>2000)throw new Error('导出需要2至2000个航点');
 const [drone,sub,payload]=AIRCRAFT[c.aircraft];
 const mission=tag('missionConfig',tag('flyToWaylineMode','safely')+tag('finishAction',c.finish)+tag('exitOnRCLost','executeLostAction')+tag('executeRCLostAction','goBack')+tag('takeOffSecurityHeight',c.security)+tag('globalTransitionalSpeed',c.speed)+tag('droneInfo',tag('droneEnumValue',drone)+tag('droneSubEnumValue',sub))+tag('payloadInfo',tag('payloadEnumValue',payload)+tag('payloadPositionIndex',0)));
 const heading=tag('waypointHeadingMode','followWayline')+tag('waypointHeadingPathMode','followBadArc');
 const turn=tag('waypointTurnMode','toPointAndStopWithDiscontinuityCurvature')+tag('waypointTurnDampingDist',0);
 const converted=points.map((p,i)=>{
  if(!['pass','hover',undefined].includes(p.action))throw new Error(`第${i+1}点的悬停旋转动作暂不支持导出，请改为通过或悬停`);
  const q=localToGeographic(p.position,c);if(q.height<1.2||q.height>1500)throw new Error(`第${i+1}点相对起飞高度不在1.2至1500米，请核对起飞点Z`);
  return {...q,action:p.action||'pass'};
 });
 let t='',w='';let groups=0;
 converted.forEach((q,i)=>{
  const point=`<Point><coordinates>${q.lon.toFixed(9)},${q.lat.toFixed(9)}</coordinates></Point>`+tag('index',i);
  const action=q.action==='hover'?tag('actionGroup',tag('actionGroupId',groups++)+tag('actionGroupStartIndex',i)+tag('actionGroupEndIndex',i)+tag('actionGroupMode','sequence')+tag('actionTrigger',tag('actionTriggerType','reachPoint'))+tag('action',tag('actionId',0)+tag('actionActuatorFunc','hover')+tag('actionActuatorFuncParam',tag('hoverTime',c.hover)))):'';
  t+=`<Placemark>${point}${tag('useGlobalHeight',0)}${tag('ellipsoidHeight',q.ellipsoid.toFixed(3))}${tag('height',q.height.toFixed(3))}${tag('useGlobalSpeed',1)}${tag('useGlobalHeadingParam',1)}${tag('useGlobalTurnParam',1)}${tag('gimbalPitchAngle',0)}${action}</Placemark>`;
  w+=`<Placemark>${point}${tag('executeHeight',q.height.toFixed(3))}${tag('waypointSpeed',c.speed)}${tag('waypointHeadingParam',heading)}${tag('waypointTurnParam',turn)}${tag('useStraightLine',1)}${action}</Placemark>`;
 });
 const now=Date.now();return {template:wrap(tag('author','无人机智能地面站软件')+tag('createTime',now)+tag('updateTime',now)+mission+`<Folder>${tag('templateType','waypoint')}${tag('templateId',0)}${tag('waylineCoordinateSysParam',tag('coordinateMode','WGS84')+tag('heightMode','relativeToStartPoint')+tag('positioningType','GPS'))}${tag('autoFlightSpeed',c.speed)}${tag('globalHeight',converted[0].height.toFixed(3))}${tag('gimbalPitchMode','manual')}${tag('globalWaypointHeadingParam',heading)}${tag('globalWaypointTurnMode','toPointAndStopWithDiscontinuityCurvature')}${tag('globalUseStraightLine',1)}${tag('payloadParam',tag('payloadPositionIndex',0)+tag('imageFormat','wide'))}${t}</Folder>`),waylines:wrap(mission+`<Folder>${tag('templateId',0)}${tag('executeHeightMode','relativeToStartPoint')}${tag('waylineId',0)}${tag('autoFlightSpeed',c.speed)}${w}</Folder>`)};
}
// Uncompressed ZIP keeps generation offline and avoids extra dependencies.
export function zipRoute(documents){
 const encoder=new TextEncoder(),chunks=[],central=[];let offset=0;
 const u16=(a,v)=>{a.push(v&255,(v>>>8)&255)},u32=(a,v)=>{u16(a,v&65535);u16(a,v>>>16)};
 for(const [name,text] of [['wpmz/template.kml',documents.template],['wpmz/waylines.wpml',documents.waylines]]){
  const n=encoder.encode(name),data=encoder.encode(text);let crc=0xffffffff;
  for(const byte of data){crc^=byte;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}crc=(crc^0xffffffff)>>>0;
  const h=[];u32(h,0x04034b50);u16(h,20);u16(h,0x800);u16(h,0);u16(h,0);u16(h,33);u32(h,crc);u32(h,data.length);u32(h,data.length);u16(h,n.length);u16(h,0);chunks.push(new Uint8Array(h),n,data);
  const c=[];u32(c,0x02014b50);u16(c,20);u16(c,20);u16(c,0x800);u16(c,0);u16(c,0);u16(c,33);u32(c,crc);u32(c,data.length);u32(c,data.length);u16(c,n.length);u16(c,0);u16(c,0);u16(c,0);u16(c,0);u32(c,0);u32(c,offset);central.push(new Uint8Array(c),n);offset+=h.length+n.length+data.length;
 }
 const size=central.reduce((s,a)=>s+a.length,0),e=[];u32(e,0x06054b50);u16(e,0);u16(e,0);u16(e,2);u16(e,2);u32(e,size);u32(e,offset);u16(e,0);
 const all=[...chunks,...central,new Uint8Array(e)],result=new Uint8Array(offset+size+e.length);let pos=0;for(const a of all){result.set(a,pos);pos+=a.length;}return result;
}
