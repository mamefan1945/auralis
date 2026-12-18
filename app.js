(() => {
'use strict';
const canvas=document.getElementById('scope'),ctx=canvas.getContext('2d');
const $=id=>document.getElementById(id);
const ui={start:$('start'),freeze:$('freeze'),clear:$('clear'),settings:$('settings'),settingsToggle:$('settingsToggle'),note:$('note'),frequency:$('frequency'),status:$('status'),trail:$('trail'),trailValue:$('trailValue'),range:$('range'),rangeValue:$('rangeValue'),smoothing:$('smoothing'),smoothValue:$('smoothValue'),sensitivity:$('sensitivity'),sensitivityValue:$('sensitivityValue')};
const state={audio:null,analyser:null,stream:null,buffer:null,history:[],running:false,frozen:false,last:0,pitch:null,lastDetectedPitch:null,lastDetectedVolume:0,candidatePitch:null,candidateFrames:0,volume:0,raf:0};
const A4=440, minMidi=36;
const midiName=m=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((m%12)+12)%12]+(Math.floor(m/12)-1);
function resize(){const r=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);ctx.setTransform(d,0,0,d,0,0);draw()}
new ResizeObserver(resize).observe(canvas);
function settings(){ui.trailValue.textContent=ui.trail.value+' s';ui.rangeValue.textContent=midiName(+ui.range.value)+'–'+midiName(+ui.range.value+36);ui.smoothValue.textContent=['Off','Low','Medium','High','Max'][Math.min(4,Math.floor(+ui.smoothing.value/20))];ui.sensitivityValue.textContent=ui.sensitivity.value+' dB';draw()}
[ui.trail,ui.range,ui.smoothing,ui.sensitivity].forEach(e=>e.addEventListener('input',settings));
ui.settingsToggle.onclick=()=>ui.settings.hidden=!ui.settings.hidden;
function detectPitch(data,sampleRate){
 let energy=0;for(let i=0;i<data.length;i++)energy+=data[i]*data[i];
 const rms=Math.sqrt(energy/data.length);
 if(rms<Math.pow(10,+ui.sensitivity.value/20))return {pitch:null,rms,confidence:0};
 // YIN difference function: unlike selecting the largest raw correlation peak,
 // this favors a true period and rejects many attack transients and harmonics.
 const minLag=Math.max(2,Math.floor(sampleRate/1100));
 const maxLag=Math.min(Math.floor(sampleRate/55),Math.floor(data.length/2)-1);
 const difference=new Float32Array(maxLag+1);
 const cmnd=new Float32Array(maxLag+1);
 let cumulative=0;
 for(let lag=1;lag<=maxLag;lag++){
  let sum=0,n=data.length-lag;
  for(let i=0;i<n;i+=2){const d=data[i]-data[i+lag];sum+=d*d}
  difference[lag]=sum;
  cumulative+=sum;
  cmnd[lag]=cumulative>0?sum*lag/cumulative:1;
 }
 // Pick the first convincing trough, then follow it to its local minimum.
 let tau=-1;
 for(let lag=minLag;lag<maxLag;lag++){
  if(cmnd[lag]<.18){
   tau=lag;
   while(tau+1<maxLag&&cmnd[tau+1]<cmnd[tau])tau++;
   break;
  }
 }
 if(tau<0){
  let best=.32;
  for(let lag=minLag;lag<=maxLag;lag++)if(cmnd[lag]<best){best=cmnd[lag];tau=lag}
 }
 if(tau<0)return {pitch:null,rms,confidence:0};
 const a=cmnd[Math.max(minLag,tau-1)],b=cmnd[tau],c=cmnd[Math.min(maxLag,tau+1)];
 const denom=a-2*b+c;
 const shift=Math.max(-.5,Math.min(.5,Math.abs(denom)>1e-9?.5*(a-c)/denom:0));
 const period=tau+shift,freq=sampleRate/period;
 return {pitch:freq>=55&&freq<=1100?freq:null,rms,confidence:1-b};
}
function addSample(t,pitch,volume){state.history.push({t,pitch,volume});const cutoff=t-(+ui.trail.value*1000);while(state.history.length&&state.history[0].t<cutoff)state.history.shift()}
function frame(now){if(!state.running)return;state.raf=requestAnimationFrame(frame);if(!state.frozen&&now-state.last>24){state.last=now;state.analyser.getFloatTimeDomainData(state.buffer);const result=detectPitch(state.buffer,state.audio.sampleRate);const smooth=+ui.smoothing.value/100;
 if(result.pitch&&result.confidence>=.75){
  const jump=!state.pitch||Math.abs(Math.log2(result.pitch/state.pitch))>.08;
  if(jump){
   if(state.candidatePitch&&Math.abs(Math.log2(result.pitch/state.candidatePitch))<.025){state.candidateFrames++;state.candidatePitch=state.candidatePitch*.5+result.pitch*.5}
   else{state.candidatePitch=result.pitch;state.candidateFrames=1}
   if(state.candidateFrames>=2){state.pitch=result.pitch;state.candidatePitch=null;state.candidateFrames=0}
  }else{
   state.candidatePitch=null;state.candidateFrames=0;
   state.pitch=state.pitch*(smooth*.82)+result.pitch*(1-smooth*.82);
  }
 }else{
  state.candidatePitch=null;state.candidateFrames=0;
  if(result.rms<.001)state.pitch=null;
 }
 const reliable=!!(result.pitch&&result.confidence>=.75&&!state.candidatePitch);if(reliable){state.lastDetectedPitch=state.pitch;state.lastDetectedVolume=result.rms}state.volume=result.rms;addSample(now,reliable?state.pitch:null,state.volume);updateReadout()}draw(now)}
