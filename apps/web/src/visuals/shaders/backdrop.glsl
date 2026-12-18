#version 300 es // Sky, environment silhouettes, defocused lights and shelter views behind the glass.
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 zenith, horizon;
uniform vec4 shelter;
uniform bool hasBolt;
uniform float boltX[17],forkA[5],forkB[5],foliage,city;
uniform int forkRowA,forkRowB;
uniform float time, aspect, variant, day, evening, cloud, strike, storm, forest, meadow;
#ifdef LITE
#define OCT 3
#define LAYERS 3
#define LEAVES 3
#else
#define OCT 5
#define LAYERS 4
#define LEAVES 6
#endif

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
float fbm(vec2 p) {
  float v=0., a=.5;
  for(int i=0;i<OCT;i++) { v+=a*noise(p); p=mat2(.8,.6,-.6,.8)*p*2.03+vec2(17.1,3.7); a*=.5; }
  return v;
}
vec3 lampTint(float n) {
  if(n<.37) return vec3(1.,.42,.12);
  if(n<.56) return vec3(.42,.78,1.);
  if(n<.75) return vec3(.98,.80,.52);
  if(n<.88) return vec3(1.,.16,.08);
  return n<.96 ? vec3(.20,.85,.62) : vec3(.93,.28,.55);
}
float channel(float row,float a,float b,float gain) {
  float slope=(b-a)*aspect*16./.52;
  float dist=abs(uv.x-mix(a,b,fract(row)))*aspect*inversesqrt(1.+slope*slope);
  return gain*(1.9*exp(-dist*1100.)+.47*exp(-dist*145.)+.12*exp(-dist*30.));
}
// Defocused point lights: power-law radii, clustered placement and depth-layer drift.
// `lamps` picks coloured street lamps (1) or pale daylight glints (0).
vec3 bokeh(vec2 p, float line, float spread, float lamps, float seed, float amount) {
  vec3 sum=vec3(0.);
  for(int i=0;i<LAYERS;i++) {
    float layer=float(i);
    float g=vec4(52.,23.,10.,4.6)[i];
    vec2 drift=vec2(time*(.0012+.0034*layer),0.);
    vec2 q=(p+drift)*g;
    vec2 cell=floor(q), o=step(.5,fract(q))-1.;
    for(int k=0;k<4;k++) {
      vec2 id=cell+o+vec2(float(k&1),float(k>>1));
      vec2 s=id+vec2(layer*31.7+seed,layer*7.3+seed*.37);
      float h1=hash(s), h2=hash(s+4.8), h3=hash(s+8.3), h4=hash(s+2.1), h5=hash(s+6.6);
      vec2 center=id+.15+.7*vec2(h1,h2);
      vec2 world=center/g-drift;
      float band=exp(-pow((world.y-line-(.02+.05*layer)*spread)/((.05+.11*layer)*spread),2.));
      float clump=smoothstep(.32,.82,noise(vec2(world.x*(3.1+layer),layer*5.+seed)));
      if(h3>band*clump*amount*vec4(.55,.7,.6,.42)[i]) continue;
      float r=mix(.08,.46,pow(h4,5.));
      vec2 d=q-center;
      float dist=length(d)/r;
      if(dist>1.2) continue;
      float poly=1.;
      if(i==LAYERS-1 && r>.36) {
        float seg=.8976, a=atan(d.y,d.x)+h5*6.283;
        poly=mix(1.,cos(seg*.5)/cos(mod(a,seg)-seg*.5),.5);
      }
      float nd=dist/poly;
      float edge=.07+.05*layer;
      vec3 disc=1.-smoothstep(vec3(1.-edge),vec3(1.),nd*vec3(.975,1.,1.03));
      disc*=.55+.55*smoothstep(.5,.96,nd)+.08*(noise(d*2.6/r+h1*40.)-.5);
      vec3 tint=mix(mix(vec3(1.,.9,.74),vec3(.82,.9,1.),step(.62,h1)),lampTint(h1),lamps);
      float power=(.22+1.7*h5*h5)*(.9+.1*sin((.15+.3*h2)*time+h2*31.));
      power*=mix(1.,.45,smoothstep(.15,.47,r))*vec4(.6,.8,.85,.6)[i];
      sum+=tint*power*disc;
    }
  }
  return sum;
}
float conifers(vec2 p, float base, float spacing, float height, float seed, float soft) {
  float x=p.x/spacing+seed*13.;
  float i0=floor(x), m=1.-smoothstep(base-soft,base+soft,p.y);
  for(int k=-1;k<=1;k++) {
    float id=i0+float(k);
    float r1=hash(vec2(id,seed)), r2=hash(vec2(id,seed+3.)), r3=hash(vec2(id,seed+5.));
    if(r3<.18) continue;
    float th=height*(.45+.9*r2*r2);
    float y=(p.y-base-.04*(r1-.5)*height)/th;
    if(y>1.) continue;
    float tier=1.-fract(y*(5.+5.*r2)+r1);
    float w=th*(.17+.07*r1)*pow(1.-y,.9)*(.62+.48*tier*tier)+.006*(noise(vec2(p.y*140.,id))-.5);
    float dx=abs((x-id-.5-.8*(r1-.5))*spacing);
    m=max(m,(1.-smoothstep(w-soft,w+soft,dx))*step(-.3,y));
  }
  return m;
}
vec3 forestView(vec2 p, float hw) {
  vec2 sun=vec2(-.5*hw,1.04);
  float toSun=length((p-sun)*vec2(1.,1.25));
  vec3 haze=mix(vec3(.42,.56,.44),vec3(1.5,1.22,.76),exp(-toSun*2.));
  vec3 c=mix(haze,vec3(.3,.42,.42),smoothstep(.55,1.,p.y)*.5);
  float ang=atan(p.x-sun.x,sun.y-p.y);
  float rays=smoothstep(.3,.95,noise(vec2(ang*4.5+.6,time*.03)))*(.55+.45*noise(vec2(ang*11.,1.)));
  float shafts=rays*exp(-toSun*.9)*smoothstep(-.3,.25,ang)*smoothstep(.1,.5,toSun);
  float ghost=conifers(p,.53,.03,.13,9.3+variant,.006);
  c=mix(c,mix(haze,vec3(.3,.42,.38),.28),ghost);
  float far=conifers(p,.45,.05,.22,1.7+variant,.004);
  c=mix(c,mix(haze,vec3(.16,.3,.22),.5),far);
  c=mix(c,haze*.95,(1.-smoothstep(.34,.52,p.y))*.5);
  c+=vec3(1.,.85,.55)*shafts*.5;
  float mid=conifers(p,.3,.09,.42,4.1+variant,.005);
  c=mix(c,vec3(.035,.085,.05)+.05*haze,mid);
  float floorMist=(1.-smoothstep(.08,.34,p.y));
  c=mix(c,haze*.7,floorMist*.55);
  c+=vec3(1.,.82,.52)*shafts*.4*(1.-mid*.5);
  c+=bokeh(p,.4,1.6,0.,11.,1.)*.5*(.2+shafts*1.8);
  float nearW=.1*hw+.025;
  float bandL=1.-fract(p.y*6.+.3), bandR=1.-fract(p.y*5.+.7);
  float trunkL=abs(p.x+hw*.97)-nearW*(1.15-p.y)*(.6+.5*bandL*bandL);
  float trunkR=abs(p.x-hw*1.04)-nearW*.9*(1.25-p.y)*(.6+.5*bandR*bandR);
  float near=1.-smoothstep(-.012,.012,min(trunkL,trunkR));
  float ferns=.07+.05*fbm(vec2(p.x*7.,1.))+.03*noise(vec2(p.x*40.,3.));
  float under=1.-smoothstep(ferns-.02,ferns+.03,p.y);
  c=mix(c,mix(vec3(.02,.045,.025),haze*.35,.35*smoothstep(0.,ferns,p.y)),under);
  c=mix(c,vec3(.008,.018,.012)+.04*vec3(.9,.7,.4)*shafts,near);
  return c;
}
vec3 meadowView(vec2 p, float hw) {
  float line=.35;
  vec3 c=mix(vec3(.84,.86,.84),vec3(.42,.48,.55),smoothstep(line,1.05,p.y));
  float billows=fbm(p*vec2(1.3,3.2)+vec2(time*.003,0.));
  c*=.72+.4*smoothstep(.25,.75,billows);
  float ridge=line+.03+.035*fbm(vec2(p.x*5.+variant*9.,1.));
  vec3 aerial=mix(c,vec3(.36,.46,.42),.45);
  c=mix(c,aerial,1.-smoothstep(ridge-.004,ridge+.004,p.y));
  float wood=line+.012+.05*fbm(vec2(p.x*9.+3.,5.))*smoothstep(.1,.5,noise(vec2(p.x*2.2+variant*4.,8.)));
  c=mix(c,mix(aerial,vec3(.08,.15,.09),.7),1.-smoothstep(wood-.003,wood+.003,p.y));
  float rowX=p.x/(.05+.02*hw);
  float rowMask=smoothstep(-.1,.3,p.x/hw-.05);
  float crowns=line+(.05+.05*fbm(vec2(rowX*.8,2.)))*rowMask*(.4+.6*smoothstep(.2,1.,p.x/hw));
  c=mix(c,mix(aerial,vec3(.07,.13,.08),.6+.2*rowMask),(1.-smoothstep(crowns-.004,crowns+.004,p.y))*step(.01,rowMask));
  for(int j=0;j<2;j++) {
    float fj=float(j);
    vec2 at=vec2((j==0 ? .3 : -.2)*hw,line+.085-.025*fj);
    vec2 d=(p-at)*vec2(1.,1.2);
    float crown=length(d)-(.08-.03*fj)-.05*(fbm(d*11.+fj*3.)-.45);
    crown=min(crown,length(d-vec2(.05,-.02))-.045-.03*fbm(d*15.));
    float trunk=step(abs(p.x-at.x),.004)*step(line-.01,p.y)*step(p.y,at.y);
    float tree=max(1.-smoothstep(-.004,.004,crown),trunk);
    c=mix(c,mix(vec3(.1,.17,.1),aerial,.25+.15*fj),tree);
  }
  float field=1.-smoothstep(line-.003,line+.003,p.y);
  vec3 grass=mix(vec3(.06,.15,.04),vec3(.52,.64,.34),pow(smoothstep(0.,line,p.y),.8));
  grass*=.9+.14*noise(vec2(p.x*3.,p.y*50.))+.08*noise(p*vec2(30.,80.));
  float depth=max(line-p.y,0.);
  float pathX=-hw*(.05+.5*depth/line)+1.1*depth*depth/line-.03*sin(depth*14.);
  float pathW=.003+.22*pow(depth,1.25);
  float path=(1.-smoothstep(pathW*.7,pathW,abs(p.x-pathX)))*field;
  vec3 gravel=mix(vec3(.28,.3,.29),vec3(.58,.6,.6),.4+.6*noise(vec2(p.x*20.,p.y*80.))*smoothstep(0.,line,p.y))*mix(.6,1.,smoothstep(0.,line,p.y));
  grass=mix(grass,gravel,path);
  c=mix(c,grass,field);
  c=mix(c,vec3(.86,.88,.84),exp(-abs(p.y-line-.01)*22.)*.4);
  vec2 corner=(uv-vec2(0.,1.))*vec2(aspect,1.);
  float leaves=0., lit=0.;
  float scale=mix(.8,1.,smoothstep(.5,1.4,aspect));
  for(int k=0;k<LEAVES;k++) {
    float fk=float(k), r=hash(vec2(fk,5.3));
    float a=3.45+fk*.29+.2*r;
    vec2 dir=vec2(-cos(a),sin(a));
    float len=(.3+.14*r)*scale;
    vec2 d=corner-dir*(len*.42+.035*fk);
    vec2 l=vec2(dot(d,dir),dot(d,vec2(-dir.y,dir.x)));
    float half_=len*.5;
    float leaf=length(vec2(l.x/half_,l.y/(len*.3)))-1.+.25*abs(l.x)/half_*smoothstep(0.,1.,l.x/half_);
    float m=1.-smoothstep(-.35,.12,leaf);
    lit=mix(lit,(.35+.65*r)*(1.-smoothstep(0.,1.,abs(l.y)/(len*.3)))*(.7+.3*noise(l*40.)),m);
    leaves=max(leaves,m);
  }
  vec2 low=(uv-vec2(1.,0.))*vec2(aspect,1.);
  float bush=length((low-vec2(-.02,-.04))*vec2(1.,1.3))-.21*scale-.06*fbm(low*9.);
  float b2=1.-smoothstep(-.05,.05,bush);
  lit=mix(lit,.25*noise(low*20.),b2*(1.-leaves));
  leaves=max(leaves,b2);
  vec3 leafCol=mix(vec3(.015,.045,.012),vec3(.3,.5,.1),lit*lit*1.3);
  c=mix(c,leafCol,leaves*.96);
  c+=bokeh(p,.82,1.,0.,23.,1.)*.4*smoothstep(.5,.95,uv.y)*(1.-smoothstep(.05,.6,uv.x));
  return c;
}
vec3 stormCloud(vec2 p, float lightning) {
  float d=fbm(p*vec2(2.1,3.4)+vec2(time*.006,0.));
  float d2=fbm(p*vec2(5.,7.)-vec2(time*.004,0.));
  vec3 c=mix(vec3(.025,.032,.05),vec3(.17,.19,.24),smoothstep(.35,.8,d*.75+d2*.35));
  c+=lightning*vec3(.72,.8,1.)*(pow(smoothstep(.35,.85,d),1.6)*1.4+.08);
  return c;
}
vec3 stormView(vec2 p, float hw) {
  float line=.2;
  vec3 c=mix(vec3(.2,.18,.19),vec3(.045,.055,.08),smoothstep(line,.8,p.y));
  c+=vec3(.95,.55,.32)*exp(-(p.y-line)*10.)*(.3+.45*(1.-smoothstep(-.8,.2,p.x/hw)));
  float deck=fbm(p*vec2(1.6,5.)+vec2(time*.004,2.));
  c*=.75+.4*deck;
  float sc=mix(.6,1.,smoothstep(.2,.8,hw));
  float x0=-.18*hw;
  float dx=p.x-x0-.04*(p.y-line);
  float t=smoothstep(mix(.7,.56,smoothstep(.2,.8,hw)),.84,p.y);
  float waist=(.2-.08*sin(3.1416*clamp((p.y-line)/.42,0.,1.)))*sc;
  float w=mix(waist,(dx<0. ? .6 : 1.08)*hw,pow(t,dx<0. ? 1.8 : 1.4));
  float top=.86+.025*exp(-pow(dx/(.12*sc),2.))+.012*dx/hw;
  float sdf=max(abs(dx)-w,max(line+.045-p.y,p.y-top));
  vec2 q=p-vec2(x0,0.);
  float lumpy=fbm(q*vec2(10.,8.)+vec2(0.,time*.008));
  sdf+=(.05+.04*sc)*(lumpy-.5)*(1.-.6*t)-.03*sc*(1.-abs(2.*noise(q*vec2(26.,20.))-1.))*(1.-t);
  float mass=1.-smoothstep(-.01,.01,sdf);
  float inner=fbm(q*vec2(6.,7.)+3.);
  vec3 body=mix(vec3(.05,.055,.075),vec3(.24,.24,.27),inner*smoothstep(line,.66,p.y));
  float lit=(1.-smoothstep(-.2,.02,q.x+.05*(lumpy-.5)))*smoothstep(.25,.75,p.y)*.6+smoothstep(.8,.87,p.y)*.35;
  body+=vec3(.82,.52,.38)*lit*(.3+.5*inner)*(1.-smoothstep(-.06,0.,sdf+.02));
  body*=.75+.25*smoothstep(-.1,-.01,sdf);
#ifndef LITE
  vec2 bq=q*vec2(13.,10.)+5.;
  float relief=fbm(bq)-fbm(bq+vec2(.16,-.1));
  body+=vec3(.75,.55,.45)*clamp(relief*4.,0.,1.)*.25*smoothstep(line+.05,.5,p.y)*(1.-.5*t);
  body*=1.-.2*clamp(-relief*4.,0.,1.);
#endif
  vec2 core=q-vec2(.02*sin(time*.37),.45+.07*sin(time*.23));
  float glow=exp(-length(core*vec2(4.,3.)))*smoothstep(.3,.8,inner);
  body+=vec3(.6,.68,1.)*glow*(strike*1.8+.06*smoothstep(.6,1.,noise(vec2(time*.5,7.))));
  c=mix(c,body,mass);
  float curtain=(1.-smoothstep(.0,.06,abs(q.x+.1*(p.y-line))-.2*sc))*step(line,p.y)*(1.-smoothstep(.25,.3,p.y));
  float streaks=noise(vec2((q.x+(p.y-line)*.3)*55.,p.y*3.));
  c=mix(c,vec3(.1,.11,.14),curtain*(.4+.45*streaks));
  float edge=line+.006*noise(vec2(p.x*60.,1.))+.012*noise(vec2(p.x*9.,4.));
  vec3 ground=mix(vec3(.008,.01,.012),c*.3,smoothstep(line-.1,line,p.y)*.6);
  c=mix(ground,c,smoothstep(edge-.002,edge+.002,p.y));
  c+=bokeh(p*2.4,(line-.005)*2.4,.25,.25,37.,1.)*.7*(1.-smoothstep(line,line+.02,p.y));
  return c;
}
vec3 windowView(vec2 p, float hw) {
  float line=.34;
  vec3 c=stormCloud(p,strike)+vec3(.3,.17,.11)*exp(-(p.y-line)*6.)*.55;
  float hills=line+.03+.03*fbm(vec2(p.x*3.,8.));
  c=mix(mix(vec3(.06,.07,.09),c,.25),c,smoothstep(hills-.003,hills+.003,p.y));
  c=mix(c,vec3(.17,.18,.22),exp(-abs(p.y-line-.02)*16.)*.6);
  float sp=.16, x=p.x/sp+variant*5.;
  x+=.35*sin(floor(x)*2.7);
  float f=fract(x), id=floor(x), h=hash(vec2(id,2.));
  float roof=.25+.05*h+.06*(1.-abs(f-.5)*2.)*step(.35,h);
  roof=max(roof,(step(abs(f-.3),.05)*step(.6,h))*(.33+.03*h));
  float trees=.27+.12*fbm(vec2(p.x*7.,3.))-.08*abs(sin(p.x*4.+1.));
  float house=1.-smoothstep(roof-.002,roof+.002,p.y);
  float tree=1.-smoothstep(trees-.004,trees+.004,p.y);
  vec2 oak=(p-vec2(-.62*hw,.36))*vec2(1.,.9);
  tree=max(tree,1.-smoothstep(-.006,.006,length(oak)-.13*mix(.7,1.,hw/.8)-.06*(fbm(oak*9.)-.5)));
  tree=max(tree,step(abs(p.x+.62*hw),.008)*step(p.y,.3));
  vec3 sil=vec3(.012,.015,.022);
  c=mix(c,vec3(.03,.035,.045)+.12*c,tree);
  c=mix(c,sil,house);
  vec2 wg=vec2(x*5.,p.y*60.), wc=floor(wg);
  float lit=step(.93,hash(wc+id))*step(p.y,roof-.02)*step(.13,p.y);
  c+=vec3(1.,.62,.3)*lit*(1.-smoothstep(.15,.35,abs(fract(wg.x)-.5)))*(1.-smoothstep(.1,.3,abs(fract(wg.y)-.5)))*house*.9;
  c+=bokeh(p,.2,.6,.3,51.,1.)*.4;
  return c;
}
void main() {
  float comp=max(max(storm,forest),max(meadow,shelter.y));
  vec2 p0=vec2((uv.x-.5)*aspect,uv.y);
  vec2 p=p0+vec2((variant-.5)*.8,(variant-.5)*.34*(1.-comp));
  float hw=min(aspect*.5,.8);
  vec2 sky=p+vec2(.12*sin(5.*p.y),.046*sin(5.*p.x+2.7*p.y)+.018*sin(12.*p.x));
  float weather=.62*noise(sky*vec2(3.2,9.)+vec2(.004*time,8.))
                +.27*noise(sky*vec2(7.,23.))+.11*noise(sky*vec2(18.,49.));
  float skyMix=smoothstep(.32,1.,p.y+.13*(weather-.5));
  vec3 c=mix(horizon,zenith,skyMix);
  float dusk=clamp((horizon.r-horizon.b)*2.,0.,1.);
  vec2 sun=p-vec2(-.14,.42);
  float shaft=exp(-length(sun*vec2(2.4,6.)));
  float cloudBank=smoothstep(.35,.66,weather+.14*sin(8.*p.y+2.*p.x));
  if(comp<.999) {
    c*=mix(.36,1.12,cloudBank)*(1.-.32*cloud);
    c+=vec3(.95,1.,1.02)*day*exp(-length((p-vec2(-.18*aspect,.63))*vec2(2.4,3.8))*1.8);
    c+=vec3(.3,.34,.3)*day*smoothstep(.50,.81,weather)*smoothstep(.24,.74,p.y);
    c+=mix(vec3(.12,.18,.22),vec3(1.1,.45,.16),dusk)*shaft;
    c+=dusk*vec3(.3,.08,.12)*exp(-abs(p.y-.58+weather*.045)*8.);
    float veil=smoothstep(.35,.68,weather+.13*sin(9.*p.y+2.4*p.x));
    c*=mix(.48,1.18,veil);
    c+=mix(vec3(.04,.09,.13),vec3(.7,.2,.12),dusk)*exp(-abs(p.y-.52)*7.)*(.25+veil);
    vec3 sunset=mix(vec3(1.2,.36,.1),vec3(.5,.1,.2),smoothstep(.42,.70,p.y));
    sunset=mix(sunset,vec3(.075,.05,.2),smoothstep(.62,.95,p.y));
    vec3 sunrise=mix(vec3(.99,.56,.42),vec3(.13,.24,.42),smoothstep(.43,.88,p.y));
    vec3 twilightSky=mix(sunrise,sunset,smoothstep(-1.,1.,evening));
    twilightSky*=mix(.45,1.08,veil);
    twilightSky+=vec3(2.,.95,.45)*exp(-length((p-vec2(-.15*aspect,.52))*vec2(12.,17.)))*(.3+veil);
    twilightSky=mix(vec3(dot(twilightSky,vec3(.21,.72,.07))),twilightSky,.32);
    c=mix(c,twilightSky,abs(evening)*.92);
    float woods=max(foliage,day);
    float coast=noise(vec2(p.x*3.1+variant*7.,13.));
    float street=.21+.13*variant+woods*(.14*coast-.05);
    c=mix(c,c*vec3(.8,1.,.9),foliage);
    for(int j=0;j<2;j++) {
      float layer=float(j), grid=18.-8.*layer;
      float block=floor(p.x*grid);
      float skyline=.36+.045*layer+.075*hash(vec2(block,layer+floor(variant*5.)+71.))
                   +.085*abs(p.x)+.046*sin(p.x*4.+layer);
      skyline=mix(skyline,.36+.13*noise(vec2(p.x*10.,layer))+.06*noise(vec2(p.x*29.,layer))+.024*noise(vec2(p.x*84.,layer))+.06*weather+.15*foliage*sin(p.x*3.+variant*12.),woods);
      float crowns=noise(vec2(p.x*(34.+18.*layer),variant*19.+layer));
      skyline+=woods*(.035*(crowns-.5)+.095*(1.-layer));
      vec3 facade=mix(vec3(.012,.018,.03),vec3(.03,.075,.045)*(1.+1.3*weather),woods)
                  +.07*horizon*(1.-layer);
      float canopy=noise(vec2(p.x*28.,p.y*14.)+variant*21.);
      facade+=woods*(1.-layer)*mix(.07,.18,canopy)*horizon;
      facade*=mix(1.,.70+.68*canopy,woods);
      c=mix(c,facade,1.-smoothstep(skyline-.004,skyline+.004,p.y));
    }
    // Receding windows establish scale behind the out-of-focus foreground lamps.
    vec2 windowGrid=p*vec2(94.,105.);
    float pane=hash(floor(windowGrid)+16.);
    float facadeMask=1.-smoothstep(.38,.47+.10*abs(p.x),p.y);
    vec2 windowD=abs(fract(windowGrid)-.5);
    c+=mix(vec3(.91,.46,.16),vec3(.4,.6,.72),pane)
       *step(.77,pane)*(1.-smoothstep(.09,.30,windowD.x))*(1.-smoothstep(.06,.22,windowD.y))
       *facadeMask*(1.-woods)*.65;
    vec3 water=mix(vec3(.006,.012,.018)+day*vec3(.08,.11,.1),horizon*(.16+.14*day),clamp(p.y/street,0.,1.));
    water+=woods*horizon*(.03+.1*coast)*noise(vec2(p.x*6.,p.y*96.));
    float below=1.-smoothstep(street-.012,street+.008,p.y);
    c=mix(c,water,below);
    float lampPower=(1.-day)*(1.-.85*foliage)*mix(.3,1.1,city)*(1.-.5*cloud);
    c+=vec3(1.,.55,.25)*lampPower*.12*exp(-abs(p.y-street)*30.)*city;
    c+=bokeh(p,street,1.,mix(.35,1.,city)*(1.-woods*.7),floor(variant*37.),mix(1.,1.9,city))*lampPower*(1.-below*.6);
    if(below>.01) {
      float ripples=noise(vec2(p.x*45.,p.y*165.));
      vec2 m=vec2(p.x+(ripples-.5)*.012,street+(street-p.y)*.3);
      c+=bokeh(m,street,1.,mix(.35,1.,city)*(1.-woods*.7),floor(variant*37.),mix(1.,1.9,city))*lampPower*below*(.25+.35*ripples)*(1.-smoothstep(.0,street,street-p.y)*.6);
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
    vec3 sodium=vec3(1.,.5,.18);
    c+=sodium*(1.-woods)*(.5*exp(-length(ld*vec2(5.,3.))*2.)
         +1.5*exp(-lampDisc*62.)+2.2*(1.-smoothstep(.010,.015,lampDisc)));
    float streetGlint=exp(-abs(ld.x+.02*sin(p.y*134.))/(.027+.045*max(0.,1.-p.y/street)));
    c+=sodium*(1.-woods)*streetGlint*(1.-smoothstep(.02,street,p.y))*(.2+.65*weather);
  }
  if(forest>.001) c=mix(c,forestView(p0,hw),forest);
  if(meadow>.001) c=mix(c,meadowView(p0,hw),meadow);
  if(storm>.001) c=mix(c,stormView(p0,hw),storm);
  if(shelter.y>.001) c=mix(c,windowView(p0,hw),shelter.y);
  c*=1.-shelter.x*.48*smoothstep(.82,.99,p.y);
  float road=1.-smoothstep(.20,.35,p.y);
  c=mix(c,c*vec3(.38,.45,.56)+vec3(.004,.006,.013),shelter.z*(.25+.70*road));
  float dash=.17+.060*pow(2.*abs(uv.x-.5),2.);
  c=mix(c,vec3(.010,.019,.027),shelter.z*(1.-smoothstep(dash,dash+.009,p.y)));
  vec2 head=p-vec2((fract(time*.08+.32)-.5)*aspect,.30);
  c+=shelter.z*vec3(2.4,2.05,1.52)*exp(-length(vec2(abs(head.x)-.042,head.y)*vec2(.82,1.65))*49.);
  c+=shelter.z*(vec3(.95,.025,.009)*exp(-abs(p.y-dash)*320.)
    +vec3(2.,.035,.012)*exp(-length((p-vec2((.5-fract(time*.10+.74))*aspect,.37))*vec2(12.,84.))));
  float canvasFold=exp(-abs(p.y-.87+.55*abs(p.x+.09))*20.);
  float treeX=p.x*6.+.75*noise(vec2(p.x*4.,1.));
  float tree=.22+.26*hash(vec2(floor(treeX),3.))-.54*abs(fract(treeX)-.5)+.019*sin(104.*p.y+floor(treeX)*2.);
  vec3 fabric=mix(vec3(.22,.11,.07),vec3(1.,.7,.48),weather+.21*shaft);
  fabric*=mix(.16,1.,smoothstep(tree-.014,tree+.016,p.y))*(1.-.52*canvasFold);
  c=mix(c,fabric,shelter.w);
  float framed=max(storm,shelter.y);
  c+=strike*vec3(.8,.87,1.1)*(.10+.46*uv.y+.18*cloudBank)*(1.-.75*framed);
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
    c+=strike*vec3(.77,.85,1.)*min(2.68,light)*smoothstep(.46,.49,uv.y)*(1.-.6*storm);
  }
  // Reserve two stops of highlight headroom in the RGBA8 mip chain.
  color=vec4(c*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
