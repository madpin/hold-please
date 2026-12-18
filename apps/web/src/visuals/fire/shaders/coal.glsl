#define HAS_SURROUND
vec3 coals(vec2 p,float power) {
    vec2 q=vec2(p.x,p.y*1.64)*19.;
    vec2 id=floor(q), f=fract(q);
    vec2 nearest=vec2(8.);
    vec2 cell=vec2(0.);
    float first=30., second=30.;
    for(int y=-1;y<=1;y++){
        for(int x=-1;x<=1;x++){
            vec2 g=vec2(x,y);
            vec2 key=id+g+seed;
            vec2 r=g+.24+.52*vec2(hash(key),hash(key+12.7))-f;
            float d=dot(r,r);
            second=min(second,max(first,d));
            if(d<first){first=d;nearest=r;cell=key;}
        }
    }
    float crust=second-first;
    float rough=noise(q*6.4);
    float fissure=1.-smoothstep(.011,.102,crust+.13*(rough-.5));
    float heatCell=hash(cell+48.)*mix(.26,1.,noise(q*.22));
    float ash=smoothstep(.53,.87,rough+.28*(1.-heatCell));
    float face=max(0.,.68+nearest.y*.62-nearest.x*.27);
    vec3 surface=(vec3(.021,.017,.017)+ash*vec3(.27,.26,.24))
                *face*(.45+.73*rough);
    surface+=amber*power*(.14+.85*heatCell)*vec3(.57,.30,.15)*face;
    vec3 magma=mix(vec3(.81,.078,.011),vec3(3.1,1.07,.15),heatCell);
    return surface+magma*fissure*power*(.16+1.57*heatCell)*(.51+.49*rough);
}

vec3 surround(vec2 p) {
    float power=heat*lightPulse(1.45);
    vec3 c=cabin(vec2(p.x-.02,p.y*.52-.31),power*.58);
    vec2 pan=vec2(p.x+.24*p.y,p.y-.137*p.x);
    float slab=box(pan+vec2(0.,.066),vec2(.58,.278),.088);
    float textureValue=noise(p*126.);
    vec3 stone=(vec3(.030,.036,.046)+amber*.19*power*blob(p,vec2(1.8,4.)))
              *(.61+.65*textureValue);
    stone+=vec3(.065,.060,.057)*exp(-abs(slab+.012)*110.);
    c=mix(c,stone,mask(slab));
    c*=1.-.81*blob(pan+vec2(0.,.163),vec2(2.4,7.));
    float bowl=box(pan+vec2(0.,.040),vec2(.438,.186),.081);
    c=mix(c,metal(bowl,textureValue,power),mask(bowl));
    float bed=box(pan-vec2(0.,.019),vec2(.400,.119),.077);
    if(bed<.007){
        vec2 warp=pan+vec2(sin(pan.y*141.-phase*4.+noise(pan*29.)*5.),sin(pan.x*80.+phase*2.6))*.004*haze;
        vec3 fuel=coals(warp,power);
        fuel*=.56+.44*smoothstep(0.,.077,-bed);
        c=mix(c,fuel,mask(bed));
    }
    if(abs(pan.x)<.38 && pan.y>-.025 && pan.y<.237) {
        for(int i=0;i<7;i++) {
            float j=float(i);
            float rnd=hash(vec2(j,seed+42.));
            vec2 root=vec2((j-3.)*.104+.024*rnd,.020+.057*rnd);
            float t=phase*(1.31+rnd)+j;
            float h=(.046+.097*rnd)*burn*flameSize*(1.+.22*sin(t));
            c+=plume(pan-root,.024+rnd*.016,max(.007,h),.23,t, rnd>.73)*burn*.69;
        }
    }
    float bars=abs(fract((pan.x+.14*pan.y)*15.)-.5)/15.-.007;
    float front=box(pan+vec2(0.,.112),vec2(.420,.083),.048);
    float rail=min(abs(pan.y+.072),abs(pan.y+.167))-.012;
    float grate=max(front,min(bars,rail));
    c=mix(c,metal(grate,textureValue,power*1.1),mask(grate));
    c+=amber*.14*power*exp(-abs(bed)*159.);
    for(int i=0;i<2;i++) {
        float x=i==0?-.467:.467;
        float handle=abs(length((pan-vec2(x,-.038))*vec2(1.,1.62))-.061)-.008;
        c=mix(c,metal(handle,textureValue,power*.62),mask(handle));
    }
    return c;
}
