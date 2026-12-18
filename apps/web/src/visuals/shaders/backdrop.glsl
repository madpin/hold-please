#version 300 es // Sky, environment silhouettes, defocused lights and shelter views behind the glass.
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 zenith, horizon;
uniform vec4 shelter;
uniform bool hasBolt;
uniform float boltX[17],forkA[5],forkB[5];
uniform int forkRowA,forkRowB;
uniform vec2 safe;
// Screen edges in frame units, for silhouettes that must hug the viewport.
float edgeL, edgeR;
uniform float time, aspect, variant, day, strike, storm, forest, meadow, roof, street;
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
// Bolt segment between grid rows; u is the across coordinate, sx its width and h the bolt height in frame units.
float channel(float row,float a,float b,float gain,float u,float sx,float h) {
  float slope=(b-a)*sx*16./h;
  float dist=abs(u-mix(a,b,fract(row)))*sx*inversesqrt(1.+slope*slope);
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
      if(i==LAYERS-1 && r>.42) {
        float seg=.8976, a=atan(d.y,d.x)+h5*6.283;
        poly=mix(1.,cos(seg*.5)/cos(mod(a,seg)-seg*.5),.2);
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
  vec3 haze=mix(vec3(.4,.53,.44),vec3(1.12,.98,.72),exp(-toSun*2.2));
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
  float trunkL=abs(p.x-edgeL*.97)-nearW*(1.15-p.y)*(.6+.5*bandL*bandL);
  float trunkR=abs(p.x-edgeR-.04*hw)-nearW*.9*(1.25-p.y)*(.6+.5*bandR*bandR);
  float near=(1.-smoothstep(-.03,.03,min(trunkL,trunkR)))*.92;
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
  float layers=fbm(vec2(p.x*.9+time*.002,p.y*9.));
  c*=.74+.3*smoothstep(.25,.75,billows)+.12*(layers-.5)*smoothstep(line,.7,p.y);
  c=mix(c,vec3(.6,.64,.68),.25*smoothstep(.55,.95,p.y)*(1.-billows));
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
float smin(float a,float b,float k) {
  float h=clamp(.5+.5*(b-a)/k,0.,1.);
  return mix(b,a,h)-k*h*(1.-h);
}
// Motivated light: hot core, scattering halo in wet air, wide atmospheric bloom.
float light(vec2 d,float s) {
  float r=length(d);
  return 3.2*(1.-smoothstep(s*.55,s,r))+.9*exp(-r/s*1.3)+.22*exp(-r/s*.28);
}
// Night storm deck: large billows whose upper edges catch lightning from within, undersides lit by town glow.
vec3 stormCloud(vec2 p, float lightning) {
  vec2 q=p*vec2(1.5,2.4)+vec2(time*.006,0.);
  float d=fbm(q), r=fbm(q+vec2(.05,.1));
  float relief=clamp((d-r)*5.,0.,1.)*smoothstep(.35,.65,d);
  vec3 c=mix(vec3(.018,.022,.034),vec3(.1,.105,.13),smoothstep(.35,.75,d));
  c+=vec3(.26,.28,.34)*relief*.5;
  c+=vec3(.5,.28,.14)*.25*clamp((r-d)*5.,0.,1.)*exp(-p.y*2.5);
  c+=lightning*vec3(.72,.8,1.)*(pow(smoothstep(.35,.85,d),1.4)*1.1+relief*1.6+.08);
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
  for(int k=0;k<7;k++) {
    float fk=float(k), z=1.+.5*fk;
    vec2 at=vec2((fk-3.)*.26*hw+.05*sin(fk*1.7),.2+.012*fk);
    c+=vec3(1.,.55,.22)*light(p-at,.004+.004/z)*.55;
  }
  c+=bokeh(p,.2,.6,.3,51.,1.)*.4;
  return c;
}
float mistBank(vec2 p,float y,float h) {
  return (1.-smoothstep(0.,h,abs(p.y-y)))*(.5+.5*fbm(vec2(p.x*2.2+time*.01,p.y*7.)));
}
vec3 skyDome(vec2 p,float line,float drift) {
  vec3 c=mix(horizon*1.2,zenith*.75,smoothstep(line,1.,p.y));
  return c*(.72+.45*smoothstep(.3,.8,fbm(p*vec2(2.6,6.)+vec2(time*drift,7.))));
}
// Wet-road reflection of a light at screen x: a vertical smear broken by ripples.
float smear(vec2 p,float x,float line,float w) {
  float z=line-p.y;
  if(z<=0.) return 0.;
  float rip=noise(vec2(p.x*70.,p.y*260.));
  return exp(-abs(p.x-x+(rip-.5)*.02*z)/(w+.05*z))*(.35+.65*rip)*smoothstep(0.,.015,z)*exp(-z*3.);
}
vec3 cityView(vec2 p,float hw) {
  float line=.34, lit=1.-.8*day;
  vec3 sodium=vec3(1.,.5,.18);
  vec3 c=skyDome(p,line,.004)+sodium*.3*exp(-(p.y-line)*6.)*lit;
  for(int j=0;j<2;j++) {
    float fj=float(j);
    float bx=p.x*mix(13.,7.,fj)+variant*9.+fj*4.3;
    float id=floor(bx), h=hash(vec2(id,fj+3.)), fx=fract(bx);
    float top=line+mix(.05,.11,fj)*(.4+1.3*h*h)+mix(.015,.04,fj)*step(.75,hash(vec2(id,7.)))*step(abs(fx-.5),.1);
    vec3 face=mix(c*.6+sodium*.06*lit,vec3(.004,.005,.008),.3+.65*fj);
    // Window cells stay several pixels wide at half resolution so they never alias into a lattice.
    vec2 w=vec2(fx*floor(3.+3.*h),(p.y-line)*mix(34.,22.,fj)), cell=floor(w);
    float hx=hash(vec2(id,fj+9.)), hy=hash(vec2(id,fj+11.));
    vec2 wf=abs(fract(w)-.5);
    float shape=(1.-smoothstep(.12+.2*hx,.2+.22*hx,wf.x))*(1.-smoothstep(.1+.2*hy,.18+.22*hy,wf.y));
    shape+=.18*exp(-length(wf)*6.);
    float on=step(mix(.55,.7,fj)+.15*hash(vec2(id,4.)),hash(cell+id*13.+fj));
    vec3 wc=mix(vec3(1.,.64,.3),vec3(.6,.78,1.),step(.8,hash(cell+id)));
    face+=wc*on*shape*mix(1.4,3.2,fj)*(.4+hash(cell.yx+id))*lit*step(line+.006,p.y)*step(p.y,top-.012);
    c=mix(c,face,1.-smoothstep(top-.002,top+.002,p.y));
    c+=sodium*.25*lit*exp(-abs(p.y-top)*120.)*step(p.y,top)*(1.-fj*.5);
  }
  vec3 road=vec3(.004,.006,.01)+(sodium*.22*lit+horizon*.25)*exp(-(line-p.y)*9.);
  float ripple=noise(vec2(p.x*50.,p.y*180.));
  road*=.7+.5*ripple;
  for(int k=0;k<3;k++) {
    float fk=float(k);
    vec3 nc=k==0 ? vec3(1.,.1,.4) : k==1 ? vec3(.12,.72,1.) : vec3(1.,.52,.1);
    vec2 at=vec2((fk-1.)*.62*hw+.06*(variant-.5),line+.07+.035*fk);
    vec2 sz=k==2 ? vec2(.03,.008) : vec2(.009,.03);
    vec2 d=p-at;
    float box=max(abs(d.x)-sz.x,abs(d.y)-sz.y);
    c+=nc*(1.6*exp(-abs(box)*500.)+.8*(1.-smoothstep(-.002,.002,box))+.45*exp(-length(d)*26.)+.12*exp(-length(d)*6.))*lit;
    road+=nc*smear(p,at.x,line,sz.x)*1.4*lit;
  }
  for(int k=0;k<8;k++) {
    float fk=float(k), side=k<4 ? -1. : 1., z=1.+1.7*mod(fk,4.);
    vec2 at=vec2(side*.42/z,line+.2/z);
    c+=sodium*light(p-at,.006+.012/z)*lit*.8;
    road+=sodium*smear(p,at.x,line,.004/z)*lit*1.1;
  }
  float z=max(line-p.y,0.);
  for(int k=0;k<4;k++) {
    float fk=float(k), s=vec4(-1.15,-.6,.5,1.05)[k];
    float trail=exp(-abs(p.x-s*z*1.5)/(.0015+.012*z))*(.65+.35*sin(log(z+.02)*11.-time*(s<0. ? 2.5 : -1.8)+fk*2.));
    road+=(s<0. ? vec3(2.2,2.,1.7) : vec3(2.2,.08,.04))*trail*smoothstep(0.,.03,z)*lit*.9;
  }
  c=mix(c,road,1.-smoothstep(line-.003,line+.002,p.y));
  c=mix(c,sodium*.18*lit+horizon*.45,mistBank(p,line+.015,.05)*.45);
  c+=bokeh(p,line+.02,1.2,1.,floor(variant*37.),1.6)*lit*.8;
  return c;
}
vec3 roofView(vec2 p,float hw) {
  vec2 moon=vec2(-.3*hw,.82);
  float md=length((p-moon)*vec2(1.,1.1));
  vec2 sp=p*vec2(1.6,3.4)+vec2(time*.005,1.);
  float w=fbm(sp), w2=fbm(sp+normalize(moon-p)*vec2(.05,.1));
  float dens=smoothstep(.4,.7,w);
  vec3 c=mix(vec3(.03,.045,.08),vec3(.01,.015,.03),smoothstep(.3,1.,p.y));
  c+=vec3(.22,.28,.4)*exp(-md*2.5)*(1.-.6*dens);
  c=mix(c,vec3(.015,.018,.028)+vec3(.1,.12,.17)*exp(-md*3.),dens*.85);
  // Silver lining: cloud edges facing the moon catch its light.
  c+=vec3(.7,.8,1.)*clamp((w-w2)*8.,0.,1.)*smoothstep(.25,.6,w)*exp(-md*2.)*1.5;
  c+=vec3(.9,.93,1.)*(3.*(1.-smoothstep(.02,.026,md))+.5*exp(-md*14.))*(1.-dens*.9);
#ifndef LITE
  float ang=atan(p.x-moon.x,moon.y-p.y);
  c+=vec3(.25,.3,.42)*smoothstep(.55,.9,noise(vec2(ang*7.,time*.02)))*exp(-md*1.8)*(1.-dens)*step(p.y,moon.y)*.35;
#endif
  float hills=.39+.04*fbm(vec2(p.x*2.5+variant*5.,2.));
  c=mix(c,vec3(.01,.013,.02)+c*.15,1.-smoothstep(hills-.004,hills+.004,p.y));
  c=mix(c,vec3(.05,.065,.1),mistBank(p,.39,.05)*.45);
  c+=bokeh(p*1.8,.37*1.8,.2,.9,61.,1.)*.45*smoothstep(.28,.36,p.y)*(1.-smoothstep(.37,.42,p.y));
  float s=mix(.62,1.,smoothstep(.2,.8,hw));
  vec2 g=(p-vec2(-.5*hw,.06))/s;
  float house=min(max(abs(g.x)-.11,g.y-.36),max(g.y-.47+abs(g.x)*.95,abs(g.x)-.13));
  vec2 win=vec2(-.03,.3);
  vec2 wd=g-win;
  vec3 warm=vec3(1.,.6,.28);
  float pane=max(abs(wd.x)-.024,abs(wd.y)-.03);
  float mullion=min(abs(wd.x),abs(wd.y))-.0025;
  vec3 wall=vec3(.006,.006,.009)+warm*.06*exp(-length(wd)*10.);
  wall=mix(wall,warm*(2.4-1.8*smoothstep(-.03,.03,wd.y))*step(0.,mullion),1.-smoothstep(-.002,.002,pane));
  c=mix(c,wall,1.-smoothstep(-.002,.002,house));
  c+=warm*(.35*exp(-length(wd)*18.)+.08*exp(-length(wd)*4.));
  float ridge=.3+.05*p.x/max(hw,.3)+.003*sin(p.x*3.);
  float below=ridge-p.y;
  float u=(p.x+.6*below)/(below+.1)*14.;
  // Fade the corrugation where it gets finer than a few pixels, or it beats into moire.
  float corr=mix(.5,.5+.5*cos(u*6.283),1.-smoothstep(.04,.18,fwidth(u)));
  vec3 tin=vec3(.005,.006,.009)+vec3(.018,.022,.03)*corr;
  tin+=vec3(.5,.6,.8)*pow(corr,8.)*exp(-below*5.)*.4*(1.-.5*dens);
  tin+=warm*pow(corr,4.)*exp(-abs(p.x-(-.5*hw+win.x*s))*20.)*exp(-below*2.5)*.9;
  c=mix(c,tin,smoothstep(-.002,.002,below));
  c+=vec3(.5,.6,.8)*exp(-abs(below)*260.)*.5;
  float cx=.4*hw, cr=.3+.05*cx/max(hw,.3);
  float chim=max(abs(p.x-cx)-.032*s,max(p.y-cr-.12*s,cr-.05-p.y));
  chim=min(chim,max(abs(p.x-cx)-.04*s,abs(p.y-cr-.12*s)-.008*s));
  float mast=max(abs(p.x-cx-.012*s)-.0035,max(p.y-cr-.3*s,cr+.1*s-p.y));
  for(int k=0;k<3;k++) {
    float fk=float(k);
    mast=min(mast,max(abs(p.y-cr-(.2+.04*fk)*s)-.003,abs(p.x-cx-.012*s)-(.07-.018*fk)*s));
  }
  float sil=1.-smoothstep(-.002,.002,min(chim,mast));
  c=mix(c,vec3(.006,.005,.006)+vec3(.3,.36,.5)*exp(-abs(p.x-cx+.032*s)*300.)*step(chim,0.)*.5,sil);
  return c;
}
vec3 porchView(vec2 p,float hw) {
  float line=.34;
  vec3 c=skyDome(p,line,.005)*.8+vec3(.5,.35,.25)*.12*exp(-(p.y-line)*6.);
  c+=vec3(.6,.7,.95)*strike*.6*smoothstep(line,.85,p.y);
  float far=line+.06+.13*fbm(vec2(p.x*3.+variant*5.,3.))+.04*noise(vec2(p.x*12.,1.));
  c=mix(c,vec3(.01,.016,.014)+c*.2,1.-smoothstep(far-.004,far+.004,p.y));
  vec2 win=vec2(-.35*hw,line+.045);
  float house=max(abs(p.x-win.x)-.07,p.y-line-.07+abs(p.x-win.x)*.5);
  c=mix(c,vec3(.008,.012,.012)+c*.15,1.-smoothstep(-.003,.003,house));
  vec2 wd=p-win;
  c+=vec3(1.,.62,.3)*(2.*(1.-smoothstep(-.002,.002,max(abs(wd.x)-.012,abs(wd.y)-.009)))+.25*exp(-length(wd)*40.));
  c=mix(c,horizon*.3+vec3(.02,.03,.03),mistBank(p,line+.02,.05)*.55);
  // Garden shrubs one value step darker than the far trees, then the hedge darker still.
  float shrubs=line+.035+.04*fbm(vec2(p.x*9.+variant*2.,6.))*smoothstep(.2,.6,noise(vec2(p.x*3.,2.)));
  c=mix(c,vec3(.006,.01,.009)+c*.35,1.-smoothstep(shrubs-.005,shrubs+.005,p.y));
  c=mix(c,horizon*.25+vec3(.015,.02,.02),mistBank(p,line,.035)*.35);
  vec2 yl=vec2(.4*hw,.37);
  vec3 warm=vec3(1.,.62,.3);
  float lawn=1.-smoothstep(line-.004,line+.002,p.y);
  vec3 grass=vec3(.004,.009,.006)+warm*exp(-length((p-vec2(yl.x,.25))*vec2(1.,3.2))*5.)*.4*(.55+.45*noise(p*vec2(40.,130.)));
  grass+=warm*smear(p,yl.x,line,.01)*.5;
  c=mix(c,grass,lawn);
  float hedge=.2+.05*fbm(vec2(p.x*6.+variant*3.,4.));
  c=mix(c,vec3(.003,.006,.004)+warm*.05*exp(-abs(p.x-yl.x)*6.),1.-smoothstep(hedge-.005,hedge+.005,p.y));
  c*=1.-.85*exp(-abs(p.x-yl.x-.001)*900.)*step(p.y,yl.y)*step(.2,p.y);
  c+=warm*light(p-yl,.012)*1.2;
#ifdef LITE
  for(int k=0;k<4;k++) {
#else
  for(int k=0;k<9;k++) {
#endif
    float fk=float(k), h=hash(vec2(fk,3.3));
    vec2 at=vec2((h*2.-1.)*hw*.9+.03*sin(time*.4+fk),.12+.2*hash(vec2(fk,8.))+.02*sin(time*.6+fk*2.));
    float blink=smoothstep(.55,1.,sin(time*(.5+h)+fk*3.));
    c+=vec3(.8,1.,.3)*(2.*exp(-length(p-at)*260.)+.25*exp(-length(p-at)*50.))*blink*(1.-day);
  }
  c+=bokeh(p*2.,line*2.,.3,.8,71.,.6)*.25;
  return c;
}
vec3 carView(vec2 p,float hw) {
  float line=.42;
  vec3 c=skyDome(p,line,.003)*.8+vec3(1.,.5,.2)*.3*exp(-(p.y-line)*6.);
  float tree=line+.04+.05*fbm(vec2(p.x*3.,9.));
  c=mix(c,vec3(.012,.014,.02)+c*.25,1.-smoothstep(tree-.004,tree+.004,p.y));
  c+=bokeh(p*2.,(line+.01)*2.,.3,.8,83.,1.3)*.5*(1.-smoothstep(line,tree,p.y));
  float z=max(line-p.y,0.);
  vec3 road=vec3(.004,.006,.009)+vec3(.5,.3,.2)*.06*exp(-z*8.);
  float dash=step(.55,fract(.5/(z+.02)-time*1.6));
  road+=vec3(.9,.8,.5)*.5*exp(-abs(p.x+.55*z)/(.0015+.008*z))*dash;
  vec3 white=vec3(2.4,2.15,1.8), red=vec3(2.4,.08,.03), sodium=vec3(1.,.5,.18), lamps=vec3(0.);
  for(int k=0;k<2;k++) {
    float fk=float(k), ph=fract(time*.11+fk*.5), zz=mix(9.,.7,ph*ph);
    vec2 at=vec2(-.33/zz,line-.03/zz);
    for(int e=0;e<2;e++) {
      vec2 l=at+vec2((float(e)-.5)*.07/zz,0.);
      vec2 d=p-l;
      lamps+=white*(light(d,.004+.01/zz)*.8+.35*exp(-abs(d.y)*500.)*exp(-abs(d.x)*7.));
      road+=white*smear(p,l.x,line,.003/zz)*.5;
    }
  }
  vec2 ahead=vec2(.05+.012*sin(time*.27),line-.012);
  float brake=.75+.25*smoothstep(.6,.9,noise(vec2(time*.3,4.)));
  for(int e=0;e<2;e++) {
    vec2 l=ahead+vec2((float(e)-.5)*.05,0.);
    lamps+=red*light(p-l,.006)*.8*brake;
    road+=red*smear(p,l.x,line,.004)*.9*brake;
  }
  for(int k=0;k<4;k++) {
    float fk=float(k), ph=fract(time*.18+fk*.25), zz=mix(7.,.45,ph), side=mod(fk,2.)*2.-1.;
    vec2 at=vec2(side*.55/zz,line+.3/zz);
    c+=sodium*light(p-at,.005+.012/zz)*.7*(1.-smoothstep(.85,1.,ph));
    road+=sodium*smear(p,at.x,line,.004/zz)*.5;
  }
  c=mix(c,road,1.-smoothstep(line-.003,line+.002,p.y))+lamps;
  c=mix(c,horizon*.3+sodium*.08,mistBank(p,line+.01,.05)*.45);
  c+=bokeh(p,line+.02,1.,.9,floor(variant*37.)+5.,1.2)*.6;
  return c;
}
vec3 tentView(vec2 p,float hw) {
  float line=.3;
  vec3 c=mix(vec3(.17,.15,.18),vec3(.04,.06,.1),smoothstep(line,.95,p.y));
  c+=vec3(.45,.26,.16)*exp(-(p.y-line)*7.)*.3;
  c*=.75+.4*fbm(p*vec2(1.5,4.)+vec2(time*.004,2.));
  float far=line+.1+.05*fbm(vec2(p.x*3.+variant*4.,1.))+.025*fbm(vec2(p.x*16.,2.));
  c=mix(c,mix(c,vec3(.05,.06,.08),.6),1.-smoothstep(far-.004,far+.004,p.y));
  c=mix(c,vec3(.15,.14,.16),mistBank(p,line+.07,.06)*.55);
  float crowns=line+.04+.09*fbm(vec2(p.x*5.+variant*3.,7.))+.03*noise(vec2(p.x*24.,4.));
  c=mix(c,vec3(.008,.011,.013),1.-smoothstep(crowns-.006,crowns+.006,p.y));
  c=mix(c,vec3(.09,.085,.095),(1.-smoothstep(0.,.22,p.y))*.4);
  c+=vec3(1.,.55,.22)*exp(-length((p-vec2(-.08,.04))*vec2(1.,3.))*4.)*.3;
  return c;
}
// Cumulonimbus signed distance from lobes large enough to survive the glass blur: a narrow column
// and flanking congestus under a thin, wide anvil. y carries the billow value for shading.
vec2 cumulus(vec2 p,float A,float cx,float base) {
  float sd=1e3;
  for(int k=0;k<4;k++) {
    float fk=float(k);
    vec2 at=vec2(cx+.05*A*fk/3.+.05*A*sin(fk*2.3+variant*5.),base+.07+.125*fk);
    sd=smin(sd,length((p-at)*vec2(1.,1.1))-(.24+.08*fk/3.)*A-.015,.1);
  }
  vec4 fl[4]=vec4[4](vec4(-.52,.07,.17,0.),vec4(-.8,.04,.12,0.),vec4(.5,.065,.15,0.),vec4(.78,.035,.1,0.));
  for(int k=0;k<4;k++) sd=smin(sd,length((p-vec2(cx+fl[k].x*A,base+fl[k].y))*vec2(1.,1.2))-fl[k].z*A-.01,.08);
  sd=smin(sd,max(abs(p.y-base-.015)-.022,abs(p.x-cx)-.6*A),.05);
  // Anvil: broad flat top centred over the column, underside curving up to rounded tips.
  float ax=p.x-cx-.05*A;
  float under=.6+.22*pow(smoothstep(0.,1.05*A,abs(ax)),1.25);
  float anvil=max(max(under-p.y,p.y-.875),abs(ax)-1.05*A);
  sd=smin(sd,anvil,.07);
  sd=smin(sd,length(vec2(ax,(p.y-.87)*1.8))-.16*A,.05);
  float b=fbm(p*vec2(4.,4.5)+vec2(time*.004,0.));
  float high=smoothstep(.78,.83,p.y);
  sd+=(.07*(b-.5)+.035*(noise(p*9.+3.)-.5))*(1.-.6*high)+.015*high*(noise(vec2(p.x*3.,p.y*30.))-.5);
  return vec2(sd,b);
}
// Portrait frames raise the low storm horizon clear of the bottom sheet.
vec2 stormFrame(vec2 p) {
  float k=(1.-safe.y)*.35;
  return vec2(p.x,(p.y-k)/(1.-k));
}
vec3 stormView(vec2 p,float hw) {
  p=stormFrame(p);
  float line=.2, base=.34, h=p.y-line;
  float A=max(.88*hw,.3), cx=-.3*A;
  vec3 sun=mix(vec3(1.,.42,.16),vec3(1.,.8,.6),day);
  // Clearer twilight air behind the storm so the mass reads dark against it.
  vec3 c=mix(horizon*mix(.55,.85,day)+vec3(.03,.035,.05),mix(vec3(.05,.065,.1),zenith*.7,day),smoothstep(0.,.5,h));
  c=mix(c,mix(vec3(.012,.016,.03),zenith*.45,day),smoothstep(.55,1.,h));
  c*=.82+.3*fbm(p*vec2(1.1,5.)+vec2(time*.002,4.));
  float sunX=.62*hw+.1;
  // The low sun shows only as a slit between the horizon and the cloud deck.
  float slit=exp(-max(h,0.)*40.)*(.2+.8*exp(-abs(p.x-sunX)*2.4));
  c+=sun*slit*mix(.9,.5,day);
  float bank=line+.02+.025*fbm(vec2(p.x*4.+variant*7.,2.));
  c=mix(c,mix(c,vec3(.025,.027,.038),.75),(1.-smoothstep(bank-.006,bank+.006,p.y))*step(0.,h));
  vec2 s=cumulus(p,A,cx,base);
  float mass=1.-smoothstep(-.015,.02,s.x);
  if(mass>0.) {
    vec2 toSun=normalize(vec2(sunX,line-.05)-p);
    float rim=clamp((cumulus(p+toSun*.03,A,cx,base).x-s.x)*30.,0.,1.)*smoothstep(-.07,0.,s.x);
    float y=p.y;
    // Dusk thunderhead: the high tower and anvil still catch the sun while the base sits in shadow.
    vec3 body=mix(vec3(.03,.033,.043),mix(vec3(.25,.19,.18),vec3(.3,.28,.3),day),smoothstep(base+.08,.86,y))*(.55+.9*s.y);
    body=mix(body,body*3.+vec3(.1),day*.6);
    float ax=abs(p.x-cx-.05*A), under=.6+.22*pow(smoothstep(0.,1.05*A,ax),1.25);
    body*=1.-.45*(1.-smoothstep(0.,.03,y-under))*smoothstep(.55,.65,y)*smoothstep(.25*A,.45*A,ax);
    float near=exp(-length((p-vec2(sunX,line))*vec2(1.,1.4))*1.4);
    // Warm light only where lobes face the low sun, plus the anvil's upper lip.
    body+=sun*rim*(.05+.75*near)*(1.-.4*day)*smoothstep(base+.04,base+.12,y);
    body+=sun*mix(vec3(1.,.6,.55),vec3(1.),day)*smoothstep(-.08,0.,s.x)*smoothstep(.8,.87,y)*.16;
    body=mix(body,vec3(.02,.022,.03),smoothstep(base+.04,base-.01,y)*(1.-.5*day)*.6);
    vec2 core=vec2(cx+.25*A*sin(time*.31+variant*6.),.55+.14*sin(time*.21));
    float inner=exp(-length((p-core)*vec2(3.2,3.6)))*(.15+1.3*s.y*s.y);
    float flicker=.05*smoothstep(.78,1.,noise(vec2(time*1.4,7.)));
    body+=vec3(.62,.7,1.)*(inner*(strike*2.6+flicker)+strike*.25*s.y*s.y*smoothstep(.55,.85,y));
    c=mix(c,body,mass);
  }
  // The precipitation core hides the horizon; lighter slanted shafts hang from the flanks.
  float sx=p.x+h*.3;
  float shafts=smoothstep(.3,.7,noise(vec2(sx*5./A+variant*5.,.5)));
  float core=smoothstep(cx-.5*A,cx-.3*A,sx)*(1.-smoothstep(cx+.25*A,cx+.45*A,sx));
  float span=smoothstep(cx-.85*A,cx-.6*A,sx)*(1.-smoothstep(cx+.6*A,cx+.85*A,sx));
  float veil=max(core*(.75+.25*shafts),span*shafts*.7)*smoothstep(line-.03,line+.01,p.y)*(1.-smoothstep(base,base+.03,p.y));
  float streak=noise(vec2(sx*90.,p.y*4.));
  c=mix(c,vec3(.05,.054,.068)+sun*slit*.06+vec3(.5,.55,.8)*strike*.3,veil*(.5+.3*streak));
  float ground=1.-smoothstep(line-.002,line+.002,p.y);
  float z=max(-h,0.);
  vec3 water=mix(vec3(.005,.006,.009),horizon*.2+sun*.18*exp(-abs(p.x-sunX)*2.),exp(-z*20.));
  float rip=noise(vec2(p.x*6.,p.y*320.));
  water+=sun*smear(p,sunX,line,.06)*.6*(.4+.6*rip);
  water+=vec3(.5,.55,.8)*strike*exp(-z*9.)*.3*(.5+.5*rip);
  water=mix(water,vec3(.02,.022,.03),core*exp(-z*25.)*.7);
  c=mix(c,water,ground);
  c+=bokeh(p*2.4,(line-.004)*2.4,.2,.25,37.,.8)*.5*ground*(1.-day)*(1.-core);
  return c;
}
void main() {
  // Re-centre the composition inside the part of the viewport the UI leaves free.
  float lift=(1.-safe.y)*.45, z=1./(1.-lift);
  vec2 p=vec2((uv.x-.5*safe.x)*aspect,uv.y-lift)*z;
  float hw=min(.5*safe.x*aspect*z,.8);
  edgeL=-.5*safe.x*aspect*z;
  edgeR=edgeL+aspect*z;
  vec3 c=vec3(0.);
  if(street>.001) c+=street*cityView(p,hw);
  if(roof>.001) c+=roof*roofView(p,hw);
  // Daylight compositions fall to a moonlit grade after dusk.
  vec3 night=mix(vec3(.09,.11,.17)+horizon*.12,vec3(1.),day);
  if(forest>.001) c+=forest*forestView(p,hw)*night;
  if(meadow>.001) c+=meadow*meadowView(p,hw)*night;
  if(storm>.001) c+=storm*stormView(p,hw);
  if(shelter.x>.001) c+=shelter.x*porchView(p,hw);
  if(shelter.y>.001) c+=shelter.y*windowView(p,hw);
  if(shelter.z>.001) c+=shelter.z*carView(p,hw);
  if(shelter.w>.001) c+=shelter.w*tentView(p,hw);
  float framed=max(storm,shelter.y);
  c+=strike*vec3(.8,.87,1.1)*(.1+.42*uv.y)*(1.-.75*framed)*(1.-.6*max(shelter.z,shelter.w));
  // Over open sky the bolt spans the upper frame; in the storm it drops from the shelf to the horizon.
  bool low=storm>.5;
  float bottom=low ? .2 : .46, span=low ? .14 : .52;
  vec2 sp=stormFrame(p);
  float py=low ? sp.y : uv.y;
  if(hasBolt && py>bottom && py<bottom+span){
    float A=max(.88*hw,.3);
    float u=low ? (p.x+.2*A)/(.9*A)+.5 : uv.x, sx=low ? .9*A : aspect;
    float t=(py-bottom)/span*16.;
    int i=min(15,int(t));
    float light=channel(t,boltX[i],boltX[i+1],mix(.16,1.,smoothstep(0.,15.,t)),u,sx,span);
    float a=float(forkRowA)-t, b=float(forkRowB)-t;
    if(a>=0. && a<4.) {
      int k=int(a);
      light+=channel(a,forkA[k],forkA[k+1],.46*(1.-a*.25),u,sx,span);
    }
    if(b>=0. && b<4.) {
      int k=int(b);
      light+=channel(b,forkB[k],forkB[k+1],.38*(1.-b*.25),u,sx,span);
    }
    c+=strike*vec3(.77,.85,1.)*min(2.68,light)*smoothstep(bottom,bottom+.03*span/.52,py)*(low ? 1. : 1.-.6*storm);
  }
  // Reserve two stops of highlight headroom in the RGBA8 mip chain.
  color=vec4(c*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
