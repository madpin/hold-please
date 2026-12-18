#define HAS_SURROUND
vec3 surround(vec2 p) {
    float power=heat*lightPulse(1.1);
    vec3 c=cabin(p,power*1.52);
    float plaster=box(p-vec2(0.,.34),vec2(.537,.58),.009);
    float bounced=blob(p-vec2(0.,.182),vec2(2.2,3.8));
    vec3 wall=vec3(.040,.045,.055)+amber*power*bounced*.37;
    wall*=.85+.22*noise(p*104.);
    wall+=vec3(.047,.036,.031)*exp(-abs(plaster+.009)*148.);
    c=mix(c,wall,mask(plaster));
    float frame=box(p-vec2(0.,.049),vec2(.467,.279),.010);
    if(frame>.010) return c;
    float fine=noise(p*201.);
    float slate=noise(vec2(p.x*11.+p.y*5.,p.y*61.));
    float face=box(p-vec2(0.,.053),vec2(.410,.193),.008);
    vec3 slab=(vec3(.064,.071,.084)+amber*power*.15*blob(p,vec2(2.4,4.2)))
             *(.58+.26*slate+.19*fine);
    slab+=vec3(.082,.083,.086)*exp(-abs(frame+.007)*190.);
    slab+=vec3(.134,.10,.079)*exp(-abs(face-.006)*165.)*power;
    float tile=abs(fract((p.y+.22)*13.)-.5);
    slab*=.76+.24*smoothstep(.006,.026,tile);
    vec3 cavity=vec3(.010,.012,.020)+amber*.17*power*blob(p,vec2(2.7,7.));
    cavity+=vec3(.019,.046,.16)*burn*blob(p+vec2(0.,.025),vec2(2.3,18.));
    if(face<.005){
        float recess=box(p-vec2(.007,.062),vec2(.358,.151),.003);
        float side=smoothstep(-.006,.032,recess);
        vec2 brick=p*vec2(9.,24.);
        brick.x+=floor(brick.y)*.5;
        vec2 seam=min(fract(brick),1.-fract(brick));
        float joint=smoothstep(.011,.072,min(seam.x*2.,seam.y));
        float wash=blob(p-vec2(0.,-.052),vec2(2.5,6.1));
        cavity=(vec3(.039,.039,.045)+amber*power*(.08+.39*wash))*(.44+.40*joint+.16*fine);
        cavity=mix(cavity,vec3(.033,.035,.043)+amber*power*wash*(.19+.23*slate),side);
        cavity*=1.-.56*exp(-abs(recess)*102.);
        float sand=box(p-vec2(0.,-.085),vec2(.363,.043),.022);
        float beads=noise(p*vec2(194.,328.));
        vec3 granules=vec3(.093,.069,.056)+power*vec3(1.05,.27,.055)*pow(beads,3.);
        cavity=mix(cavity,granules,mask(sand));
        float manifold=box(p-vec2(0.,-.057),vec2(.344,.011),.008);
        cavity=mix(cavity,metal(manifold,fine,power),mask(manifold));
        cavity+=vec3(.099,.15,.78)*burn*blob(vec2(p.x,p.y+.043),vec2(3.2,68.));
        for(int i=0;i<14;i++){
            float j=float(i);
            float rnd=hash(vec2(j,seed+21.));
            float x=(j-6.5)*.049+(rnd-.5)*.018;
            float t=phase*(.74+.55*rnd)+j*1.31;
            float h=(.058+.146*rnd)*(.38+.93*burn)*flameSize*(1.+.14*sin(t));
            vec2 q=p-vec2(x,-.053+.005*rnd);
            cavity*=1.-.71*blob(q,vec2(157.,223.));
            cavity+=plume(q,.028+.020*rnd,h,.64*sin(j),t,true)*burn*1.48;
        }
        cavity*=1.-.66*blob(p-vec2(.017,-.094),vec2(3.6,43.));
        cavity=logSurface(p,cavity,vec2(-.317,-.087),vec2(.071,-.094),.022,power,true);
        cavity=logSurface(p,cavity,vec2(.069,-.094),vec2(.304,-.057),.026,power,true);
        cavity=logSurface(p,cavity,vec2(-.114,-.104),vec2(.075,-.061),.018,power,true);
        float lip=abs(p.y+.119);
        cavity+=amber*.19*power*exp(-lip*118.);
    }
    slab=mix(slab,cavity,mask(face));
    return mix(c,slab,mask(frame));
}
