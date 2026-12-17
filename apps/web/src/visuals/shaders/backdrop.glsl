#version 300 es // Defocused street lights, wet pavement and layered evening sky.
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 zenith, horizon;
uniform vec4 shelter;
uniform float time, aspect, day, cloud, strike;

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
void main() {
  vec2 p=vec2((uv.x-.5)*aspect,uv.y);
  float weather=.62*noise(p*vec2(3.2,9.)+vec2(.004*time,8.))
                +.27*noise(p*vec2(7.,23.))+.11*noise(p*vec2(18.,49.));
  float skyMix=smoothstep(.32,1.,p.y+.13*(weather-.5));
  vec3 c=mix(horizon,zenith,skyMix);
  float dusk=clamp((horizon.r-horizon.b)*2.,0.,1.);
  vec2 sun=p-vec2(-.14,.42);
  float shaft=exp(-length(sun*vec2(2.4,6.)));
  float cloudBank=smoothstep(.35,.66,weather+.14*sin(8.*p.y+2.*p.x));
  c*=mix(.36,1.12,cloudBank)*(1.-.32*cloud);
  c+=vec3(.89,.82,.52)*day*exp(-length((p-vec2(-.18*aspect,.63))*vec2(2.4,3.8))*1.8);
  c+=vec3(.39,.46,.29)*day*smoothstep(.50,.81,weather)*smoothstep(.24,.74,p.y);
  c+=mix(vec3(.12,.25,.32),vec3(1.45,.49,.11),dusk)*shaft;
  c+=dusk*vec3(.39,.075,.16)*exp(-abs(p.y-.58+weather*.045)*8.);
  float street=.27;
  for(int j=0;j<2;j++) {
    float layer=float(j), grid=18.-8.*layer;
    float block=floor(p.x*grid);
    float skyline=.36+.045*layer+.075*hash(vec2(block,layer+71.))
                 +.085*abs(p.x)+.046*sin(p.x*4.+layer);
    skyline=mix(skyline,.36+.13*noise(vec2(p.x*10.,layer))+.08*weather,day);
    vec3 facade=mix(vec3(.022,.038,.068),vec3(.035,.12,.064)*(1.+1.3*weather),day)
                +.1*horizon*(1.-layer);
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
     *facadeMask*(1.-day)*.65;
  if(p.y<street) c=mix(vec3(.016,.044,.061),horizon*.22,p.y/street);
  for(int i=0;i<4;i++) {
    float layer=float(i);
    float grid=vec4(38.,17.,7.,3.4)[i];
    float lane=p.x*grid+layer*.37;
    vec2 seed=vec2(floor(lane),layer+32.);
    float a=hash(seed), b=hash(seed+4.8), n=hash(seed+8.3);
    float cx=(floor(lane)+.27+.46*a-layer*.37)/grid;
    float rise=.036+b*.065+layer*(.018+.12*min(.9,abs(cx)));
    vec2 d=p-vec2(cx,street+rise);
    float radius=(.041+.15*b*b)/grid;
    radius*=1.+.46*day*layer;
    d.y-=day*(.10*layer*b+.055*sin(cx*8.));
    vec2 q=abs(d)/radius;
    float aperture=mix(length(q),max(q.y,dot(q,vec2(.866,.5))),.65);
    float disc=1.-smoothstep(.85,1.08,aperture);
    float ring=exp(-abs(aperture-.85)*9.);
    vec3 tint=mix(lampTint(n),mix(vec3(.28,.58,.23),vec3(1.,.95,.68),b),day);
    float power=(.38+2.25*a*a)*(.96+.04*sin(.5*time+b*31.));
    float glow=exp(-aperture*1.35);
    float ripples=noise(vec2(p.x*45.,p.y*165.));
    float reflectedX=d.x+(ripples-.5)*(.005+.022*layer);
    float reflectedY=p.y-(street-rise*.45);
    float streak=exp(-abs(reflectedX)/(radius*(.54+.68*ripples)))
                *exp(-abs(reflectedY)/(.043+.046*layer))*(.25+.75*ripples);
    float bank=street+.014*sin(p.x*12.);
    c+=tint*power*.20*exp(-abs(p.y-bank)*32.-abs(d.x)/(radius+.012));
    c+=tint*power*(disc*.66+ring*.18+glow*.52+streak*(1.-smoothstep(street-.025,street+.008,p.y)));
  }
  // A near streetlamp anchors the perspective and casts a broken reflection.
  vec2 lamp=vec2(-.29*aspect,.67);
  vec2 ld=p-lamp;
  float pole=exp(-abs(ld.x+.072-.014*(p.y-lamp.y))*420.)
             *smoothstep(.18,.22,p.y)*(1.-smoothstep(.66,.68,p.y));
  float arm=exp(-abs(ld.y+.045*pow(clamp(-ld.x/.08,0.,1.),2.))*300.)
            *smoothstep(-.08,-.067,ld.x)*(1.-smoothstep(0.,.01,ld.x));
  c*=1.-.52*max(pole,arm)*(1.-day);
  float lampDisc=length(ld*vec2(1.,1.24));
  float housing=length((ld-vec2(0.,.013))*vec2(.74,2.6));
  c*=1.-.78*(1.-day)*(1.-smoothstep(.017,.023,housing));
  vec3 sodium=vec3(1.,.46,.125);
  c+=sodium*(1.-day)*(.54*exp(-length(ld*vec2(5.,3.))*2.)
       +1.65*exp(-lampDisc*62.)+2.4*(1.-smoothstep(.010,.015,lampDisc)));
  float streetGlint=exp(-abs(ld.x+.02*sin(p.y*134.))/(.027+.045*max(0.,1.-p.y/street)));
  c+=sodium*(1.-day)*streetGlint*(1.-smoothstep(.02,street,p.y))*(.2+.65*weather);
  float edge=min((.5-abs(uv.x-.5))*aspect,min(p.y,1.-p.y));
  float frame=min(edge,abs(uv.x-.83)*aspect+.001);
  c=mix(c,c*vec3(1.12,.96,.83)*smoothstep(.006,.018,frame),shelter.y);
  c*=1.-shelter.x*.48*smoothstep(.82,.99,p.y);
  float dash=.105+.060*pow(2.*abs(uv.x-.5),2.);
  c=mix(c,vec3(.010,.019,.027),shelter.z*(1.-smoothstep(dash,dash+.009,p.y)));
  vec2 head=p-vec2((fract(time*.08+.32)-.5)*aspect,.30);
  c+=shelter.z*vec3(2.4,2.05,1.52)*exp(-length(vec2(abs(head.x)-.042,head.y)*vec2(.82,1.65))*49.);
  float canvasFold=exp(-abs(p.y-.87+.55*abs(p.x+.09))*20.);
  c=mix(c,c*vec3(.82,.61,.43)+vec3(.16,.075,.026)*(1.+weather)-.038*canvasFold,shelter.w);
  c+=strike*vec3(.8,.87,1.1)*(.35+p.y*.65);
  // Reserve two stops of highlight headroom in the RGBA8 mip chain.
  color=vec4(c*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
