#version 300 es // Refracting water caps, coalescing runners and wiped condensation.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene;
uniform float time, aspect, layoutSeed, density, mass, glass, blur, wind, strike, room;
uniform vec4 hits[24];
uniform int hitCount;

float hash(vec2 p) {
  vec3 a=fract(p.xyx*vec3(.1031,.11369,.13787));
  a+=dot(a,a.yzx+19.19);
  return fract((a.x+a.y)*a.z);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
// Signed distance controls the meniscus; local cap coordinates steer the lens.
void bead(inout vec3 field,vec2 local) {
  float d=length(local)-1.;
  float t=clamp(.5+.5*(field.z-d)/.28,0.,1.);
  field=vec3(mix(field.xy,local,t),mix(field.z,d,t)-.28*t*(1.-t));
}
void pinned(inout vec3 field,vec2 p,float scale,float seed,float chance,float wipe) {
  vec2 cell=p*scale+seed+layoutSeed;
  cell.x+=hash(vec2(floor(cell.y),seed));
  vec2 id=floor(cell);
  float a=hash(id+seed), b=hash(id+6.2), c=hash(id+3.1);
  float life=fract(time*(.012+.022*b)+c);
  float size=(.035+.2*b*b+(.1+.22*mass)*pow(b,10.))*smoothstep(0.,.09,life)*(1.-smoothstep(.91,1.,life));
  size=min(size,.34)*smoothstep(a-.04,a+.04,chance)*smoothstep(0.,.04,chance)*(1.-wipe);
  if(size<.001) return;
  vec2 center=mix(vec2(size+.08),vec2(.92-size),vec2(hash(id+11.),hash(id+14.)));
  vec2 d=(fract(cell)-center)/max(.001,size);
  d.x+=.26*d.y*d.y*(c-.5);
  d.y*=1.+.13*clamp(d.x,-1.,1.)*(b-.5);
  d.x*=1.+.32*b*b*clamp(d.y,-.55,1.);
  d.y*=.98-.20*b*b+.13*c;
  bead(field,d);
  if(scale<16. && c>.63 && size<.22) bead(field,(d-vec2(.63,.48))/.57);
}
void main() {
  vec2 p=uv*vec2(aspect,1.);
  vec3 field=vec3(0.,0.,4.);
  float cluster=(.6*noise(p*2.3+17.+layoutSeed)+.4*noise(p*7.9+layoutSeed));
  vec2 centred=abs(uv-.5)*2.;
  float rim=max(centred.x,centred.y);
  float bias=(.55+.75*smoothstep(.35,1.,rim))*(1.25-.6*uv.y);
  float bare=smoothstep(.12,.42,noise(p*1.4+41.+layoutSeed));
  float chance=clamp(pow(density,.68)*bias*bare*(.15+2.2*smoothstep(.25,.75,cluster)),0.,1.);
  #ifdef LITE
  float columns=clamp(floor(aspect*12.),3.,12.);
  #else
  float columns=max(4.,floor(aspect*15.));
  #endif
  float lane=(p.x+wind*(p.y-.5)*.11+.004*sin(p.y*18.+layoutSeed))*columns/aspect;
  float id=floor(lane)+layoutSeed;
  float a=hash(vec2(id,92.)), b=hash(vec2(id,8.));
  float phase=time*(.047+.066*a)+b*38.;
  float travel=fract(phase-.142*sin(phase*6.283));
  float head=1.13-1.42*travel;
  float dy=p.y-head;
  float dx=(fract(lane)-(.34+.32*b))*aspect/columns
           +.007*sin(p.y*(14.+a*10.)+id)+.0027*sin(p.y*49.+b*8.);
  float running=smoothstep(a-.07,a+.07,sqrt(density))*smoothstep(0.,.035,density);
  #ifdef LITE
  running*=step(0.,lane)*(1.-step(columns,lane));
  #endif
  float base=.0045+.007*b+.013*mass*b*b;
  float pickup=.74-b*.56;
  float captured=smoothstep(pickup-.025,pickup+.025,travel);
  float radius=base*(1.+.61*captured+.26*travel);
  float tail=.18+.48*b+.50*mass;
  float trail=running*smoothstep(-.003,.014,dy)*(1.-smoothstep(.12,tail,dy));
  float age=smoothstep(.012,tail,dy);
  float breakup=.55+.45*sin(92.*p.y+id+2.*sin(p.y*31.));
  float width=radius*mix(1.05,.14,age)*mix(1.,breakup,age);
  trail*=1.-age*(1.-breakup);
  float dripLength=radius*(2.+9.*mass)*b*b;
  trail+=running*.65*smoothstep(0.,radius,-dy)*(1.-smoothstep(radius,radius+dripLength+.001,-dy));
  float wake=trail*(1.-smoothstep(.42,1.48,abs(dx)/width));
  #ifdef LITE
  pinned(field,p,21.,12.7,chance,wake);
  #else
  pinned(field,p,7.,24.6,chance*.5,wake);
  pinned(field,p,22.,12.7,chance*.9,wake);
  pinned(field,p,64.,7.3,min(1.,chance*1.2),wake);
  #endif
  if(running>.001) {
    vec2 drop=vec2(dx,dy/(1.48+.38*cos(phase*6.283)))/(radius*running);
    drop.x*=1.+.48*clamp(drop.y,-.35,1.);
    bead(field,drop);
    #ifndef LITE
    float leaderY=1.13-1.42*(.66*pickup+.34*travel);
    float leaderRadius=base*.82*(1.-captured)*running;
    if(leaderRadius>.0001) bead(field,vec2(dx,(p.y-leaderY)*.84)/leaderRadius);
    #endif
    float grain=floor(p.y*66.+b);
    float remnant=(.0013+.0021*hash(vec2(id,grain)))*running*smoothstep(0.,.04,dy)*(1.-smoothstep(.15,tail,dy));
    bead(field,vec2(dx+.002*sin(grain), (fract(p.y*66.+b)-.5)/66.)/max(.0001,remnant));
  }
  for(int i=0;i<24;i++) {
    if(i>=hitCount) break;
    vec4 e=hits[i];
    bead(field,(uv-e.xy)*vec2(aspect,1.)/max(.0001,e.z*e.w));
  }
  float coarse=smoothstep(.19,.81,noise(p*vec2(3.,4.)+4.+layoutSeed));
  #ifdef LITE
  float frost=glass*(.045+.42*coarse);
  #else
  float frost=glass*(.025+.58*coarse+.11*coarse*hash(gl_FragCoord.xy));
  #endif
  frost*=1.-wake;
  vec3 baseColor=textureLod(scene,uv+vec2(dx*wake*.49/aspect,0.),
      glass*mix(.45,1.15+blur*2.2+frost,1.-wake)).rgb*4.;
  vec3 mist=vec3(.03)+textureLod(scene,uv,5.).rgb*2.5;
  vec3 wet=mix(baseColor,mist,frost);
  float channel=dx/width;
  wet+=trail*(exp(-abs(channel+.84)*8.)*.105-exp(-abs(channel-.75)*5.)*.024);
  float d=field.z;
  float aa=clamp(fwidth(d)*.7,.025,.32);
  wet*=1.-.22*exp(-abs(d-.11)*5.);
  if(d<aa) {
    vec2 q=field.xy;
    float r2=dot(q,q);
    vec2 image=uv-q*vec2(.11/aspect,.17)*(1.+.45*r2);
    vec3 lens=textureLod(scene,image,.35).rgb*4.*1.3;
    vec2 light=normalize(vec2(-.55,.84));
    float facing=dot(q,light);
    float edge=smoothstep(-.16,0.,d);
    float rimLit=edge*smoothstep(.1,.9,facing);
    float glint=exp(-dot((q-vec2(-.34,.5))*vec2(7.5,11.),(q-vec2(-.34,.5))*vec2(7.5,11.)));
    float caustic=exp(-abs(length(q+vec2(.08,-.05))-.72)*10.)*smoothstep(.05,.8,-facing);
    lens*=1.-edge*.7*(1.-rimLit);
    lens+=vec3(.88,.95,1.)*(glint*(1.5+strike)+rimLit*.22)+lens*caustic*.9;
    wet=mix(wet,lens,1.-smoothstep(-aa,aa,d));
  }
  if(room>.001) {
    vec2 f=vec2((uv.x-.5)*aspect,uv.y);
    float hw=min(aspect*.5,.8);
    vec2 lampAt=vec2(.14*hw,.36);
    vec2 ld=(f-lampAt)*vec2(1.,1.15);
    float shade=max(abs(ld.y)-.05,abs(ld.x)-(.06+.4*max(0.,.05-ld.y)*.9));
    float spill=exp(-abs(ld.y+.055)*60.)*(1.-smoothstep(.05,.1,abs(ld.x)));
    vec3 ghost=vec3(1.,.62,.3)*(.3*exp(-length(ld)*6.)+.32*(1.-smoothstep(-.012,.012,shade))+.5*spill
      +.12*exp(-length((f-lampAt+vec2(.0,.14))*vec2(3.,6.))));
    ghost+=vec3(.35,.2,.12)*.18*(1.-smoothstep(0.,.6,uv.y))*(1.-smoothstep(.0,.9,abs(f.x-lampAt.x)));
    wet+=ghost*room*.45;
    float bar=.011;
    float cols=hw<.4 ? 0. : hw*.5;
    float mx=cols>0. ? abs(f.x-cols*floor(f.x/cols+.5)) : abs(f.x);
    float my=abs(f.y-.64);
    float jamb=min((.5-abs(uv.x-.5))*aspect,1.-uv.y);
    float sill=.1+.012*sin(uv.x*3.);
    float m=min(min(mx,my),jamb)-bar;
    float bars=step(min(mx,my),jamb);
    float frame=1.-smoothstep(-.0015,.0015,m);
    float side=(cols>0. ? f.x-cols*floor(f.x/cols+.5) : f.x)/bar;
    float warmSide=exp(-length((f-lampAt)*vec2(.9,1.2))*2.2);
    vec3 wood=vec3(.035,.026,.022)*(.7+.3*noise(f*vec2(4.,90.)));
    wood+=vec3(1.,.6,.3)*warmSide*.9*smoothstep(.3,1.,side*sign(lampAt.x-f.x+1e-4))*step(mx,my)*bars;
    wood+=vec3(1.,.62,.32)*warmSide*.7*smoothstep(.3,1.,(f.y-.64)/bar*sign(lampAt.y-.64))*step(my,mx)*bars;
    wood+=vec3(.7,.8,1.)*strike*.5*exp(-abs(abs(side)-1.)*4.);
    float s=1.-smoothstep(sill-.002,sill+.002,uv.y);
    vec3 ledge=mix(vec3(.05,.03,.022),vec3(.42,.24,.12)*(.4+.9*warmSide),smoothstep(sill-.07,sill,uv.y));
    ledge+=vec3(1.,.7,.45)*exp(-abs(uv.y-sill+.004)*500.)*(.25+.8*warmSide);
    wet=mix(wet,mix(wet,wood,frame),room);
    wet=mix(wet,ledge,s*room);
  }
  // Dither before the RGBA8 write so the shoulder cannot magnify quantization bands.
  color=vec4(wet*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
