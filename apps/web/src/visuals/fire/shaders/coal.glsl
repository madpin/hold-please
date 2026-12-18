#define HAS_SURROUND
// Overlapping angular pieces occlude the contact embers in the row behind them.
vec3 coalLayer(vec3 c,vec2 p,float row,float power) {
    float pitch=.096+row*.012;
    float column=floor(p.x/pitch+.37*row);
    for(int neighbour=-1;neighbour<=1;neighbour++){
        float id=column+float(neighbour);
        vec2 key=vec2(id+seed,row*13.);
        float a=hash(key), b=hash(key+9.6), hot=hash(key+16.9);
        vec2 centre=vec2((id+.45-.37*row+(a-.5)*.35)*pitch,
                         .103-row*.065+(b-.5)*.043);
        vec2 size=vec2(pitch*(.45+.30*b),.040+.029*a);
        vec2 q=(p-centre)/size;
        q.x+=q.y*(b-.5)*.96;
        float plane=max(max(abs(q.x)*.91+.28*q.y,abs(q.y)-.19*q.x),
                        max(abs(q.x+.86*q.y)*.77,abs(q.x-.75*q.y)*.83));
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
        for(int row=0;row<3;row++) pile=coalLayer(pile,warp,float(row),power);
        c=mix(c,pile,mask(bed));
    }
    if(abs(pan.x)<.38 && pan.y>-.025 && pan.y<.237) {
        for(int i=0;i<8;i++){
            float j=float(i), rnd=hash(vec2(j,seed+42.));
            vec2 root=vec2((j-3.5)*.089+.026*rnd,.021+.085*rnd);
            float h=(.051+.143*rnd)*burn*flameSize*(1.+.19*sin(phase+j));
            c+=plume(pan-root,.011+.014*rnd,max(.006,h),.68*sin(j),
                     phase*(1.3+rnd)+j,true)*burn*.97;
        }
    }
    float bars=abs(fract((pan.x+.21*pan.y)*11.)-.5)/11.-.0075;
    float front=box(pan+vec2(0.,.119),vec2(.416,.075),.027);
    float rail=min(abs(pan.y+.079),abs(pan.y+.167))-.011;
    float grate=max(front,min(bars,rail));
    c=mix(c,metal(grate,grit,power)+amber*power*.30*exp(-abs(grate+.003)*350.),mask(grate));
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
