// Spreadsheet-style range selection. Editing starts with double-click, Enter or F2.
function bindSheetSelection(table,{status,numericColumns=new Set(),onChange=()=>{}}={}){
 if(!table)return null;
 const controller=new AbortController(),signal=controller.signal,body=table.tBodies[0],scroll=table.closest('.scroll,.field-scroll');
 let anchor=null,end=null,dragging=false,selected=[],lastX=0,lastY=0,frame=0,editing=null;
 table.classList.add('cell-range-table');table.tabIndex=0;table.setAttribute('aria-label','Planilha: arraste para selecionar; duplo clique ou F2 para editar');
 const cells=()=>[...body.rows].map(row=>[...row.cells]);
 const coordinate=cell=>({row:cell.parentElement.sectionRowIndex,col:cell.cellIndex});
 const eligible=cell=>cell&&cell.closest('table')===table&&!cell.querySelector('[type="checkbox"],button,a,select')&&!cell.hasAttribute('data-no-select');
 const value=cell=>cell.querySelector('input,textarea')?.value??cell.textContent.trim();
 const number=cell=>{if(!numericColumns.has(Number(cell.dataset.applicationCol)))return null;let s=value(cell).trim().replace(/R\$|\s/g,'');if(!s)return null;if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');const n=Number(s);return Number.isFinite(n)?n:null;};
 function finishEdit(){if(!editing)return;editing.readOnly=true;editing.classList.remove('cell-editing');editing=null;}
 for(const input of body.querySelectorAll('input:not([type="checkbox"]),textarea'))input.readOnly=true;
 function refresh(){
  for(const cell of selected){cell.classList.remove('cell-selected','cell-anchor');cell.removeAttribute('aria-selected');}selected=[];
  if(anchor&&end){const grid=cells(),r1=Math.min(anchor.row,end.row),r2=Math.max(anchor.row,end.row),c1=Math.min(anchor.col,end.col),c2=Math.max(anchor.col,end.col);for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){const cell=grid[r]?.[c];if(eligible(cell)){cell.classList.add('cell-selected');cell.setAttribute('aria-selected','true');selected.push(cell);}}grid[anchor.row]?.[anchor.col]?.classList.add('cell-anchor');}
  const nums=selected.map(number).filter(n=>n!==null),sum=nums.reduce((a,n)=>a+n,0),fmt=n=>n.toLocaleString('pt-BR',{maximumFractionDigits:6});
  if(status)status.textContent=selected.length?selected.length+' células selecionadas · '+nums.length+' valores numéricos'+(nums.length?' · Soma: '+fmt(sum)+' · Média: '+fmt(sum/nums.length):''):'Arraste sobre as células para selecionar e somar. Duplo clique ou F2 para editar.';
  onChange(selected);return {count:selected.length,numericCount:nums.length,sum};
 }
 function select(cell,extend=false){if(!eligible(cell))return;const p=coordinate(cell);if(!extend||!anchor)anchor=p;end=p;refresh();}
 function stop(){dragging=false;if(frame)cancelAnimationFrame(frame);frame=0;table.classList.remove('range-dragging');}
 function move(event){if(!dragging)return;lastX=event.clientX;lastY=event.clientY;const cell=event.target.closest?.('td');if(eligible(cell)){const p=coordinate(cell);if(end?.row!==p.row||end?.col!==p.col){end=p;refresh();}}}
 function autoScroll(){if(!dragging||!table.isConnected){stop();return;}if(scroll){const r=scroll.getBoundingClientRect(),edge=28;let x=0,y=0;if(lastX>r.right-edge)x=18;else if(lastX<r.left+edge)x=-18;if(lastY>r.bottom-edge)y=14;else if(lastY<r.top+edge)y=-14;if(x||y){scroll.scrollLeft+=x;scroll.scrollTop+=y;const cell=document.elementFromPoint?.(Math.max(r.left+1,Math.min(r.right-1,lastX)),Math.max(r.top+1,Math.min(r.bottom-1,lastY)))?.closest('td');if(eligible(cell)){const p=coordinate(cell);if(end?.row!==p.row||end?.col!==p.col){end=p;refresh();}}}}frame=requestAnimationFrame(autoScroll);}
 table.addEventListener('pointerdown',event=>{if(event.button!==0||event.target===editing)return;const cell=event.target.closest('td');if(!eligible(cell))return;finishEdit();event.preventDefault();table.focus({preventScroll:true});select(cell,event.shiftKey);dragging=true;lastX=event.clientX;lastY=event.clientY;table.classList.add('range-dragging');frame=requestAnimationFrame(autoScroll);},{signal});
 document.addEventListener('pointermove',move,{signal});document.addEventListener('pointerup',stop,{signal});document.addEventListener('pointercancel',stop,{signal});window.addEventListener('blur',stop,{signal});
 function edit(cell){const input=cell?.querySelector('input:not([type="checkbox"]),textarea');if(!input||input.disabled)return;stop();finishEdit();select(cell);editing=input;input.readOnly=false;input.classList.add('cell-editing');input.focus();input.select();}
 table.addEventListener('dblclick',event=>edit(event.target.closest('td')),{signal});
 table.addEventListener('focusout',event=>{if(event.target===editing){finishEdit();refresh();}},{signal});
 table.addEventListener('keydown',event=>{
  if(editing){if(event.key==='Enter'&&editing.tagName!=='TEXTAREA'){editing.blur();table.focus();event.preventDefault();}return;}
  if(event.key==='Escape'){anchor=end=null;stop();refresh();event.preventDefault();return;}
  const grid=cells();if(!grid.length)return;
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='a'){anchor={row:0,col:0};end={row:grid.length-1,col:grid[0].length-1};refresh();event.preventDefault();return;}
  if(['F2','Enter'].includes(event.key)){edit(grid[end?.row??0]?.[end?.col??0]);event.preventDefault();return;}
  const delta={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[event.key];if(delta){const p=end||{row:0,col:0},r=Math.max(0,Math.min(grid.length-1,p.row+delta[0]));let c=Math.max(0,Math.min(grid[r].length-1,p.col+delta[1]));while(!eligible(grid[r][c])&&delta[1]&&c+delta[1]>=0&&c+delta[1]<grid[r].length)c+=delta[1];select(grid[r][c],event.shiftKey);grid[r][c]?.scrollIntoView?.({block:'nearest',inline:'nearest'});event.preventDefault();}
 },{signal});
 table.addEventListener('copy',event=>{if(editing||!selected.length)return;const grouped=new Map();for(const cell of selected){const key=cell.parentElement.sectionRowIndex;if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(value(cell).replace(/[\t\r\n]+/g,' '));}event.clipboardData?.setData('text/plain',[...grouped.values()].map(row=>row.join('\t')).join('\n'));event.preventDefault();},{signal});
 refresh();return {refresh,select,destroy(){stop();finishEdit();controller.abort();},getSelected:()=>[...selected]};
}
