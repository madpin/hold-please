#define HAS_SURROUND
vec3 surround(vec2 p) {
    float power=heat*lightPulse(1.1);
    vec3 c=cabin(p,power*.52);
    float plaster=box(p-vec2(0.,.26),vec2(.537,.59),.009);
    float bounced=blob(p-vec2(0.,.182),vec2(2.2,3.8));
    vec3 wall=vec3(.040,.045,.055)+amber*power*bounced*.17;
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
        for(int i=0;i<9;i++){
            float j=float(i);
            float x=(j-4.)*.079;
            float rnd=hash(vec2(j,seed+21.));
            float t=phase*(1.14+.24*rnd)+j*1.1;
            float h=(.096+.102*rnd)*(.37+.86*burn)*flameSize*(1.+.09*sin(t));
            vec2 q=p-vec2(x,-.041);
            cavity+=plume(q,.029+.012*rnd,h,.40*sin(j),t,true)*burn;
            cavity+=vec3(.038,.23,.91)*burn*blob(q,vec2(65.,138.));
        }
        cavity=logSurface(p,cavity,vec2(-.345,-.067),vec2(.115,-.085),.036,power*.9,true);
        cavity=logSurface(p,cavity,vec2(.023,-.075),vec2(.332,-.054),.031,power*.72,true);
        cavity=logSurface(p,cavity,vec2(-.098,-.067),vec2(.109,-.035),.025,power*.82,true);
        float lip=abs(p.y+.119);
        cavity+=amber*.19*power*exp(-lip*118.);
    }
    slab=mix(slab,cavity,mask(face));
    return mix(c,slab,mask(frame));
}
