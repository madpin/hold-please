#version 300 es // Refracting water caps, coalescing runners and wiped condensation.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene;
uniform float time, aspect, layoutSeed, density, mass, glass, blur, wind, strike;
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
  float size=(.035+.22*b*b+.11*mass*pow(b,6.))*smoothstep(0.,.09,life)*(1.-smoothstep(.91,1.,life));
  size*=smoothstep(a-.04,a+.04,chance)*smoothstep(0.,.04,chance)*(1.-wipe);
  if(size<.001) return;
  vec2 center=mix(vec2(size+.08),vec2(.92-size),vec2(hash(id+11.),hash(id+14.)));
  vec2 d=(fract(cell)-center)/max(.001,size);
  d.x+=.26*d.y*d.y*(c-.5);
  d.y*=1.+.13*clamp(d.x,-1.,1.)*(b-.5);
  d.x*=1.+.32*b*b*clamp(d.y,-.55,1.);
  d.y*=.98-.20*b*b+.13*c;
  bead(field,d);
  if(scale<16. && c>.63) bead(field,(d-vec2(.63,.48))/.57);
}
void main() {
  vec2 p=uv*vec2(aspect,1.);
  vec3 field=vec3(0.,0.,4.);
  float cluster=(.68*noise(p*3.1+17.+layoutSeed)+.32*noise(p*9.7+layoutSeed));
  float chance=clamp(pow(density,.68)*(.025+1.85*smoothstep(.29,.72,cluster)),0.,1.);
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
  float base=.0035+.006*b+.011*mass*b*b;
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
  pinned(field,p,8.,24.6,chance*.45,wake);
  pinned(field,p,25.,12.7,chance,wake);
  pinned(field,p,69.,7.3,chance*.74,wake);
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
  vec3 mist=vec3(.14,.20,.27)+textureLod(scene,uv,5.).rgb*2.15;
  vec3 wet=mix(baseColor,mist,frost);
  float channel=dx/width;
  wet+=trail*(exp(-abs(channel+.84)*8.)*.105-exp(-abs(channel-.75)*5.)*.024);
  float d=field.z;
  float aa=clamp(fwidth(d)*.7,.025,.32);
  wet*=1.-.22*exp(-abs(d-.11)*5.);
  if(d<aa) {
    vec2 q=field.xy;
    vec2 image=vec2(.5,.42)+(uv-vec2(.5))*.79-q*vec2(.24/aspect,.39)*(1.+.28*dot(q,q));
    vec3 lens=textureLod(scene,image,.45).rgb*4.;

    float rim=smoothstep(-.15,.0,d);
    float glint=exp(-dot((q-vec2(-.35,.49))*vec2(6.8,11.),(q-vec2(-.35,.49))*vec2(6.8,11.)));
    float crescent=exp(-abs(length(q+vec2(0.,.07))-.80)*14.)*smoothstep(.1,.82,-q.y);
    lens=lens*(1.-rim*.77)+vec3(.84,.94,1.)*(glint*(1.6+strike)+crescent*.32);
    wet=mix(wet,lens,1.-smoothstep(-aa,aa,d));
  }
  // Dither before the RGBA8 write so the shoulder cannot magnify quantization bands.
  color=vec4(wet*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
