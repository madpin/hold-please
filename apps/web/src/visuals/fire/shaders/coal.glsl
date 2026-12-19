#define HAS_SURROUND
uniform float gust;
// Overlapping angular pieces occlude the contact embers in the row behind them.
vec3 coalLayer(vec3 c,vec2 p,float row,float power) {
    bool chips=row==3.;
    float pitch=chips?.038:(row==1.?.158:.087);
    float column=floor(p.x/pitch+.37*row);
    for(int neighbour=-1;neighbour<=1;neighbour++){
        float id=column+float(neighbour);
        vec2 key=vec2(id+seed,row*13.);
        float a=hash(key), b=hash(key+9.6), hot=hash(key+16.9);
        vec2 centre=vec2((id+.45-.37*row+(a-.5)*.35)*pitch,
                         (chips?-.058:.108-row*.062)+(b-.5)*(chips?.049:.058));
        vec2 size=vec2(pitch*(.28+.58*b),chips?.009+.020*a:.025+.054*a);
        if(any(greaterThan(abs(p-centre),size*1.65))) continue;
        vec2 q=(p-centre)/size;
        q.x+=q.y*(b-.5)*1.23;
        q.y+=q.x*(a-.5)*.46;
        float plane=max(max(abs(q.x)*.91+.28*q.y,abs(q.y)-.19*q.x),
                        max(abs(q.x+(.55+.78*a)*q.y)*(.65+.25*b),abs(q.x-.75*q.y)*.83));
        float fracture=noise(p*87.+key)*.13;
        float d=plane-1.+fracture;
        c*=1.-.6*exp(-8.*abs(d-.11))*smoothstep(-.7,.1,-q.y);
        if(d>.14) continue;
        float mineral=noise(p*146.+key), dust=noise(p*38.+4.3*key);
        float bevel=smoothstep(.60,.90,plane);
        float side=smoothstep(.01,.12,q.x*.68-q.y*.63+.20*(a-.5));
        float cleavage=smoothstep(.01,.06,q.y+.47*q.x-.22);
        float facet=.27+.24*side+.39*cleavage;
        vec3 coke=vec3(.064,.061,.061)*facet*(.55+.67*mineral);
        coke+=vec3(.14,.155,.166)*cleavage*(.35+.65*b)*smoothstep(.26,.78,dust);
        float ash=smoothstep(.46,.79,dust+.12*q.y-.61*hot);
        coke=mix(coke,vec3(.31,.278,.241)*(.47+.53*mineral),ash);
        float lower=smoothstep(-.34,.74,-q.y+.28*q.x);
        float seam=bevel*lower*(.15+.85*hot)*(.36+.64*mineral);
        coke+=power*seam*vec3(2.31,.55,.073);
        coke+=power*vec3(.67,.19,.037)*exp(-abs(q.y+.47*q.x-.22)*24.)*hot*lower;
        c=mix(c,coke,1.-smoothstep(-.025,.035,d));
    }
    return c;
}
vec3 surround(vec2 p) {
    float power=heat*lightPulse(1.45);
    vec3 c=cabin(vec2(p.x+.07,1.58*p.y-.487),power*1.54);
    vec2 pan=vec2(p.x+.21*p.y,p.y-.10*p.x);
    vec2 hearth=vec2(pan.x/(1.-.52*pan.y),pan.y+.047);
    float slab=box(hearth,vec2(.54,.249),.024);
    float grit=noise(p*139.);
    vec3 stone=vec3(.047,.050,.057)+amber*power*.29*blob(p,vec2(2.1,3.8));
    stone*=.63+.32*noise(p*21.)+.18*grit;
    stone+=vec3(.084,.070,.057)*exp(-abs(slab+.012)*151.);
    stone*=.49+.51*smoothstep(-.228,-.220,hearth.y);
    stone+=vec3(.11,.076,.055)*exp(-abs(hearth.y+.222)*284.);
    c=mix(c,stone,mask(slab));
    c*=1.-.76*blob(pan+vec2(0.,.16),vec2(2.6,9.));
    for(int i=0;i<2;i++) {
        float x=i==0?-.311:.311;
        vec2 sole=vec2(x,-.211);
        c*=1.-.83*blob(pan-sole,vec2(14.,74.));
        float foot=box(pan-sole-vec2(0.,.030),vec2(.020,.030),.004);
        c=mix(c,metal(foot,grit,power*.71),mask(foot));
    }
    float tray=box(pan+vec2(0.,.133),vec2(.406,.065),.022);
    c=mix(c,metal(tray,grit,power*.76)+vec3(.14,.12,.10)*grit*grit,mask(tray));
    float bowl=box(pan,vec2(.422,.156),.066);
    c=mix(c,metal(bowl,grit,power),mask(bowl));
    float bed=box(pan-vec2(0.,.036),vec2(.394,.135),.050);
    if(bed<.002){
        vec2 warp=pan+vec2(sin(pan.y*87.-phase*3.+pan.x*21.),sin(pan.x*99.+phase))*.0023*haze;
        float depth=1.-smoothstep(.056,.136,pan.y);
        vec3 pile=vec3(.035,.024,.021)+power*depth*vec3(.81,.17,.025)*noise(pan*57.);
        for(int row=0;row<4;row++) pile=coalLayer(pile,warp,float(row),power);
        c=mix(c,pile,mask(bed));
    }
    if(abs(pan.x)<.38 && pan.y>-.04 && pan.y<.24){
        float lane=floor((pan.x+.38)*9.8);
        float id=hash(vec2(lane,seed+13.));
        float t=phase*(.74+.61*id)+lane;
        float rootY=-.017+.102*id;
        float height=(.053+.107*id)*flameSize*(.34+burn);
        float h=(pan.y-rootY)/max(.009,height);
        if(h>0. && h<1.3){
            float x=fract((pan.x+.38)*9.8)-.5;
            float wave=noise(vec2(lane*.73,2.4*h-t));
            float axis=.09*sin(t)+h*(.41*sin(t*.71+h*4.1)+.57*(wave-.5));
            float w=.094+.074*(1.-min(1.,h));
            float ribbon=exp(-pow(abs((x-axis)/w),2.))*(1.-smoothstep(.39,.50,abs(x)));
            float fade=smoothstep(0.,.20,h)*(1.-smoothstep(.38,1.26,h+wave*.21));
            c+=burn*ribbon*fade*(.39+.74*wave)*mix(vec3(.10,.24,.89),
                vec3(2.56,.69,.13),smoothstep(.05,.46,h));
        }
    }
    if(smoke>0. && abs(pan.x)<.5 && pan.y>0. && pan.y<.64){
        float h=pan.y/.64;
        vec2 flow=vec2(pan.x*5.1+seed*.07,pan.y*3.2-phase*.34);
        float n=noise(flow);
        float fold=noise(flow*1.9+vec2(2.3*n,phase*.07));
        float lean=.05*sin(phase*.5+h*4.)+.24*h*(n-.5);
        float body=exp(-pow((pan.x-lean)/(.17+.24*h),2.));
        float wisp=smoothstep(.28,.80,.55*n+.55*fold);
        float edge=1.-smoothstep(.38,.50,abs(pan.x));
        float veil=smoothstep(0.,.10,h)*(1.-smoothstep(.30,1.,h))*body*wisp*edge;
        vec3 tone=vec3(.050,.048,.050)+power*vec3(.34,.17,.085)*(1.-h)*(1.-h);
        c=mix(c,tone,clamp(smoke*1.74*veil,0.,.825));
    }
    if(sparks>0. && abs(pan.x)<.47 && pan.y>.03 && pan.y<.46){
        float count=36.*clamp(sparks/.65,0.,1.);
        for(int i=0;i<36;i++){
            float id=float(i);
            float seen=clamp(count-id,0.,1.);
            if(seen<=0.) break;
            float lane=hash(vec2(id,seed+31.));
            float rate=hash(vec2(id+7.,seed+5.));
            float a=fract(phase*(.38+rate*.32)+hash(vec2(id,seed+71.)));
            float sway=(.018+.035*rate)*sin(a*5.+lane*19.);
            float drift=(gust-.5)*.24*a+sway;
            vec2 pos=vec2((lane-.5)*.60+drift*a,.047+a*(.23+.16*rate));
            float large=step(34.,id);
            float radius=mix(.00155,.00285,rate)+large*.0021;
            vec2 tail=vec2((gust-.5)*.0015+cos(a*5.+lane*19.)*.0014,
                           .003+rate*.003+large*.003);
            float core=blob(pan-pos,vec2(1./radius));
            float streak=1.-smoothstep(0.,radius,line(pan,pos,pos-tail));
            float fade=smoothstep(0.,.065,a)*(1.-smoothstep(.76,1.,a));
            float glow=(.95+1.85*rate)*(.82+.18*sin(phase*9.+id));
            c+=vec3(1.,.51,.19)*burn*seen*fade*glow*(core+.46*streak);
        }
    }
    vec2 drawer=pan+vec2(0.,.148);
    float cavity=box(drawer,vec2(.387,.038),.011);
    vec3 ashes=vec3(.043,.043,.049)+power*vec3(.33,.096,.031)*blob(drawer,vec2(3.7,19.));
    float bedHeight=-.013+.011*noise(vec2(drawer.x*51.,seed));
    float cinder=noise(drawer*vec2(185.,301.));
    ashes+=smoothstep(-.002,.003,bedHeight-drawer.y)*(vec3(.16,.15,.13)*cinder+
            power*vec3(1.35,.27,.036)*smoothstep(.66,.91,cinder));
    if(detail>0 && haze>0.){
        float id=floor(drawer.x*12.);
        float age=fract(phase*.51+hash(vec2(id,seed)));
        vec2 crumb=vec2(fract(drawer.x*12.)-.5,drawer.y-.034+.087*age*age);
        ashes+=power*amber*blob(crumb,vec2(35.,425.))*(1.-age);
    }
    c=mix(c,ashes,mask(cavity));
    float bars=abs(fract((pan.x+.21*pan.y)*11.)-.5)/11.-.0075;
    float front=box(pan+vec2(0.,.119),vec2(.416,.075),.027);
    float rail=min(abs(pan.y+.079),abs(pan.y+.167))-.011;
    float grate=max(front,min(bars,rail));
    float oxide=noise(pan*72.)*grit;
    float glint=exp(-abs(bars+.004)*315.)*smoothstep(.06,.91,fract((pan.x+.21*pan.y)*11.));
    vec3 forged=mix(vec3(.039,.043,.046),vec3(.201,.087,.042),oxide);
    forged+=power*(vec3(.37,.19,.076)*glint+amber*.23*exp(-abs(rail+.004)*318.));
    c=mix(c,forged,mask(grate));
    // The scuttle's tilted lip and bail cross the near edge of the stone.
    vec2 sc=p-vec2(.574,-.225);
    float taper=.112+.19*sc.y;
    float bin=max(abs(sc.x+.14*sc.y)-taper,abs(sc.y+.025)-.100);
    float mouth=length(vec2(sc.x,3.6*(sc.y-.071-.24*sc.x)))-.130;
    float bail=abs(length((sc-vec2(0.,.068))*vec2(.97,1.08))-.122)-.005;
    c=mix(c,vec3(.052,.049,.048)+amber*power*.27*exp(-abs(sc.x+.079)*23.),
          1.-smoothstep(-.005,.006,min(bin,bail)));
    c=mix(c,vec3(.020,.022,.025)+amber*power*.38*exp(-abs(mouth+.005)*169.),
          1.-smoothstep(-.004,.005,mouth));
    return c;
}
