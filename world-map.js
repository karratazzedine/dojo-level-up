'use strict';
const continuousWorldBackupKey='dojo-level-up-before-continuous-world-v1';
const groundPrice=5;
const stackPrice=2;
const tileWidth=72;
const tileHeight=36;
const blockDepth=12;
const materials={grass:'Gras',stone:'Steen',brick:'Baksteen',sand:'Zand',water:'Water',path:'Pad'};
const worldCamera={zoom:null,focus:null};
let selectedMaterial='grass';
let worldResizeObserver=null;
let pendingPlacement=null;

function tileKey(x,y) { return x+','+y; }
function legacyChunk(index) {
  let x=0,y=0,dx=1,dy=0,segment=1,travelled=0,turns=0;
  for(let step=0;step<index;step++){
    x+=dx;y+=dy;travelled++;
    if(travelled===segment){
      travelled=0;[dx,dy]=[-dy,dx];turns++;
      if(turns%2===0)segment++;
    }
  }
  return {x:x*6,y:y*6};
}
function ensureWorldMap(world) {
  if(!world.grid){
    try {
      if(!localStorage.getItem(continuousWorldBackupKey)){
        localStorage.setItem(continuousWorldBackupKey,JSON.stringify({createdAt:new Date().toISOString(),state}));
      }
    } catch {}
    world.grid={version:1,name:world.regions[0]?.name||'Mijn wereld',land:{},origins:{},blockPurchases:[],looseBlocks:[],zoom:null};
  }
  const grid=world.grid;
  for(const region of world.regions){
    if(grid.origins[region.id])continue;
    let index=0,origin;
    do {
      origin=legacyChunk(index++);
    } while(Array.from({length:36},(_,i)=>tileKey(origin.x+i%6,origin.y+Math.floor(i/6))).some(key=>grid.land[key]));
    grid.origins[region.id]=origin;
    for(let cell=0;cell<36;cell++){
      const x=origin.x+cell%6,y=origin.y+Math.floor(cell/6);
      grid.land[tileKey(x,y)]={x,y,material:'grass',stack:[],paid:0,sourceRegion:region.id};
    }
  }
}
function placedPosition(world,piece) {
  if(piece.gifted||piece.cell===null)return null;
  if(Number.isInteger(piece.position?.x)&&Number.isInteger(piece.position?.y))return piece.position;
  const origin=world.grid.origins[piece.region];
  if(!origin||!Number.isInteger(piece.cell))return null;
  return {x:origin.x+piece.cell%6,y:origin.y+Math.floor(piece.cell/6)};
}
function mapFrontier(grid) {
  const frontier=new Map();
  for(const tile of Object.values(grid.land)){
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const x=tile.x+dx,y=tile.y+dy,key=tileKey(x,y);
      if(!grid.land[key])frontier.set(key,{x,y});
    }
  }
  return [...frontier.values()];
}
function projectTile(x,y) { return {x:(x-y)*tileWidth/2,y:(x+y)*tileHeight/2}; }
function homeBackdrop(grid) {
  const origin=grid.origins.home||Object.values(grid.origins)[0];
  const anchor=projectTile(origin.x,origin.y);
  return {x:anchor.x-300,y:anchor.y-81.43,width:600,height:428.57};
}
function mapLayout(grid) {
  const tiles=[...Object.values(grid.land),...mapFrontier(grid)];
  const projected=tiles.map(tile=>projectTile(tile.x,tile.y));
  const backdrop=homeBackdrop(grid);
  const minX=Math.min(backdrop.x,...projected.map(point=>point.x-100))-60;
  const minY=Math.min(backdrop.y,...projected.map(point=>point.y-150))-60;
  const maxX=Math.max(backdrop.x+backdrop.width,...projected.map(point=>point.x+100))+60;
  const maxY=Math.max(backdrop.y+backdrop.height,...projected.map(point=>point.y+190))+60;
  return {offsetX:-minX,offsetY:-minY,width:maxX-minX,height:maxY-minY,backdrop};
}
function worldMapMarkup(world,layout) {
  const pieces=new Map();
  for(const piece of world.pieces){
    const position=placedPosition(world,piece);
    if(position)pieces.set(tileKey(position.x,position.y),piece);
  }
  const home=world.grid.origins.home||Object.values(world.grid.origins)[0];
  const tiles=Object.values(world.grid.land).sort((a,b)=>(a.x+a.y)-(b.x+b.y)||a.x-b.x);
  const minDepth=Math.min(...tiles.map(tile=>tile.x+tile.y),...mapFrontier(world.grid).map(tile=>tile.x+tile.y));
  const land=tiles.map(tile=>{
    const projected=projectTile(tile.x,tile.y);
    const piece=pieces.get(tileKey(tile.x,tile.y));
    const name=piece?decorations.find(item=>item.id===piece.type)?.name:'Lege plek';
    const levels=[tile.material,...tile.stack.map(block=>block.material)];
    const height=tile.stack.length*blockDepth;
    const onBackdrop=tile.x>=home.x&&tile.x<home.x+6&&tile.y>=home.y&&tile.y<home.y+6;
    return `<div class="land-cell" style="left:${projected.x+layout.offsetX-tileWidth/2}px;top:${projected.y+layout.offsetY}px;z-index:${(tile.x+tile.y-minDepth)*10+10};--grass-x:${-tile.x*31}px;--grass-y:${-tile.y*19}px">
      ${!onBackdrop&&(!world.grid.land[tileKey(tile.x,tile.y+1)])?'<span class="terrain-cliff cliff-left" aria-hidden="true"></span>':''}
      ${!onBackdrop&&(!world.grid.land[tileKey(tile.x+1,tile.y)])?'<span class="terrain-cliff cliff-right" aria-hidden="true"></span>':''}
      ${levels.map((material,level)=>onBackdrop&&level===0&&material==='grass'?'':`<span class="block-voxel level-${level} material-${material}" style="top:${-level*blockDepth}px" aria-hidden="true"><i></i><b></b><em></em></span>`).join('')}
      ${piece?`<button class="voxel-decor decor-${piece.type} map-piece variant-${piece.variant||0}" data-map-tile="${tile.x},${tile.y}" style="top:${tileHeight/2-height+8}px" aria-label="${name} op plek ${tile.x}, ${tile.y}"></button>`:''}
      <button class="land-hit" data-map-tile="${tile.x},${tile.y}" style="top:${-height}px" aria-label="${piece?'Bewerk '+name:'Plaats element'} op plek ${tile.x}, ${tile.y}"></button></div>`;
  }).join('');
  const frontier=mapFrontier(world.grid).map(tile=>{
    const point=projectTile(tile.x,tile.y);
    return `<button class="edge-place" data-map-tile="${tile.x},${tile.y}" style="left:${point.x+layout.offsetX-tileWidth/2}px;top:${point.y+layout.offsetY}px" aria-label="Plaats element aan de rand bij ${tile.x}, ${tile.y}; grond groeit automatisch mee"></button>`;
  }).join('');
  let ghost='';
  if(pendingPlacement){
    const point=projectTile(pendingPlacement.x,pendingPlacement.y);
    const tile=world.grid.land[tileKey(pendingPlacement.x,pendingPlacement.y)];
    const height=(tile?.stack.length||0)*blockDepth;
    ghost=`<div class="placement-ghost" style="left:${point.x+layout.offsetX-tileWidth/2}px;top:${point.y+layout.offsetY-height}px" aria-hidden="true"><span class="ghost-footprint"></span><span class="voxel-decor decor-${pendingPlacement.type} ghost-item"></span></div>`;
  }
  const bg=layout.backdrop;
  return `<img class="integrated-island" src="island-cutout-v2.png" alt="Jouw vertrouwde eiland, met ruimte om verder te bouwen" style="left:${bg.x+layout.offsetX}px;top:${bg.y+layout.offsetY}px;width:${bg.width}px;height:${bg.height}px" draggable="false">`+land+frontier+ghost;
}
function captureWorldCamera() {
  const viewport=screen.querySelector('#map-viewport');
  if(!viewport)return;
  const zoom=worldCamera.zoom||1;
  worldCamera.focus={
    x:(viewport.scrollLeft+viewport.clientWidth/2-Number(viewport.dataset.padX||0))/zoom-Number(viewport.dataset.offsetX),
    y:(viewport.scrollTop+viewport.clientHeight/2-Number(viewport.dataset.padY||0))/zoom-Number(viewport.dataset.offsetY)
  };
}
function elementQuote(x,y,type=selectedBuilding,movingId=null) {
  const world=ensureWorld(),grid=world.grid;
  if(!Number.isInteger(x)||!Number.isInteger(y))return null;
  const tile=grid.land[tileKey(x,y)];
  if(!tile&&![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>grid.land[tileKey(x+dx,y+dy)]))return null;
  const occupied=world.pieces.some(piece=>{const p=placedPosition(world,piece);return p?.x===x&&p?.y===y;});
  if(occupied)return null;
  const moving=movingId?world.pieces.find(piece=>piece.id===movingId&&!piece.gifted&&placedPosition(world,piece)):null;
  if(movingId&&!moving)return null;
  const item=decorations.find(item=>item.id===(moving?.type||type));
  if(!item)return null;
  const stored=moving||world.pieces.find(piece=>piece.type===item.id&&piece.cell===null&&!piece.gifted);
  const itemCost=stored?0:item.cost,landCost=tile?0:groundPrice;
  return {x,y,type:item.id,movingId:moving?.id||null,storedId:stored?.id||null,itemCost,landCost,total:itemCost+landCost,name:item.name};
}
function stageWorldElement(x,y) {
  const world=ensureWorld();
  const tile=world.grid.land[tileKey(x,y)];
  const occupied=world.pieces.some(piece=>{const p=placedPosition(world,piece);return p?.x===x&&p?.y===y;});
  if(buildingMode==='build'&&occupied||buildingMode==='move'&&(!movingPiece||occupied)){
    pendingPlacement=null;
    const result=editWorldTile(x,y);
    if(movingPiece)renderWorld('Element opgepakt. Tik op een vrije plek voor een voorbeeld van de verplaatsing.');
    return result;
  }
  if(!['build','move'].includes(buildingMode)){
    pendingPlacement=null;
    if(!tile){screen.querySelector('#island-message').textContent='Kies eerst een element om je wereld hier uit te breiden.';return false;}
    return editWorldTile(x,y);
  }
  const quote=elementQuote(x,y,selectedBuilding,buildingMode==='move'?movingPiece:null);
  if(!quote)return false;
  pendingPlacement=quote;
  renderWorld('Bekijk jouw element op deze plek. Tevreden? Tik op Plaats hier.');
  return true;
}
function confirmWorldElement() {
  if(!pendingPlacement)return false;
  const quote=elementQuote(pendingPlacement.x,pendingPlacement.y,pendingPlacement.type,pendingPlacement.movingId);
  if(!quote){pendingPlacement=null;renderWorld('Deze plek is niet meer vrij. Kies een andere plek.');return false;}
  if(wallet().balance<quote.total){screen.querySelector('#island-message').textContent=`Je hebt ${quote.total} bouwmunten nodig. Kies iets uit je voorraad of oefen nog een ronde.`;return false;}
  const world=ensureWorld();
  // Validate the complete price before changing either land or objects; save them together.
  if(quote.landCost)world.grid.land[tileKey(quote.x,quote.y)]={x:quote.x,y:quote.y,material:'grass',stack:[],paid:groundPrice};
  const piece=quote.storedId?world.pieces.find(piece=>piece.id===quote.storedId):null;
  if(piece){piece.position={x:quote.x,y:quote.y};piece.cell??=0;}
  else world.pieces.push({id:crypto.randomUUID(),type:quote.type,region:world.regions[0].id,cell:0,position:{x:quote.x,y:quote.y},variant:0,paid:quote.itemCost});
  pendingPlacement=null;movingPiece=null;buildingMode='build';
  save();playSound('build');
  renderWorld(`${quote.name} staat op zijn plek.${quote.landCost?' Je eiland is vanzelf meegegroeid.':''}`);
  return true;
}
function renderWorld(message='Kies een element en tik op een plek in jouw wereld. Aan de rand groeit je eiland vanzelf mee.') {
  captureWorldCamera();
  const catalogueScroll=screen.querySelector('.element-catalogue')?.scrollLeft||0;
  const world=ensureWorld(),grid=world.grid,account=wallet(),layout=mapLayout(grid);
  const item=decorations.find(item=>item.id===selectedBuilding)||decorations[0];
  const inventory=world.pieces.filter(piece=>piece.type===item.id&&piece.cell===null&&!piece.gifted).length;
  const quote=pendingPlacement;
  screen.innerHTML=`<section class="island-heading"><div><p class="label">Jouw wereld · jouw ideeën</p><h1>${esc(grid.name)}</h1></div><div class="coin-wallet"><strong>${account.balance} ◈</strong><span>bouwmunten</span></div></section>
    <div class="world-view-actions"><button class="primary" id="back-learning">Verder leren</button><span>Kies iets moois. Geef het een plek.</span></div>
    <section class="element-catalogue" aria-label="Kies een element voor jouw wereld">${decorations.map(element=>{
      const stored=world.pieces.filter(piece=>piece.type===element.id&&piece.cell===null&&!piece.gifted).length;
      return `<button data-building="${element.id}" aria-pressed="${selectedBuilding===element.id}"><span class="collection-icon sprite-item decor-${element.id}" aria-hidden="true"></span><strong>${element.name}</strong><small>${stored?stored+' op voorraad':element.cost+' ◈'}</small></button>`;
    }).join('')}</section>
    <div class="element-placement-bar" aria-live="polite"><div><strong>${quote?quote.name:buildingMode==='move'?'Verplaatsen':item.name}</strong><span>${quote?`${quote.itemCost?quote.itemCost+' ◈ voor het element':'Eigen element'}${quote.landCost?' + '+quote.landCost+' ◈ voor automatisch aangebouwde grond':''} · totaal ${quote.total} ◈`:buildingMode==='move'?'Tik op een element en kies de nieuwe plek.':`${inventory?'Gebruik je voorraad':item.cost+' ◈ per stuk'} · aan de rand komt ${groundPrice} ◈ voor grond erbij.`}</span></div>${quote?`<button id="confirm-element" class="primary" ${account.balance<quote.total?'disabled':''}>Plaats hier · ${quote.total} ◈</button><button id="cancel-element">Andere plek</button>`:'<span class="placement-instruction">Tik in je wereld voor een voorbeeld</span>'}</div>
    <div class="map-controls" aria-label="Wereld bekijken"><button id="zoom-out" aria-label="Uitzoomen">−</button><strong id="zoom-label">100%</strong><button id="zoom-in" aria-label="Inzoomen">＋</button><button id="zoom-home">Dichtbij</button><button id="zoom-fit">Alles bekijken</button><span>Sleep om rond te kijken · twee vingers om te zoomen</span></div>
    <div id="map-viewport" class="block-world-viewport integrated-world" tabindex="0" aria-label="Jouw wereld: plaats elementen, sleep om rond te kijken en zoom met twee vingers" data-offset-x="${layout.offsetX}" data-offset-y="${layout.offsetY}"><div id="map-size"><div id="map-scene" class="block-world-scene" style="width:${layout.width}px;height:${layout.height}px">${worldMapMarkup(world,layout)}</div></div></div>
    <p class="island-message" id="island-message" role="status">${esc(message)}</p>
    <details class="world-options"><summary>Verplaatsen, kleuren en je wereld een naam geven</summary><section class="world-toolbar"><label>Wat wil je doen? <select id="build-mode"><option value="build">Element plaatsen</option><option value="move">Element verplaatsen</option><option value="paint">Element andere kleur</option><option value="store">Element opbergen</option><option value="terrain">Pad of grond kleuren</option><option value="stack">Blok stapelen · ${stackPrice} ◈</option><option value="unstack">Bovenste blok opbergen</option></select></label><label>Soort grond <select id="ground-material">${Object.entries(materials).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><label>Naam van je wereld <input id="world-name" maxlength="28" value="${esc(grid.name)}"></label><button id="rename-world">Naam bewaren</button></section></details>
    ${world.regions.length>1?`<div class="region-tabs" aria-label="Plekken in dezelfde wereld">${world.regions.map(region=>`<button data-neighbourhood="${region.id}">${esc(region.name)}</button>`).join('')}</div>`:''}
    <p class="muted map-help">Alles bouw je in deze wereld. Opbergen bewaart je element voor later. De grond voor een nieuwe plek komt er vanzelf bij; je ziet de prijs voordat je iets plaatst.</p>`;
  screen.querySelector('#back-learning').onclick=()=>show('home');
  screen.querySelector('#build-mode').value=buildingMode;
  screen.querySelector('#build-mode').onchange=event=>{buildingMode=event.target.value;movingPiece=null;pendingPlacement=null;renderWorld('Kies in je wereld waar je dit wilt doen.');};
  screen.querySelector('#ground-material').value=selectedMaterial;
  screen.querySelector('#ground-material').onchange=event=>{selectedMaterial=event.target.value;};
  screen.querySelector('#rename-world').onclick=()=>{grid.name=screen.querySelector('#world-name').value.trim()||'Mijn wereld';save();renderWorld('Jouw wereld heeft een eigen naam.');};
  screen.querySelectorAll('[data-building]').forEach(button=>button.onclick=()=>{
    const rail=screen.querySelector('.element-catalogue'),scroll=rail.scrollLeft;
    selectedBuilding=button.dataset.building;buildingMode='build';movingPiece=null;pendingPlacement=null;
    renderWorld('Element gekozen. Tik op een vrije plek om te bekijken hoe het staat.');
    screen.querySelector('.element-catalogue').scrollLeft=scroll;
  });
  screen.querySelectorAll('[data-map-tile]').forEach(button=>button.onclick=()=>{
    if(Date.now()<Number(screen.querySelector('#map-viewport').dataset.suppressClick||0))return;
    stageWorldElement(...button.dataset.mapTile.split(',').map(Number));
  });
  if(quote){
    screen.querySelector('#confirm-element').onclick=confirmWorldElement;
    screen.querySelector('#cancel-element').onclick=()=>{pendingPlacement=null;renderWorld('Kies een andere plek in jouw wereld.');};
  }
  screen.querySelector('.element-catalogue').scrollLeft=catalogueScroll;
  bindWorldCamera(world,layout);
  screen.querySelectorAll('[data-neighbourhood]').forEach(button=>button.onclick=()=>{
    const origin=grid.origins[button.dataset.neighbourhood];
    centerWorldAt(projectTile(origin.x+2.5,origin.y+2.5),layout);
  });
}
function addWorldGround(x,y) {
  const world=ensureWorld(),grid=world.grid,key=tileKey(x,y);
  if(!Number.isInteger(x)||!Number.isInteger(y)||grid.land[key])return false;
  const adjacent=[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>grid.land[tileKey(x+dx,y+dy)]);
  if(!adjacent)return false;
  if(wallet().balance<groundPrice){
    screen.querySelector('#island-message').textContent=`Voor een grondblok heb je ${groundPrice} bouwmunten nodig.`;return false;
  }
  grid.land[key]={x,y,material:selectedMaterial,stack:[],paid:groundPrice};
  save();playSound('build');renderWorld('Je wereld is een grondblok groter. Hier kun je meteen verder bouwen.');return true;
}
function editWorldTile(x,y) {
  const world=ensureWorld(),grid=world.grid,tile=grid.land[tileKey(x,y)];
  if(!tile)return false;
  const piece=world.pieces.find(item=>{const p=placedPosition(world,item);return p?.x===x&&p?.y===y;});
  if(buildingMode==='move'){
    if(!movingPiece){
      if(!piece)return false;movingPiece=piece.id;
      screen.querySelector('#island-message').textContent='Stuk gekozen. Tik op de nieuwe bouwplek.';return true;
    }
    const selected=world.pieces.find(item=>item.id===movingPiece&&!item.gifted);
    if(!selected){movingPiece=null;return false;}
    const before=placedPosition(world,selected);
    if(piece)piece.position={...before};
    selected.position={x,y};movingPiece=null;
  } else if(buildingMode==='paint'){
    if(!piece)return false;piece.variant=((piece.variant||0)+1)%4;
  } else if(buildingMode==='store'){
    if(!piece)return false;piece.cell=null;
  } else if(buildingMode==='terrain'){
    if(tile.stack.length)tile.stack.at(-1).material=selectedMaterial;
    else tile.material=selectedMaterial;
  } else if(buildingMode==='stack'){
    if(tile.stack.length>=6){screen.querySelector('#island-message').textContent='Dit torentje heeft al zes extra blokken. Kies een andere plek.';return false;}
    const index=grid.looseBlocks.findIndex(block=>block.material===selectedMaterial);
    let block;
    if(index>=0)block=grid.looseBlocks.splice(index,1)[0];
    else {
      if(wallet().balance<stackPrice){screen.querySelector('#island-message').textContent='Voor een nieuw stapelblok heb je 2 bouwmunten nodig.';return false;}
      block={id:crypto.randomUUID(),material:selectedMaterial};
      grid.blockPurchases.push({id:block.id,paid:stackPrice});
    }
    tile.stack.push(block);
  } else if(buildingMode==='unstack'){
    if(!tile.stack.length)return false;
    grid.looseBlocks.push(tile.stack.pop());
  } else {
    if(piece){
      movingPiece=piece.id;buildingMode='move';screen.querySelector('#build-mode').value='move';
      screen.querySelector('#island-message').textContent='Stuk opgepakt. Tik op de nieuwe bouwplek.';return true;
    }
    const stored=world.pieces.find(item=>item.type===selectedBuilding&&item.cell===null&&!item.gifted);
    if(stored){stored.position={x,y};stored.cell=0;}
    else {
      const price=decorations.find(item=>item.id===selectedBuilding).cost;
      if(wallet().balance<price){screen.querySelector('#island-message').textContent=`Voor dit bouwstuk heb je ${price} bouwmunten nodig.`;return false;}
      world.pieces.push({id:crypto.randomUUID(),type:selectedBuilding,region:world.regions[0].id,cell:0,position:{x,y},variant:0,paid:price});
    }
  }
  save();playSound('build');renderWorld('Bouwplan uitgevoerd. Jouw wereld groeit met je mee.');return true;
}
function centerWorldAt(point,layout) {
  const viewport=screen.querySelector('#map-viewport'),zoom=worldCamera.zoom;
  viewport.scrollLeft=(point.x+layout.offsetX)*zoom+Number(viewport.dataset.padX||0)-viewport.clientWidth/2;
  viewport.scrollTop=(point.y+layout.offsetY)*zoom+Number(viewport.dataset.padY||0)-viewport.clientHeight/2;
  captureWorldCamera();
}
function bindWorldCamera(world,layout) {
  if(worldResizeObserver)worldResizeObserver.disconnect();
  const viewport=screen.querySelector('#map-viewport'),size=screen.querySelector('#map-size'),scene=screen.querySelector('#map-scene');
  function setZoom(zoom,anchor,remember=true) {
    const oldZoom=worldCamera.zoom||1;
    const center=anchor||{x:viewport.clientWidth/2,y:viewport.clientHeight/2};
    const raw={x:(viewport.scrollLeft+center.x-Number(viewport.dataset.padX||0))/oldZoom,y:(viewport.scrollTop+center.y-Number(viewport.dataset.padY||0))/oldZoom};
    worldCamera.zoom=Math.max(.2,Math.min(2.4,zoom));
    scene.style.transform=`scale(${worldCamera.zoom})`;
    const padX=Math.max(0,(viewport.clientWidth-layout.width*worldCamera.zoom)/2);
    const padY=Math.max(0,(viewport.clientHeight-layout.height*worldCamera.zoom)/2);
    viewport.dataset.padX=padX;viewport.dataset.padY=padY;
    scene.style.left=padX+'px';scene.style.top=padY+'px';
    size.style.width=Math.max(viewport.clientWidth,layout.width*worldCamera.zoom)+'px';
    size.style.height=Math.max(viewport.clientHeight,layout.height*worldCamera.zoom)+'px';
    viewport.scrollLeft=raw.x*worldCamera.zoom+padX-center.x;
    viewport.scrollTop=raw.y*worldCamera.zoom+padY-center.y;
    captureWorldCamera();
    screen.querySelector('#zoom-label').textContent=Math.round(worldCamera.zoom*100)+'%';
    if(remember){world.grid.elementZoom=worldCamera.zoom;save();}
  }
  function fit() {
    const zoom=Math.min(1.4,(viewport.clientWidth-28)/layout.width,(viewport.clientHeight-28)/layout.height);
    setZoom(zoom,null);
    centerWorldAt({x:layout.width/2-layout.offsetX,y:layout.height/2-layout.offsetY},layout);
  }
  function closeUp() {
    const bg=layout.backdrop||homeBackdrop(world.grid);
    const zoom=Math.min(1.7,(viewport.clientWidth-24)/bg.width,(viewport.clientHeight-24)/bg.height);
    setZoom(zoom,null);
    centerWorldAt({x:bg.x+bg.width/2,y:bg.y+bg.height/2},layout);
  }
  const homeButton=screen.querySelector('#zoom-home');
  if(homeButton)homeButton.onclick=closeUp;
  screen.querySelector('#zoom-out').onclick=()=>setZoom(worldCamera.zoom/1.25);
  screen.querySelector('#zoom-in').onclick=()=>setZoom(worldCamera.zoom*1.25);
  screen.querySelector('#zoom-fit').onclick=fit;
  requestAnimationFrame(()=>{
    const focus=worldCamera.focus;
    if(worldCamera.zoom||world.grid.elementZoom){
      setZoom(worldCamera.zoom||world.grid.elementZoom,null,false);
      centerWorldAt(focus||{x:layout.width/2-layout.offsetX,y:layout.height/2-layout.offsetY},layout);
    } else closeUp();
  });
  if(typeof ResizeObserver!=='undefined'){
    let width=viewport.clientWidth,height=viewport.clientHeight;
    worldResizeObserver=new ResizeObserver(()=>{
      if(!viewport.isConnected){worldResizeObserver.disconnect();return;}
      if(width===viewport.clientWidth&&height===viewport.clientHeight)return;
      width=viewport.clientWidth;height=viewport.clientHeight;
      const focus=worldCamera.focus;
      setZoom(worldCamera.zoom,null,false);
      if(focus)centerWorldAt(focus,layout);
    });
    worldResizeObserver.observe(viewport);
  }
  const pointers=new Map();
  let dragStart=null,pinchStart=null,dragging=false;
  const localPoint=event=>{
    const rect=viewport.getBoundingClientRect();
    return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  };
  viewport.addEventListener('pointerdown',event=>{
    if(event.pointerType==='mouse'&&event.button!==0)return;
    pointers.set(event.pointerId,localPoint(event));
    dragStart={point:localPoint(event),left:viewport.scrollLeft,top:viewport.scrollTop};
    if(pointers.size===2){
      const [a,b]=[...pointers.values()];
      pinchStart={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:worldCamera.zoom};
      viewport.dataset.suppressClick=Date.now()+1000;
    }
  });
  viewport.addEventListener('pointermove',event=>{
    if(!pointers.has(event.pointerId))return;
    const point=localPoint(event);pointers.set(event.pointerId,point);
    if(pointers.size===2&&pinchStart){
      const [a,b]=[...pointers.values()];
      const distance=Math.hypot(a.x-b.x,a.y-b.y);
      if(pinchStart.distance>0)setZoom(pinchStart.zoom*distance/pinchStart.distance,{x:(a.x+b.x)/2,y:(a.y+b.y)/2},false);
      viewport.dataset.suppressClick=Date.now()+500;
    } else if(pointers.size===1&&dragStart){
      const dx=point.x-dragStart.point.x,dy=point.y-dragStart.point.y;
      if(Math.hypot(dx,dy)>6)dragging=true;
      if(dragging){
        if(!viewport.hasPointerCapture(event.pointerId))viewport.setPointerCapture(event.pointerId);
        viewport.scrollLeft=dragStart.left-dx;viewport.scrollTop=dragStart.top-dy;
        viewport.dataset.suppressClick=Date.now()+500;
      }
    }
  });
  function finishPointer(event){
    if(!pointers.has(event.pointerId))return;
    const hadPinch=Boolean(pinchStart);
    pointers.delete(event.pointerId);
    if(viewport.hasPointerCapture(event.pointerId))viewport.releasePointerCapture(event.pointerId);
    if(dragging||hadPinch){world.grid.elementZoom=worldCamera.zoom;save();captureWorldCamera();}
    pinchStart=null;dragging=false;
    dragStart=pointers.size?{point:[...pointers.values()][0],left:viewport.scrollLeft,top:viewport.scrollTop}:null;
  }
  viewport.addEventListener('pointerup',finishPointer);
  viewport.addEventListener('pointercancel',finishPointer);
  viewport.addEventListener('wheel',event=>{
    if(!event.ctrlKey&&!event.metaKey)return;
    event.preventDefault();
    setZoom(worldCamera.zoom*Math.exp(-event.deltaY*.01),localPoint(event));
  },{passive:false});
}
