#version 300 es // Defocused street lights, wet pavement and layered evening sky.
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 zenith, horizon;
uniform vec4 shelter;
uniform bool hasBolt;
uniform float boltX[17],forkA[5],forkB[5],foliage,city;
uniform int forkRowA,forkRowB;
uniform float time, aspect, variant, day, evening, cloud, strike;

float hash(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031,.11369,.13787));
  a += dot(a,a.yzx + 19.19);
  return fract((a.x+a.y)*a.z);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
vec3 lampTint(float n) {
  if(n<.37) return vec3(1.,.34,.056);
  if(n<.56) return vec3(.32,.83,1.);
  if(n<.75) return vec3(.98,.78,.46);
  if(n<.88) return vec3(1.,.067,.024);
  return n<.96 ? vec3(.04,.82,.59) : vec3(.93,.18,.55);
}
float channel(float row,float a,float b,float gain) {
  float slope=(b-a)*aspect*16./.52;
  float dist=abs(uv.x-mix(a,b,fract(row)))*aspect*inversesqrt(1.+slope*slope);
  return gain*(1.9*exp(-dist*1100.)+.47*exp(-dist*145.)+.12*exp(-dist*30.));
}
void main() {
  vec2 p=vec2((uv.x-.5)*aspect,uv.y);
  p.x+=(variant-.5)*.8; p.y+=(variant-.5)*.34;
  vec2 sky=p+vec2(.12*sin(5.*p.y),.046*sin(5.*p.x+2.7*p.y)+.018*sin(12.*p.x));
  float weather=.62*noise(sky*vec2(3.2,9.)+vec2(.004*time,8.))
                +.27*noise(sky*vec2(7.,23.))+.11*noise(sky*vec2(18.,49.));
  float skyMix=smoothstep(.32,1.,p.y+.13*(weather-.5));
  vec3 c=mix(horizon,zenith,skyMix);
  float dusk=clamp((horizon.r-horizon.b)*2.,0.,1.);
  vec2 sun=p-vec2(-.14,.42);
  float shaft=exp(-length(sun*vec2(2.4,6.)));
  float cloudBank=smoothstep(.35,.66,weather+.14*sin(8.*p.y+2.*p.x));
  c*=mix(.36,1.12,cloudBank)*(1.-.32*cloud);
  c+=vec3(.95,1.,1.02)*day*exp(-length((p-vec2(-.18*aspect,.63))*vec2(2.4,3.8))*1.8);
  c+=vec3(.39,.46,.29)*day*smoothstep(.50,.81,weather)*smoothstep(.24,.74,p.y);
  c+=mix(vec3(.12,.25,.32),vec3(1.45,.49,.11),dusk)*shaft;
  c+=dusk*vec3(.39,.075,.16)*exp(-abs(p.y-.58+weather*.045)*8.);
  float cloudEdge=weather+.13*sin(9.*p.y+2.4*p.x);
  float veil=smoothstep(.35,.68,cloudEdge);
  c*=mix(.48,1.18,veil);
  c+=mix(vec3(.045,.15,.23),vec3(.92,.17,.12),dusk)*exp(-abs(p.y-.52)*7.)*(.25+veil);
  vec3 sunset=mix(vec3(1.48,.28,.045),vec3(.62,.056,.21),smoothstep(.42,.70,p.y));
  sunset=mix(sunset,vec3(.075,.035,.23),smoothstep(.62,.95,p.y));
  vec3 sunrise=mix(vec3(.99,.50,.40),vec3(.105,.26,.49),smoothstep(.43,.88,p.y));
  vec3 twilightSky=mix(sunrise,sunset,smoothstep(-1.,1.,evening));
  twilightSky*=mix(.45,1.08,veil);
  twilightSky+=vec3(2.4,.91,.40)*exp(-length((p-vec2(-.15*aspect,.52))*vec2(12.,17.)))*(.3+veil);
  float solarDisc=length(p-vec2(-.15*aspect,.52));
  twilightSky+=vec3(2.2,1.15,.42)*(1.-smoothstep(.021,.034,solarDisc))*(.22+.78*veil);
  twilightSky=mix(vec3(dot(twilightSky,vec3(.21,.72,.07))),twilightSky,.38);
  c=mix(c,twilightSky,abs(evening)*.92);
  float woods=max(foliage,day);
  float coast=noise(vec2(p.x*3.1+variant*7.,13.));
  float street=.21+.13*variant+woods*(.14*coast-.05);
  c=mix(c,c*vec3(.69,1.08,.87)+vec3(.014,.042,.032),foliage);
  for(int j=0;j<2;j++) {
    float layer=float(j), grid=18.-8.*layer;
    float block=floor(p.x*grid);
    float skyline=.36+.045*layer+.075*hash(vec2(block,layer+floor(variant*5.)+71.))
                 +.085*abs(p.x)+.046*sin(p.x*4.+layer);
    skyline=mix(skyline,.36+.13*noise(vec2(p.x*10.,layer))+.06*noise(vec2(p.x*29.,layer))+.024*noise(vec2(p.x*84.,layer))+.06*weather+.15*foliage*sin(p.x*3.+variant*12.),woods);
    float crowns=noise(vec2(p.x*(34.+18.*layer),variant*19.+layer));
    skyline+=woods*(.035*(crowns-.5)+.095*(1.-layer));
    vec3 facade=mix(vec3(.022,.038,.068),vec3(.035,.12,.064)*(1.+1.3*weather),woods)
                +.1*horizon*(1.-layer);
    float canopy=noise(vec2(p.x*28.,p.y*14.)+variant*21.);
    facade+=woods*(1.-layer)*mix(.09,.23,canopy)*horizon;
    facade*=mix(1.,.70+.68*canopy,woods);
    c=mix(c,facade,1.-smoothstep(skyline-.004,skyline+.004,p.y));
  }
  // Receding windows establish scale behind the out-of-focus foreground lamps.
  vec2 windowGrid=p*vec2(94.,105.);
  vec2 windowCell=floor(windowGrid);
  float pane=hash(windowCell+16.);
  float facadeMask=1.-smoothstep(.38,.47+.10*abs(p.x),p.y);
  vec2 windowD=abs(fract(windowGrid)-.5);
  c+=mix(vec3(.91,.40,.12),vec3(.29,.64,.78),pane)
     *step(.77,pane)*(1.-smoothstep(.09,.30,windowD.x))*(1.-smoothstep(.06,.22,windowD.y))
     *facadeMask*(1.-woods)*.65;
  vec3 water=mix(vec3(.016,.044,.061)+day*vec3(.09,.15,.13),horizon*(.22+.16*day),clamp(p.y/street,0.,1.));
  water+=woods*horizon*(.04+.13*coast)*noise(vec2(p.x*6.,p.y*96.));
  c=mix(water,c,smoothstep(street-.012,street+.008,p.y));
  float ripples=noise(vec2(p.x*45.,p.y*165.));
  for(int i=0;i<4;i++) {
    float layer=float(i);
    float grid=vec4(49.,21.,8.,2.8)[i];
    float lane=p.x*grid+layer*.37+day*2.7;
    vec2 seed=vec2(floor(lane),layer+32.+floor(variant*37.));
    float a=hash(seed), b=hash(seed+4.8), n=hash(seed+8.3);
    float margin=.10+.31*pow(b,3.8);
    float cx=(floor(lane)+mix(margin,1.-margin,a)-layer*.37-day*2.7)/grid;
    float rise=.036+b*.065+layer*(.032+.13*min(.9,abs(cx)));
    vec2 d=p-vec2(cx,street+rise);
    float radius=(.029+.38*pow(b,3.2))/grid;
    radius=min(.365/grid,radius*(1.+.17*day*layer));
    d.y-=woods*(.10*layer*b+.055*sin(cx*8.));
    d.x/=1.+.26*shelter.z;
    vec2 q=abs(d)/radius;
    float aperture=mix(length(q),max(q.y,dot(q,vec2(.866,.5))),.65);
    float disc=1.-smoothstep(.60+layer*.07,1.25-layer*.05,aperture);
    float ring=exp(-abs(aperture-.85)*9.);
    vec3 tint=mix(mix(lampTint(n),n>.54 ? vec3(1.,.026,.006) : vec3(.64,.82,1.),shelter.z),mix(vec3(.28,.58,.23),vec3(1.,.95,.68),b),woods);
    float power=(.38+2.25*a*a)*(.91+.09*sin((.12+.31*b)*time+b*31.)) * smoothstep(.16,.71,noise(vec2(cx*5.+variant,layer)));
    power*= (1.-day)*(1.-.91*foliage)*smoothstep(.08,.4,hash(seed+9.));
    float laneEdge=smoothstep(0.,.09,min(fract(lane),1.-fract(lane)));
    power*=laneEdge*mix(.24,1.08,city)*(1.-.52*cloud);
    tint=mix(tint,vec3(.48,.62,.76),.44*(1.-city));
    float glow=exp(-aperture*1.35);
    float reflectedX=d.x+(ripples-.5)*(.005+.022*layer);
    float reflectedY=p.y-(street-rise*.45);
    float streak=exp(-abs(reflectedX)/(radius*(.54+.68*ripples)))
                *exp(-abs(reflectedY)/(.043+.046*layer))*(.25+.75*ripples);
    float bank=street+.014*sin(p.x*12.);
    c+=tint*power*.20*exp(-abs(p.y-bank)*32.-abs(d.x)/(radius+.012));
    c+=vec3(.18,.014,.10)*power*exp(-abs(aperture-1.04)*18.);
    c+=tint*power*(disc*.78+ring*.45+glow*.12+streak*(1.-smoothstep(street-.025,street+.008,p.y)));
  }
  // A near streetlamp anchors the perspective and casts a broken reflection.
  vec2 lamp=vec2(-.29*aspect,.67);
  vec2 ld=p-lamp;
  float pole=exp(-abs(ld.x+.072-.014*(p.y-lamp.y))*420.)
             *smoothstep(.18,.22,p.y)*(1.-smoothstep(.66,.68,p.y));
  float arm=exp(-abs(ld.y+.045*pow(clamp(-ld.x/.08,0.,1.),2.))*300.)
            *smoothstep(-.08,-.067,ld.x)*(1.-smoothstep(0.,.01,ld.x));
  c*=1.-.52*max(pole,arm)*(1.-woods);
  float lampDisc=length(ld*vec2(1.,1.24));
  float housing=length((ld-vec2(0.,.013))*vec2(.74,2.6));
  c*=1.-.78*(1.-woods)*(1.-smoothstep(.017,.023,housing));
  vec3 sodium=vec3(1.,.46,.125);
  c+=sodium*(1.-woods)*(.54*exp(-length(ld*vec2(5.,3.))*2.)
       +1.65*exp(-lampDisc*62.)+2.4*(1.-smoothstep(.010,.015,lampDisc)));
  float streetGlint=exp(-abs(ld.x+.02*sin(p.y*134.))/(.027+.045*max(0.,1.-p.y/street)));
  c+=sodium*(1.-woods)*streetGlint*(1.-smoothstep(.02,street,p.y))*(.2+.65*weather);
  float edge=min((.5-abs(uv.x-.5))*aspect,min(p.y,1.-p.y));
  float frame=min(edge,min(abs(uv.x-.79)*aspect,abs(p.y-.73)*.82));
  c=mix(c,c*vec3(1.12,.96,.83)*smoothstep(.009,.025,frame),shelter.y);
  c*=1.-shelter.x*.48*smoothstep(.82,.99,p.y);
  float road=1.-smoothstep(.20,.35,p.y);
  c=mix(c,c*vec3(.38,.45,.56)+vec3(.004,.006,.013),shelter.z*(.25+.70*road));
  float dash=.17+.060*pow(2.*abs(uv.x-.5),2.);
  c=mix(c,vec3(.010,.019,.027),shelter.z*(1.-smoothstep(dash,dash+.009,p.y)));
  vec2 head=p-vec2((fract(time*.08+.32)-.5)*aspect,.30);
  c+=shelter.z*vec3(2.4,2.05,1.52)*exp(-length(vec2(abs(head.x)-.042,head.y)*vec2(.82,1.65))*49.);
  c+=shelter.z*(vec3(.95,.025,.009)*exp(-abs(p.y-dash)*320.)
    +vec3(2.,.035,.012)*exp(-length((p-vec2((.5-fract(time*.10+.74))*aspect,.37))*vec2(12.,84.))));
  float sill=.155+.028*uv.x;
  c=mix(c,vec3(.065,.024,.016)+vec3(.39,.13,.045)*exp(-abs(p.y-sill)*110.),shelter.y*(1.-smoothstep(sill,sill+.012,p.y)));
  c+=shelter.y*vec3(.40,.10,.018)*exp(-length((uv-vec2(.98,.68))*vec2(5.,3.)));
  float canvasFold=exp(-abs(p.y-.87+.55*abs(p.x+.09))*20.);
  float treeX=p.x*6.+.75*noise(vec2(p.x*4.,1.));
  float tree=.22+.26*hash(vec2(floor(treeX),3.))-.54*abs(fract(treeX)-.5)+.019*sin(104.*p.y+floor(treeX)*2.);
  vec3 fabric=mix(vec3(.45,.095,.044),vec3(1.55,.68,.31),weather+.21*shaft);
  fabric*=mix(.16,1.,smoothstep(tree-.014,tree+.016,p.y))*(1.-.52*canvasFold);
  c=mix(c,fabric,shelter.w);
  c+=strike*vec3(.8,.87,1.1)*(.10+.46*uv.y+.18*cloudBank);
  if(hasBolt && uv.y>.46 && uv.y<.98){
    float t=(uv.y-.46)/.52*16.;
    int i=min(15,int(t));
    float light=channel(t,boltX[i],boltX[i+1],mix(.16,1.,smoothstep(0.,15.,t)));
    float a=float(forkRowA)-t, b=float(forkRowB)-t;
    if(a>=0. && a<4.) {
      int k=int(a);
      light+=channel(a,forkA[k],forkA[k+1],.46*(1.-a*.25));
    }
    if(b>=0. && b<4.) {
      int k=int(b);
      light+=channel(b,forkB[k],forkB[k+1],.38*(1.-b*.25));
    }
    c+=strike*vec3(.77,.85,1.)*min(2.68,light)*smoothstep(.46,.49,uv.y);
  }
  // Reserve two stops of highlight headroom in the RGBA8 mip chain.
  color=vec4(c*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