function updateReadout(){if(state.pitch){const midi=69+12*Math.log2(state.pitch/A4),rounded=Math.round(midi);ui.note.textContent=midiName(rounded);ui.frequency.textContent=state.pitch.toFixed(1)+' Hz  ·  '+(midi-rounded>=0?'+':'')+((midi-rounded)*100).toFixed(0)+' cents'}else{ui.note.textContent='—';ui.frequency.textContent='Listening for a clear tone'}}
function draw(now=performance.now()){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;ctx.clearRect(0,0,w,h);
 const low=+ui.range.value,high=low+36,trail=+ui.trail.value*1000,head=w*.88,top=28,bottom=h-28,plotH=bottom-top;
 // Quiet pitch grid
 for(let m=low;m<=high;m+=3){const y=bottom-(m-low)/(high-low)*plotH;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.strokeStyle=m%12===0?'rgba(112,164,184,.16)':'rgba(112,164,184,.065)';ctx.lineWidth=m%12===0?1:.7;ctx.stroke();if(m%12===0){ctx.fillStyle='rgba(119,153,174,.5)';ctx.font='10px monospace';ctx.fillText(midiName(m),w-34,y-5)}}
 const t=now,visible=state.history.filter(p=>p.t>=t-trail),yFor=f=>{const m=69+12*Math.log2(f/A4);return bottom-(m-low)/(high-low)*plotH};
 // A null pitch is an explicit detection gap. Never connect across one.
 for(let i=1;i<visible.length;i++){
  const prev=visible[i-1],p=visible[i];if(!prev.pitch||!p.pitch)continue;
  const x1=head-(t-prev.t)/trail*head,x2=head-(t-p.t)/trail*head;if(x2<0||x1>head)continue;
  const alpha=Math.max(.04,Math.min(1,p.volume/.09));ctx.beginPath();ctx.moveTo(x1,yFor(prev.pitch));ctx.lineTo(x2,yFor(p.pitch));
  ctx.strokeStyle='rgba(91,226,222,'+(.12+alpha*.78)+')';ctx.lineWidth=1.5+alpha*2.2;ctx.shadowColor='#4fe8df';ctx.shadowBlur=3+alpha*15;ctx.stroke();ctx.shadowBlur=0
 }
 // Hold the marker at the last confirmed pitch through uncertain frames.
 if(state.lastDetectedPitch){
  const y=yFor(state.lastDetectedPitch),intensity=Math.min(1,state.lastDetectedVolume/.09),radius=4+intensity*5;
  const glow=ctx.createRadialGradient(head,y,1,head,y,14+intensity*26);
  glow.addColorStop(0,'rgba(207,255,250,1)');glow.addColorStop(.18,'rgba(94,246,229,.95)');glow.addColorStop(1,'rgba(62,220,220,0)');
  ctx.fillStyle=glow;ctx.beginPath();ctx.arc(head,y,14+intensity*26,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#eaffff';ctx.shadowColor='#62fff0';ctx.shadowBlur=12+intensity*30;ctx.beginPath();ctx.arc(head,y,radius,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0
 }
 // Subtle leading-time marker
 ctx.beginPath();ctx.moveTo(head,top);ctx.lineTo(head,bottom);ctx.strokeStyle='rgba(103,231,222,.12)';ctx.stroke();
}
async function start(){try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone access requires HTTPS or localhost.');state.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});state.audio=new (window.AudioContext||window.webkitAudioContext)();await state.audio.resume();state.analyser=state.audio.createAnalyser();state.analyser.fftSize=4096;state.analyser.smoothingTimeConstant=0;state.audio.createMediaStreamSource(state.stream).connect(state.analyser);state.buffer=new Float32Array(state.analyser.fftSize);state.running=true;state.frozen=false;ui.start.textContent='■ Stop listening';ui.freeze.disabled=false;ui.status.textContent='LISTENING';document.querySelector('.live-indicator').classList.add('on');state.history=[];state.pitch=null;state.lastDetectedPitch=null;state.lastDetectedVolume=0;state.candidatePitch=null;state.candidateFrames=0;state.raf=requestAnimationFrame(frame)}catch(e){ui.frequency.textContent=e.message;ui.status.textContent='MICROPHONE UNAVAILABLE'}}
function stop(){state.running=false;cancelAnimationFrame(state.raf);state.stream?.getTracks().forEach(t=>t.stop());state.audio?.close();state.stream=null;state.audio=null;state.pitch=null;ui.start.textContent='▶ Start listening';ui.freeze.disabled=true;ui.status.textContent='MICROPHONE OFF';document.querySelector('.live-indicator').classList.remove('on');draw()}
ui.start.onclick=()=>state.running?stop():start();
ui.freeze.onclick=()=>{state.frozen=!state.frozen;ui.freeze.textContent=state.frozen?'▶ Resume':'Ⅱ Freeze'};
ui.clear.onclick=()=>{state.history=[];draw()};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.running)stop()});
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
settings();resize();
})();