// Lift a single RGB-D frame into camera space and project it from a moving eye.
// The blue height ramp is specific to the cover illustration, independent of OCC.
async function streetRenderer(canvas) {
  const {data,K}=window.streetSample;
  const stream=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))]).stream();
  const packet=await new Response(stream.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  const size=800*448,depth=new Uint16Array(packet,0,size),luma=new Uint8Array(packet,size*2);
  const ctx=canvas.getContext('2d',{alpha:false}),W=canvas.width,H=canvas.height;
  const image=ctx.createImageData(W,H),pix=new Uint32Array(image.data.buffer);
  const zbuf=new Float32Array(pix.length);
  const ramp=[[62,39,202],[51,74,240],[31,114,255],[18,159,249],[1,181,250],[0,210,219],[75,227,217]];
  const levels=[-.3,.3,1.8,3.5,7,15,38],clamp=x=>Math.max(0,Math.min(1,x));
  const pack=(r,g,b)=>0xff000000|(Math.min(255,b)<<16)|(Math.min(255,g)<<8)|Math.min(255,r);
  const color=new Uint32Array(size),flare=new Uint32Array(size);
  const xyz=new Float32Array(size*3),motion=new Float32Array(size*2);
  let n=0,seed=1973;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let j=0;j<size;j++){
    if(!depth[j])continue;
    const u=j%800,v=Math.floor(j/800),z=depth[j]/256;
    const x=(u-K[0][2])*z/K[0][0],y=(v-K[1][2])*z/K[1][1];
    const edge=clamp(Math.min(u,800-u,v,448-v)/98);
    if(rand()>.93*Math.pow(edge,.85))continue;
    const alt=1.57-y+x*.07;
    let k=0;while(k<5&&alt>levels[k+1])k++;
    const q=clamp((alt-levels[k])/(levels[k+1]-levels[k]));
    const gain=Math.min(1.2,Math.max(.28,.19+(luma[j]-25)*.009));
    const light=Math.max(0,luma[j]-112)*1.48;
    const rgb=ramp[k].map((c,i)=>(c+(ramp[k+1][i]-c)*q)*gain+light);
    color[n]=pack(...rgb);
    flare[n]=pack(rgb[0]*.55+20,rgb[1]*.65+125,rgb[2]*.55+100);
    xyz[n*3]=x;xyz[n*3+1]=y;xyz[n*3+2]=z;
    const dust=(1-edge)**2;
    motion[n*2]=dust*(rand()-.5);motion[n*2+1]=dust*(rand()-.5);n++;
  }
  return function render(t,steer=0,rise=0) {
    const a=t*Math.PI/4+1.12, dx=.76*Math.sin(a-.85)+steer,dy=.19+.22*Math.sin(a*2+.8)+rise;
    const dz=.7+.56*Math.cos(a+.6), f=W*.85, sweep=22*Math.sin(a);
    const yaw=Math.atan(dx/12),sn=Math.sin(yaw),cs=Math.cos(yaw);
    const pitch=Math.atan(dy/13),sp=Math.sin(pitch),cp=Math.cos(pitch);
    pix.fill(0xffffffff);zbuf.fill(1e6);
    for(let i=0,j=0;i<n;i++,j+=3){
      const x=xyz[j]-dx,y=xyz[j+1]+dy,z=xyz[j+2]+dz;
      const d=z*cs-x*sn, front=d*cp+y*sp;
      if(front<.5)continue;
      const s=f/front, u=Math.round(W*.518+s*(x*cs+z*sn)+motion[i*2]*W*.135);
      const v=Math.round(H*.485+s*(y*cp-d*sp)+motion[i*2+1]*W*.125);
      if(u<2||u>=W-2||v<2||v>=H-2)continue;
      const c=Math.abs(x+.105*z-sweep)<.18?flare[i]:color[i];
      const r=front<6.5&&W>=1200?2:1;
      for(let yy=v-r;yy<=v+r;yy++){
        let index=yy*W+u-r;
        for(let xx=0;xx<=r*2;xx++,index++)if(front<zbuf[index]){
          zbuf[index]=front;pix[index]=c;
        }
      }
    }
    ctx.putImageData(image,0,0);
  };
}
