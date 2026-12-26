(() => {
'use strict';
const canvas=document.getElementById('scope'),ctx=canvas.getContext('2d');
const $=id=>document.getElementById(id);
const ui={start:$('start'),freeze:$('freeze'),clear:$('clear'),settings:$('settings'),settingsToggle:$('settingsToggle'),note:$('note'),frequency:$('frequency'),status:$('status'),trail:$('trail'),trailValue:$('trailValue'),range:$('range'),rangeValue:$('rangeValue'),smoothing:$('smoothing'),smoothValue:$('smoothValue'),sensitivity:$('sensitivity'),sensitivityValue:$('sensitivityValue'),autoRange:$('autoRange'),autoRangeValue:$('autoRangeValue')};
const state={audio:null,analyser:null,stream:null,buffer:null,decimated:null,detector:null,guitarDetector:null,stabilizer:null,history:[],running:false,frozen:false,last:0,pitch:null,lastDetectedPitch:null,lastDetectedVolume:0,volume:0,raf:0,settingsDirty:true,autoLow:null,autoHigh:null,wakeLock:null};
const A4=440;
const buildLabel=document.getElementById('build');
fetch('./build-info.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Build info unavailable');return r.json()}).then(b=>{const stamp=new Date(b.built_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC';buildLabel.textContent='AURALIS · v'+b.version+' · '+b.commit+' · '+stamp}).catch(()=>{buildLabel.textContent='AURALIS · WEB 0.1.0'});
const midiName=m=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((m%12)+12)%12]+(Math.floor(m/12)-1);
function resize(){const r=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);ctx.setTransform(d,0,0,d,0,0);draw()}
new ResizeObserver(resize).observe(canvas);
async function keepScreenAwake(){
 if(!state.running||document.hidden||!('wakeLock'in navigator)||state.wakeLock)return;
 try{
  state.wakeLock=await navigator.wakeLock.request('screen');
  state.wakeLock.addEventListener('release',()=>{state.wakeLock=null;if(state.running&&!document.hidden)keepScreenAwake()},{once:true});
 }catch(_){state.wakeLock=null;}
}
function releaseScreenWakeLock(){const lock=state.wakeLock;state.wakeLock=null;if(lock)lock.release().catch(()=>{});}
function sensitivityThreshold(){return Math.pow(10,(+ui.sensitivity.value)/20)}
function applyDetectionSettings(){
 if(!state.detector||!state.stabilizer)return;
 const smooth=+ui.smoothing.value/90;
 state.stabilizer.setSmoothing(Math.round(1+smooth*6),75+smooth*190);
 state.detector.setRmsFloor(sensitivityThreshold());
 state.detector.setFrequencyRange(30,Math.min(2200,state.audio.sampleRate/4*.46));
}
function settings(){
 ui.trailValue.textContent=ui.trail.value+' s';
 ui.rangeValue.textContent=midiName(+ui.range.value)+'–'+midiName(+ui.range.value+36);
 ui.autoRangeValue.textContent=ui.autoRange.checked?'On':'Off';
 ui.range.disabled=ui.autoRange.checked;
 ui.smoothValue.textContent=['Off','Low','Medium','High','Max'][Math.min(4,Math.floor(+ui.smoothing.value/20))];
 ui.sensitivityValue.textContent=ui.sensitivity.value+' dB';
 applyDetectionSettings();draw();
}
[ui.trail,ui.range,ui.smoothing,ui.sensitivity].forEach(e=>e.addEventListener('input',settings));
ui.autoRange.addEventListener('change',()=>{state.autoLow=null;state.autoHigh=null;settings()});
ui.settingsToggle.onclick=()=>ui.settings.hidden=!ui.settings.hidden;
function addSample(t,pitch,volume){state.history.push({t,pitch,volume});const cutoff=t-(+ui.trail.value*1000);while(state.history.length&&state.history[0].t<cutoff)state.history.shift()}
function updateReadout(){
 if(state.pitch){const midi=69+12*Math.log2(state.pitch/A4),rounded=Math.round(midi);ui.note.textContent=midiName(rounded);ui.frequency.textContent=state.pitch.toFixed(1)+' Hz  ·  '+(midi-rounded>=0?'+':'')+((midi-rounded)*100).toFixed(0)+' cents'}
 else{ui.note.textContent='—';ui.frequency.textContent='Listening for a clear tone'}
}
function frame(now){
 if(!state.running)return;
 state.raf=requestAnimationFrame(frame);
 if(!state.frozen&&now-state.last>=32){
  state.last=now;state.analyser.getFloatTimeDomainData(state.buffer);
  // Four-sample box decimation preserves the full 8192-sample analysis window.
  for(let i=0;i<state.decimated.length;i++){const k=i*4;state.decimated[i]=(state.buffer[k]+state.buffer[k+1]+state.buffer[k+2]+state.buffer[k+3])*.25}
  const guitarMeasured=state.guitarDetector.estimate(state.decimated,now);
  const measured=guitarMeasured||state.detector.estimate(state.decimated);
  const candidate=measured&&measured.rms>=sensitivityThreshold()?measured:null;
  const stable=guitarMeasured?guitarMeasured:state.stabilizer.update(candidate,now);
  const reliable=!!(candidate?.isUsable&&stable);
  state.pitch=reliable?stable.frequencyHz:null;
  if(reliable){state.lastDetectedPitch=stable.frequencyHz;state.lastDetectedVolume=candidate.rms}
  state.volume=measured?.rms||0;
  addSample(now,reliable?stable.frequencyHz:null,state.volume);
  updateReadout();
 }
 draw(now);
}
function draw(now=performance.now()){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;ctx.clearRect(0,0,w,h);
 const trail=+ui.trail.value*1000,head=w*.88,top=28,bottom=h-28,plotH=bottom-top;
 let low=+ui.range.value,high=low+36;
 if(ui.autoRange.checked){
  const pitches=state.history.filter(p=>p.pitch&&p.t>=now-trail).map(p=>69+12*Math.log2(p.pitch/A4));
  if(pitches.length){
   const min=Math.min(...pitches),max=Math.max(...pitches);
   let targetLow=Math.floor((min-8)/12)*12,targetHigh=Math.ceil((max+8)/12)*12;
   if(targetHigh-targetLow<24){const center=(targetLow+targetHigh)/2;targetLow=Math.floor((center-12)/12)*12;targetHigh=targetLow+24;}
   if(targetHigh-targetLow>60){const center=(min+max)/2;targetLow=Math.floor((center-30)/12)*12;targetHigh=targetLow+60;}
   targetLow=Math.max(12,Math.min(84,targetLow));targetHigh=Math.min(108,Math.max(targetLow+24,targetHigh));
   if(state.autoLow===null){state.autoLow=targetLow;state.autoHigh=targetHigh;}
   else{state.autoLow+=(targetLow-state.autoLow)*.12;state.autoHigh+=(targetHigh-state.autoHigh)*.12;}
  }
  if(state.autoLow!==null){low=state.autoLow;high=state.autoHigh;}
 }
 const span=high-low,step=span<=30?3:span<=48?6:12;const first=Math.ceil(low/step)*step;
 for(let m=first;m<=high;m+=step){const y=bottom-(m-low)/span*plotH;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.strokeStyle=m%12===0?'rgba(112,164,184,.16)':'rgba(112,164,184,.065)';ctx.lineWidth=m%12===0?1:.7;ctx.stroke();if(m%12===0){ctx.fillStyle='rgba(119,153,174,.5)';ctx.font='10px monospace';ctx.fillText(midiName(m),w-34,y-5)}}
 const visible=state.history.filter(p=>p.t>=now-trail),yFor=f=>{const m=69+12*Math.log2(f/A4);return bottom-(m-low)/span*plotH};
 for(let i=1;i<visible.length;i++){const a=visible[i-1],b=visible[i];if(!a.pitch||!b.pitch)continue;const x1=head-(now-a.t)/trail*head,x2=head-(now-b.t)/trail*head;if(x2<0||x1>head)continue;const intensity=Math.min(1,b.volume/.09);ctx.beginPath();ctx.moveTo(x1,yFor(a.pitch));ctx.lineTo(x2,yFor(b.pitch));ctx.strokeStyle='rgba(91,226,222,'+(.12+intensity*.78)+')';ctx.lineWidth=1.5+intensity*2.2;ctx.shadowColor='#4fe8df';ctx.shadowBlur=3+intensity*15;ctx.stroke();ctx.shadowBlur=0}
 // Keep the marker at the last reliable pitch; null samples break the trace.
 if(state.lastDetectedPitch){const y=yFor(state.lastDetectedPitch),intensity=Math.min(1,state.lastDetectedVolume/.09),radius=4+intensity*5,glow=ctx.createRadialGradient(head,y,1,head,y,14+intensity*26);glow.addColorStop(0,'rgba(207,255,250,1)');glow.addColorStop(.18,'rgba(94,246,229,.95)');glow.addColorStop(1,'rgba(62,220,220,0)');ctx.fillStyle=glow;ctx.beginPath();ctx.arc(head,y,14+intensity*26,0,Math.PI*2);ctx.fill();ctx.fillStyle='#eaffff';ctx.shadowColor='#62fff0';ctx.shadowBlur=12+intensity*30;ctx.beginPath();ctx.arc(head,y,radius,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0}
 ctx.beginPath();ctx.moveTo(head,top);ctx.lineTo(head,bottom);ctx.strokeStyle='rgba(103,231,222,.12)';ctx.stroke();
}
async function start(){
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone access requires HTTPS or localhost.');
  state.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  state.audio=new(window.AudioContext||window.webkitAudioContext)();await state.audio.resume();
  state.analyser=state.audio.createAnalyser();state.analyser.fftSize=8192;state.analyser.smoothingTimeConstant=0;
  state.audio.createMediaStreamSource(state.stream).connect(state.analyser);
  state.buffer=new Float32Array(state.analyser.fftSize);state.decimated=new Float32Array(state.buffer.length/4);
  state.detector=new window.StrobinskiDSP.YinPitchDetector(state.audio.sampleRate/4,30,2200,.16);\n  state.guitarDetector=new window.StrobinskiDSP.GuitarPitchDetector(state.audio.sampleRate/4,75,1100);
  state.stabilizer=new window.StrobinskiDSP.PitchStabilizer(3,150,.82,350);
  applyDetectionSettings();
  state.running=true;state.frozen=false;state.last=0;keepScreenAwake();ui.start.textContent='■ Stop listening';ui.freeze.disabled=false;ui.freeze.textContent='Ⅱ Freeze';ui.status.textContent='LISTENING';document.querySelector('.live-indicator').classList.add('on');
  state.history=[];state.guitarDetector.reset();state.pitch=null;state.lastDetectedPitch=null;state.lastDetectedVolume=0;state.raf=requestAnimationFrame(frame);
 }catch(e){state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;ui.frequency.textContent=e.message;ui.status.textContent='MICROPHONE UNAVAILABLE'}
}
function stop(){state.running=false;releaseScreenWakeLock();cancelAnimationFrame(state.raf);state.stream?.getTracks().forEach(t=>t.stop());state.audio?.close();state.stream=null;state.audio=null;state.pitch=null;ui.start.textContent='▶ Start listening';ui.freeze.disabled=true;ui.status.textContent='MICROPHONE OFF';document.querySelector('.live-indicator').classList.remove('on');draw()}
ui.start.onclick=()=>state.running?stop():start();
ui.freeze.onclick=()=>{state.frozen=!state.frozen;ui.freeze.textContent=state.frozen?'▶ Resume':'Ⅱ Freeze'};
ui.clear.onclick=()=>{state.history=[];draw()};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.running)stop();else if(!document.hidden&&state.running)keepScreenAwake()});
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
settings();resize();
})();