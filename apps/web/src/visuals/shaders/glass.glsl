#version 300 es // Refracting water caps, coalescing runners and wiped condensation.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene;
uniform float time, aspect, layoutSeed, density, mass, glass, blur, wind, strike, unit;
uniform vec4 shelter;
uniform vec2 safe;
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
// w carries the drop kind: integer class (0 bead, 1 mid, 2 lens) plus a hash.
void bead(inout vec4 field,vec2 local,float kind) {
  float d=length(local)-1.;
  float t=clamp(.5+.5*(field.z-d)/.28,0.,1.);
  field=vec4(mix(field.xy,local,t),mix(field.z,d,t)-.28*t*(1.-t),t>.5 ? kind : field.w);
}
void pinned(inout vec4 field,vec2 p,float scale,float seed,float chance,float wipe,float cls) {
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
  float kind=cls+.99*hash(id+21.);
  // A few drops sag into a teardrop where a trail is about to break away.
  if(cls>.5 && fract(kind)>.84) d.y*=d.y<0. ? .58 : 1.;
  bead(field,d,kind);
  if(scale<16. && c>.63 && size<.22) bead(field,(d-vec2(.63,.48))/.57,kind);
}
float band(float x,float w){return 1.-smoothstep(w-.0016,w+.0016,abs(x));}
// In-focus shelter foregrounds: porch rail and bulb, car dash glow, tent canvas and lantern.
vec3 shelterFore(vec3 wet,vec2 f,float hw) {
  vec3 warm=vec3(1.,.62,.3);
  if(shelter.x>.001) {
    vec2 bulb=vec2(-.5*hw,.83);
    vec2 bd=f-bulb;
    float r=length(bd);
    vec3 lit=wet+warm*(.3*exp(-r*4.)+.45*exp(-r*18.));
#ifndef LITE
    float ang=atan(bd.x,-bd.y);
    lit+=warm*smoothstep(.55,.95,noise(vec2(ang*5.,time*.05)))*exp(-r*5.)*(1.-smoothstep(-.1,0.,bd.y))*.08;
#endif
    float w=mix(.6,1.,hw/.8);
    float post=band(abs(f.x)-.9*hw,.03*w*w);
    float rail=max(band(f.y-.27,.013),band(f.y-.05,.009));
    float bal=band((fract(f.x/.055)-.5)*.055,.0065*w)*step(f.y,.27)*step(.05,f.y);
    float beam=smoothstep(.95,.955,f.y)+band(f.x-bulb.x,.0012)*step(bulb.y,f.y);
    float sil=clamp(max(max(post,rail),max(bal,beam)),0.,1.);
    float near=exp(-length(f-bulb)*2.2);
    vec3 wood=vec3(.008,.006,.005)+warm*near*(.5*exp(-abs(f.y-.283)*300.)*band(f.y-.27,.013)+.08);
    lit=mix(lit,wood,sil);
    // Wet porch boards below the rail mirror the bulb.
    float boards=1.-smoothstep(.035,.04,f.y);
    float seam=band(fract((f.x+.4*(.04-f.y))*9.)-.5,.03);
    vec3 deck=vec3(.01,.008,.006)*(1.-.5*seam)+warm*(.5*exp(-abs(f.x-bulb.x)*(6.+90.*max(.04-f.y,0.)))*(.6+.4*noise(vec2(f.x*30.,f.y*200.)))+.08*near);
    lit=mix(lit,deck,boards);
    lit=mix(lit,vec3(4.,3.2,2.2),1.-smoothstep(.006,.01,r));
    lit+=warm*1.2*exp(-r*70.);
    wet=mix(wet,lit,shelter.x);
  }
  if(shelter.z>.001) {
    float cl=-.35*hw;
    float top=.1+.03*(1.-f.x*f.x/(hw*hw))+.055*exp(-pow((f.x-cl)/(.22*hw+.05),2.));
    float rim=exp(-abs(f.y-top)*400.);
    vec3 lit=wet+vec3(.15,.45,.6)*exp(-length((f-vec2(cl,top+.05))*vec2(1.4,4.))*5.)*.35;
    vec3 dash=vec3(.004,.005,.008)+vec3(.06,.08,.1)*exp(-(top-f.y)*60.);
    dash+=vec3(.3,.85,1.)*1.6*exp(-length((f-vec2(cl,top-.035))*vec2(1.,2.2))*30.);
    dash+=vec3(1.,.55,.15)*1.2*exp(-length((f-vec2(.28*hw,.07))*vec2(1.,2.))*45.);
    lit=mix(lit,dash,1.-smoothstep(top-.002,top+.002,f.y));
    lit+=vec3(.25,.35,.45)*rim*.35;
    lit=mix(lit,vec3(.004,.005,.007),hw>.45 ? 1.-smoothstep(-.003,.003,hw-.05-f.y*.12-abs(f.x)) : 0.);
    wet=mix(wet,lit,shelter.z);
  }
  if(shelter.w>.001) {
    float halfW=(.36*hw+.05)*pow(max(0.,1.-f.y/.97),.8)+.01;
    float ex=abs(f.x)-halfW;
    vec2 lan=vec2(-(halfW+hw)*.5-.01,.7);
    float ld=length(f-lan);
    float glow=exp(-ld*2.6);
    vec3 fabric=vec3(.36,.25,.14)*(.1+1.4*glow);
    // Irregular drape: folds widen and drift with height instead of a regular stripe.
    float drape=sin(ex*(55.+25.*sin(f.y*2.3))+3.*sin(f.y*4.+ex*9.))+.5*sin(ex*140.+f.y*7.);
    fabric*=.84+.09*drape+.08*(noise(f*vec2(30.,6.))-.5)+.04*(hash(floor(f*vec2(420.,380.)))-.5);
    fabric*=1.-.55*band(ex-.045,.0022)-.4*band(ex-.054,.0014)*step(.45,fract(f.y*70.));
    fabric*=1.-.45*band(f.y-.62-.25*ex,.002);
    fabric+=warm*exp(-ex*90.)*(.25+glow);
    vec3 lit=wet+warm*.14*exp(-ld*1.6);
    lit=mix(lit,fabric,smoothstep(-.002,.002,ex));
    lit=mix(lit,vec3(4.,2.9,1.7),1.-smoothstep(.01,.016,ld));
    lit+=warm*(1.3*exp(-ld*40.)+.3*exp(-ld*9.));
    wet=mix(wet,lit,shelter.w);
  }
  return wet;
}
void main() {
  vec2 p=uv*vec2(aspect,1.), pd=p/unit;
  vec4 field=vec4(0.,0.,4.,0.);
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
  // Stop-and-go: each cycle is split into dwells and quick slides.
  float steps=2.+floor(3.*a), ph=phase*steps;
  float travel=fract((floor(ph)+smoothstep(.3+.35*b,1.,fract(ph)))/steps);
  float head=1.13-1.42*travel;
  float dy=p.y-head;
  float dx=(fract(lane)-(.34+.32*b))*aspect/columns
           +.007*sin(p.y*(14.+a*10.)+id)+.0027*sin(p.y*49.+b*8.);
  float running=smoothstep(a-.07,a+.07,sqrt(density))*smoothstep(0.,.035,density);
  #ifdef LITE
  running*=step(0.,lane)*(1.-step(columns,lane));
  #endif
  float base=(.0045+.007*b+.013*mass*b*b)*unit;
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
  // A thin wet track outlives the trail and keeps the glass clear where the drop ran.
  float tw=radius*(.16+.08*sin(37.*p.y+id*3.));
  float track=running*smoothstep(.01,.04,dy)*(1.-smoothstep(.2,.3+tail*1.6,dy))*(1.-smoothstep(.5,1.3,abs(dx)/tw));
  wake=max(wake,track*.8);
  #ifdef LITE
  pinned(field,pd,21.,12.7,chance,wake,1.);
  #else
  pinned(field,pd,7.,24.6,chance*.5*unit*unit,wake,2.);
  pinned(field,pd,22.,12.7,chance*.9,wake,1.);
  pinned(field,pd,64.,7.3,min(1.,chance*1.2),wake,0.);
  #endif
  if(running>.001) {
    vec2 drop=vec2(dx,dy/(1.48+.38*cos(phase*6.283)))/(radius*running);
    drop.x*=1.+.48*clamp(drop.y,-.35,1.);
    bead(field,drop,1.5);
    #ifndef LITE
    float leaderY=1.13-1.42*(.66*pickup+.34*travel);
    float leaderRadius=base*.82*(1.-captured)*running;
    if(leaderRadius>.0001) bead(field,vec2(dx,(p.y-leaderY)*.84)/leaderRadius,1.5);
    #endif
    float grain=floor(p.y*66.+b);
    float remnant=(.0013+.0021*hash(vec2(id,grain)))*unit*running*smoothstep(0.,.04,dy)*(1.-smoothstep(.15,tail,dy));
    bead(field,vec2(dx+.002*sin(grain), (fract(p.y*66.+b)-.5)/66.)/max(.0001,remnant),.5);
  }
  for(int i=0;i<24;i++) {
    if(i>=hitCount) break;
    vec4 e=hits[i];
    bead(field,(uv-e.xy)*vec2(aspect,1.)/max(.0001,e.z*e.w*unit),1.3);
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
  vec3 mist=vec3(.006)+textureLod(scene,uv,5.).rgb*2.5;
  vec3 wet=mix(baseColor,mist,frost);
  float channel=dx/width;
  wet+=trail*(exp(-abs(channel+.84)*8.)*.105-exp(-abs(channel-.75)*5.)*.024);
  wet+=track*.035*(1.-trail);
  float d=field.z;
  float aa=clamp(fwidth(d)*.7,.025,.32);
  wet*=1.-.22*exp(-abs(d-.11)*5.);
  if(d<aa) {
    vec2 q=field.xy;
    float r2=dot(q,q), cls=floor(field.w), h=fract(field.w);
    float big=step(1.9,cls), small=1.-step(.9,cls);
    float frosted=(1.-small)*(1.-big)*step(h,.15);
    float power=mix(.09,.2,1.-small)*(.75+.5*h);
    vec2 image=uv-q*vec2(power/aspect,power*1.5)*(1.+.45*r2);
    vec3 behind=textureLod(scene,uv,4.).rgb*4.;
    float lum=min(dot(behind,vec3(.3,.6,.1))*2.,1.);
    vec3 lens=textureLod(scene,image,mix(.35,3.5,frosted)).rgb*4.*mix(1.05,1.75,1.-small);
    vec2 light=normalize(vec2(-.55,.84));
    float facing=dot(q,light);
    // Mid drops get a thick dark meniscus; beads only a hairline.
    float edge=smoothstep(mix(-.14,-.42,(1.-small)*(1.-.4*big)),0.,d);
    float rimLit=edge*smoothstep(.1,.9,facing);
    vec2 g=(q-vec2(-.34,.5)-.14*(h-.5))*vec2(7.5,11.)*mix(1.,2.2,small);
    float glint=exp(-dot(g,g))*mix(.15,1.4,1.-small)*(1.-frosted)*(.3+1.5*lum);
    glint+=small*step(.93,h)*exp(-r2*6.)*lum*2.5;
    float caustic=exp(-abs(length(q+vec2(.08,-.05))-.74)*mix(10.,16.,big))*smoothstep(.05,.8,-facing)*mix(.5,2.2,big)*(1.-small);
    lens*=1.-edge*mix(.45,.72,1.-small)*(1.-rimLit);
    lens+=vec3(.88,.95,1.)*(glint*(1.+strike)+rimLit*mix(.06,.2,1.-small))+(lens+vec3(.05)*lum)*caustic;
    lens=mix(lens,behind*1.05+.01,frosted*.65);
    wet=mix(wet,lens,(1.-smoothstep(-aa,aa,d))*mix(1.,.8,frosted));
  }
  float room=shelter.y;
  // Same framing as the backdrop so foregrounds stay registered with it.
  float lift=(1.-safe.y)*.45, z=1./(1.-lift);
  vec2 f=vec2((uv.x-.5*safe.x)*aspect,uv.y-lift)*z;
  float hw=min(.5*safe.x*aspect*z,.8);
  // Shelter frames stay anchored to the screen edges; only the room re-centres on the free area.
  vec2 fs=vec2((uv.x-.5)*aspect*z,f.y);
  wet=shelterFore(wet,fs,min(.5*aspect*z,.8));
  if(room>.001) {
    // Dark room around one large casement: lamp reflection in the glass, rim-lit frame, sill still life.
    vec3 warm=vec3(1.,.6,.3), cool=vec3(.6,.72,1.);
    float sc=clamp(hw/.56,.55,1.);
    float W=hw*.84, head=.96, sill=.16+(1.-safe.y)*.42;
    vec2 lamp=vec2(-W-.25,.32);
    float lampLight=exp(-length((f-lamp)*vec2(.8,1.1))*2.4);
    vec2 refl=vec2(.42*W,.38)-f;
    float shade=max(abs(refl.y)-.045*sc,abs(refl.x)-(.05+.35*max(0.,.045*sc+refl.y))*sc);
    vec3 ghost=warm*(.28*exp(-length(refl)*7./sc)+.3*(1.-smoothstep(-.01,.01,shade))+.45*exp(-abs(refl.y-.05*sc)*60.)*(1.-smoothstep(.04,.09,abs(refl.x))));
    ghost+=warm*.07*(1.-smoothstep(sill,.6,f.y))+warm*.12*lampLight;
    wet+=ghost*room*.5;
    float out_=max(abs(f.x)-W,max(sill-f.y,f.y-head));
    float casing=.032*sc, bar=.009*sc;
    float vb=abs(f.x), tb=abs(f.y-.69);
    float bars=min(vb,tb)-bar;
    float grain=.75+.25*noise(f*vec2(5.,120.));
    vec3 wood=vec3(.03,.022,.018)*grain+warm*lampLight*.35;
    // Bars catch the lamp on the side facing it and lightning on the other.
    float sideX=f.x/bar, sideY=(f.y-.69)/bar;
    vec3 barCol=wood+warm*.9*lampLight*smoothstep(.2,1.,-sideX)*step(vb,tb)+warm*.35*smoothstep(.2,1.,-sideY)*step(tb,vb)*lampLight*2.
      +cool*(.08+strike*.9)*smoothstep(.3,1.,max(sideX*step(vb,tb),sideY*step(tb,vb)));
    wet=mix(wet,barCol,(1.-smoothstep(-.0015,.0015,bars))*step(out_,0.)*room);
    vec3 wall=vec3(.018,.014,.013)+warm*lampLight*.5+cool*strike*.14*exp(-max(out_,0.)*5.);
    float inner=smoothstep(.0,.006,out_)*(1.-smoothstep(casing-.006,casing,out_));
    vec3 frame=wood*1.4+cool*(.05+.7*strike)*exp(-out_*90.)+warm*lampLight*.5*step(f.x,0.);
    vec3 room_=mix(wall,frame,step(out_,casing));
    room_=mix(room_,wall*.6,smoothstep(casing,casing+.004,out_)*(1.-smoothstep(casing+.004,casing+.03,out_)));
    float ledge=step(abs(f.x),W+casing+.05*sc);
    float top=smoothstep(sill-.035*sc,sill-.033*sc,f.y)*(1.-smoothstep(sill,sill+.002,f.y))*ledge;
    float face=(1.-smoothstep(sill-.036*sc,sill-.033*sc,f.y));
    vec3 sillCol=vec3(.06,.04,.03)*grain+warm*(.15+.9*lampLight)*smoothstep(sill-.035*sc,sill,f.y)*.6;
    sillCol+=vec3(1.,.75,.5)*exp(-abs(f.y-sill+.034*sc)*400.)*(.15+.8*lampLight);
    // Mug and potted plant silhouettes on the sill, rimmed by the lamp.
    vec2 m=(f-vec2(-.55*W,sill))/sc;
    float mug=max(abs(m.x)-.032,abs(m.y-.038)-.038);
    mug=min(mug,abs(length((m-vec2(-.038,.04))*vec2(1.,.8))-.018)-.006);
    vec2 pt=(f-vec2(.5*W,sill))/sc;
    float pot=max(abs(pt.x)-.03+.1*pt.y,abs(pt.y-.025)-.025);
    float leaves=1e3;
    for(int k=0;k<7;k++) {
      float fk=float(k), an=-1.25+.42*fk+.1*sin(fk*5.);
      float len=.05+.035*fract(sin(fk*7.1)*43.);
      vec2 dir=vec2(sin(an),cos(an));
      vec2 q=pt-vec2(0.,.05);
      float along=dot(q,dir);
      // Leaves arch outward and droop toward their tips.
      vec2 bent=q+vec2(0.,.5*along*along*abs(dir.x)/len);
      vec2 l=vec2(dot(bent,dir)-len,dot(bent,vec2(-dir.y,dir.x)));
      leaves=min(leaves,length(l*vec2(1.,4.))-len);
    }
    float obj=min(min(mug,pot),leaves)*sc;
    float objMask=1.-smoothstep(-.0015,.0015,obj);
    vec3 objCol=vec3(.008,.007,.007)+warm*lampLight*1.4*exp(-max(-obj,0.)*220.)*step(f.x,.5*W+.02)+cool*strike*.3*exp(-max(-obj,0.)*300.);
    room_=mix(room_,sillCol,top);
    room_=mix(room_,vec3(.012,.009,.008)+warm*lampLight*.12,face*ledge);
    float covered=max(step(0.,out_),max(top,face*ledge));
    vec3 inside=mix(wet,room_,covered);
    inside=mix(inside,objCol,objMask);
    wet=mix(wet,inside,room);
  }
  // Dither before the RGBA8 write so the shoulder cannot magnify quantization bands.
  color=vec4(wet*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
