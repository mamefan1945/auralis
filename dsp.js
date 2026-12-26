/* DSP parity layer ported from Android YinPitchDetector, PitchStabilizer,
 * and HarmonicAnalyzer. Android remains untouched; this is a JS implementation.
 */
(() => {
  class YinPitchDetector {
    constructor(sampleRate=12000,minHz=30,maxHz=2200,threshold=.16){this.sampleRate=sampleRate;this.minHz=minHz;this.maxHz=maxHz;this.threshold=threshold;this.rmsFloor=.001;}
    setFrequencyRange(min,max){if(!(min>0&&max>min&&max<this.sampleRate/2))throw Error("Invalid pitch range");this.minHz=min;this.maxHz=max;}
    setThreshold(v){this.threshold=Math.max(.08,Math.min(.30,v));}
    setRmsFloor(v){this.rmsFloor=Math.max(.0001,Math.min(.2,v));}
    estimate(samples){
      const n=samples.length;if(n<1024)return null;
      let mean=0;for(let i=0;i<n;i++)mean+=samples[i];mean/=n;
      let energy=0;for(let i=0;i<n;i++){const v=samples[i]-mean;energy+=v*v;}
      const rms=Math.sqrt(energy/n);if(rms<this.rmsFloor*.45)return null;
      const minTau=Math.max(2,Math.floor(this.sampleRate/this.maxHz)),maxTau=Math.min(Math.floor(n/2),Math.ceil(this.sampleRate/this.minHz));
      if(maxTau<=minTau+2)return null;
      const diff=new Float64Array(maxTau+1);
      // Remove DC and taper the analysis edges to reduce attack/transient leakage.
      const centered=new Float32Array(n);
      for(let i=0;i<n;i++)centered[i]=(samples[i]-mean)*(.5-.5*Math.cos(2*Math.PI*i/(n-1)));
      for(let tau=1;tau<=maxTau;tau++){let sum=0;const limit=n-tau;for(let i=0;i<limit;i++){const d=centered[i]-centered[i+tau];sum+=d*d;}diff[tau]=sum;}
      const cmnd=new Float64Array(maxTau+1);cmnd[0]=1;let running=0;
      for(let tau=1;tau<=maxTau;tau++){running+=diff[tau];cmnd[tau]=running>0?diff[tau]*tau/running:1;}
      let candidate=-1;
      for(let tau=minTau;tau<=maxTau;tau++){if(cmnd[tau]<this.threshold){while(tau+1<=maxTau&&cmnd[tau+1]<cmnd[tau])tau++;candidate=tau;break;}}
      if(candidate<0){let best=minTau;for(let i=minTau+1;i<=maxTau;i++)if(cmnd[i]<cmnd[best])best=i;if(cmnd[best]>.30)return null;candidate=best;}
      const l=cmnd[Math.max(minTau,candidate-1)],c=cmnd[candidate],r=cmnd[Math.min(maxTau,candidate+1)],den=l-2*c+r;
      const shift=Math.abs(den)>1e-12?Math.max(-1,Math.min(1,.5*(l-r)/den)):0;
      const frequency=this.sampleRate/(candidate+shift),confidence=Math.max(0,Math.min(1,1-c));
      if(!Number.isFinite(frequency)||frequency<this.minHz||frequency>this.maxHz)return null;
      return {frequencyHz:frequency,confidence,rms,isUsable:confidence>=.58};
    }
  }
  class GuitarPitchDetector {
    constructor(sampleRate,minHz=75,maxHz=1100){
      this.sampleRate=sampleRate;this.minHz=minHz;this.maxHz=maxHz;
      this.previous=null;this.lastFrequency=null;this.lastAt=0;
      this.re=new Float64Array(2048);this.im=new Float64Array(2048);
      this.magnitude=new Float32Array(1025);
    }
    estimate(samples,now=performance.now()){
      const n=Math.min(samples.length,2048),offset=samples.length-n;
      if(n!==2048)return null;
      let mean=0;for(let i=0;i<n;i++)mean+=samples[offset+i];mean/=n;
      let energy=0;
      for(let i=0;i<n;i++){const v=samples[offset+i]-mean;energy+=v*v;this.re[i]=v*(.5-.5*Math.cos(2*Math.PI*i/(n-1)));this.im[i]=0;}
      const rms=Math.sqrt(energy/n);if(rms<.00015)return null;
      this.fft();
      for(let b=0;b<=1024;b++)this.magnitude[b]=Math.hypot(this.re[b],this.im[b]);
      const binHz=this.sampleRate/n,prev=this.previous,best={score:0,frequency:0,novelty:0};
      // Score plausible guitar fundamentals by their harmonic energy and, most
      // importantly, energy newly appearing since the previous analysis frame.
      for(let f=this.minHz;f<=this.maxHz;f+=binHz*.5){
        let energyScore=0,attackScore=0,used=0;
        for(let h=1;h<=6;h++){
          const hz=f*h;if(hz>=this.sampleRate*.47)break;
          const b=Math.round(hz/binHz);if(b<2||b>1022)continue;
          const mag=Math.max(this.magnitude[b-1],this.magnitude[b],this.magnitude[b+1]);
          const old=prev?Math.max(prev[b-1],prev[b],prev[b+1]):0;
          const weight=1/Math.pow(h,.82);
          energyScore+=mag*weight;
          attackScore+=Math.max(0,mag-old*.92)*weight;
          used++;
        }
        if(used<2)continue;
        const score=energyScore*(.28+Math.min(2.8,attackScore/(energyScore+1e-9))*1.15);
        if(score>best.score){best.score=score;best.frequency=f;best.novelty=attackScore/(energyScore+1e-9);}
      }
      this.previous=this.magnitude.slice();
      if(!best.frequency||best.score<rms*2.2)return null;
      let frequency=best.frequency;
      // A fresh pluck is allowed to replace a ringing note immediately.
      if(this.lastFrequency&&now-this.lastAt<90&&best.novelty<.035){
        frequency=this.lastFrequency;
      }else{
        if(this.lastFrequency&&Math.abs(1200*Math.log2(frequency/this.lastFrequency))<42)
          frequency=this.lastFrequency*.35+frequency*.65;
        this.lastFrequency=frequency;this.lastAt=now;
      }
      return {frequencyHz:frequency,confidence:Math.min(1,.62+best.novelty),rms,isUsable:true};
    }
    fft(){
      const re=this.re,im=this.im,n=2048;let j=0;
      for(let i=1;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
      for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len,cr=Math.cos(a),ci=Math.sin(a);for(let s=0;s<n;s+=len){let wr=1,wi=0;for(let o=0;o<len/2;o++){const e=s+o,k=e+len/2,tr=wr*re[k]-wi*im[k],ti=wr*im[k]+wi*re[k];re[k]=re[e]-tr;im[k]=im[e]-ti;re[e]+=tr;im[e]+=ti;const nr=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=nr;}}}
    }
    reset(){this.previous=null;this.lastFrequency=null;this.lastAt=0;}
  }
  class PitchStabilizer {
    constructor(historySize=3,snapCents=150,snapConfidence=.82,dropoutMs=350){this.size=historySize;this.snapCents=snapCents;this.snapConfidence=snapConfidence;this.dropoutMs=dropoutMs;this.history=[];this.last=null;this.lastAt=0;this.pending=[];}
    setSmoothing(size,jumpCents){this.size=Math.max(1,Math.min(7,size|0));this.snapCents=Math.max(75,Math.min(300,jumpCents));while(this.history.length>this.size)this.history.shift();}
    update(candidate,now=performance.now()){
      if(!candidate?.isUsable){if(this.last&&now-this.lastAt<=this.dropoutMs)return this.last;this.history=[];this.pending=[];this.last=null;this.lastAt=0;return null;}
      if(this.last){
        const cents=1200*Math.log2(candidate.frequencyHz/this.last.frequencyHz);
        if(Math.abs(cents)>=this.snapCents){
          const near=this.pending.length&&Math.abs(1200*Math.log2(candidate.frequencyHz/this.pending[this.pending.length-1]))<65;
          this.pending.push(candidate.frequencyHz);if(this.pending.length>3)this.pending.shift();
          if(this.pending.length<2||!near||candidate.confidence<this.snapConfidence)return this.last;
          this.history=[];this.pending=[];
        }else this.pending=[];
      }
      this.history.push(candidate);while(this.history.length>this.size)this.history.shift();
      const sorted=this.history.map(x=>Math.log2(x.frequencyHz)).sort((a,b)=>a-b);
      const logFrequency=sorted[Math.floor(sorted.length/2)];
      this.last={...candidate,frequencyHz:Math.pow(2,logFrequency)};this.lastAt=now;return this.last;
    }
  }
  class HarmonicAnalyzer {
    constructor(sampleRate=48000,maxHz=12000){this.sampleRate=sampleRate;this.maxHz=maxHz;}
    estimate(samples,fundamentalHz){
      const n=samples.length;if(n<256||(n&(n-1))!==0||fundamentalHz<=0)return Array(7).fill(null);
      const re=new Float64Array(n),im=new Float64Array(n);
      for(let i=0;i<n;i++)re[i]=samples[i]*(.5-.5*Math.cos(2*Math.PI*i/(n-1)));
      this.fft(re,im);
      const peaks=Array(7).fill(0),bins=Array(7).fill(0);
      for(let h=1;h<=7;h++){
        const expected=fundamentalHz*h;if(expected>=Math.min(this.maxHz,this.sampleRate*.49))continue;
        const eb=expected*n/this.sampleRate,radius=Math.max(2,Math.ceil(eb*.07)),first=Math.max(1,Math.floor(eb)-radius),last=Math.min(n/2-1,Math.floor(eb)+radius);
        let best=-1,power=0;for(let b=first;b<=last;b++){const q=re[b]*re[b]+im[b]*im[b];if(q>power){power=q;best=b;}}
        if(best>0){const logMag=b=>Math.log(Math.max(1e-20,Math.hypot(re[b],im[b]))),l=logMag(best-1),c=logMag(best),r=logMag(best+1),den=l-2*c+r,correction=Math.abs(den)>1e-12?Math.max(-.5,Math.min(.5,.5*(l-r)/den)):0;bins[h-1]=best+correction;peaks[h-1]=power;}
      }
      const base=peaks[0];return peaks.map((p,i)=>!p||(i>0&&p<base*.0001)?null:bins[i]*this.sampleRate/n);
    }
    fft(re,im){const n=re.length;let j=0;for(let i=1;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len,cr=Math.cos(a),ci=Math.sin(a);for(let s=0;s<n;s+=len){let wr=1,wi=0;for(let o=0;o<len/2;o++){const e=s+o,k=e+len/2,tr=wr*re[k]-wi*im[k],ti=wr*im[k]+wi*re[k];re[k]=re[e]-tr;im[k]=im[e]-ti;re[e]+=tr;im[e]+=ti;const nr=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=nr;}}}}
  }
  function strobeMarkerCounts(density=4){const scale=Math.max(2,Math.min(8,density))/4;return [256,128,64,32,16,8,4].map(n=>Math.max(2,Math.round(n*scale)));}
  window.StrobinskiDSP={YinPitchDetector,GuitarPitchDetector,PitchStabilizer,HarmonicAnalyzer,strobeMarkerCounts};
})();