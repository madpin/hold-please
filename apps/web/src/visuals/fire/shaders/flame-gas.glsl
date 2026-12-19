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
        vec2 brick=vec2(p.x+.51*sign(p.x)*max(0.,abs(p.x)-.32),p.y)*vec2(7.7,17.);
        brick.x+=floor(brick.y)*.5;
        vec2 seam=min(fract(brick),1.-fract(brick));
        float joint=smoothstep(.011,.072,min(seam.x*2.,seam.y));
        float wash=blob(p-vec2(0.,-.052),vec2(2.5,6.1));
        cavity=(vec3(.039,.039,.045)+amber*power*(.08+.39*wash))*(.44+.40*joint+.16*fine);
        cavity=mix(cavity,vec3(.033,.035,.043)+amber*power*wash*(.19+.23*slate),side);
        float underside=exp(-fract(brick.y)*13.);
        float roughness=.56+.44*noise(floor(brick)+seed);
        cavity+=amber*power*wash*roughness*(.56*underside+.11*exp(-seam.x*19.))*joint;
        cavity*=1.-.56*exp(-abs(recess)*102.);
        vec2 panUV=vec2(p.x/(1.-.94*(p.y+.08)),p.y+.083);
        float pan=box(panUV,vec2(.381,.050),.011);
        cavity=mix(cavity,metal(pan,fine,power)+amber*power*.18*exp(-abs(pan+.004)*153.),mask(pan));
        float sand=box(p-vec2(0.,-.085),vec2(.363,.043),.022);
        float beads=noise(p*vec2(194.,328.));
        vec3 granules=vec3(.093,.069,.056)+power*vec3(1.05,.27,.055)*pow(beads,3.);
        cavity=mix(cavity,granules,mask(sand));
        float manifold=box(p-vec2(0.,-.057),vec2(.344,.011),.008);
        cavity=mix(cavity,metal(manifold,fine,power),mask(manifold));
        cavity+=vec3(.099,.15,.78)*burn*blob(vec2(p.x,p.y+.043),vec2(3.2,68.));
        // A shared reaction sheet entrains adjacent ports into wider wandering jets.
        vec2 jet=p-vec2(0.,-.050);
        float envelope=1.-smoothstep(.306,.350,abs(jet.x));
        if(jet.y>-.005 && envelope>.001){
            float advect=phase*.64;
            vec2 flow=vec2(jet.x*18.+seed*.09,jet.y*10.-advect);
            float roll=noise(flow);
            float drift=jet.y*(.38*sin(jet.x*17.+advect)+1.08*(roll-.5));
            float port=(jet.x+drift)*23.;
            float ports=.5+.5*cos(port*6.283);
            float fold=noise(flow*vec2(2.7,1.9)+vec2(3.9*roll,-.34*advect));
            float crease=mix(ports,smoothstep(.22,.77,fold),smoothstep(.007,.077,jet.y));
            float root=noise(vec2(port*.40,advect*.29));
            float height=(.053+.199*root*root+.057*crease)*flameSize*(.33+burn);
            float h=jet.y/max(.012,height);
            float curl=noise(flow*2.35+vec2(2.6*roll,-advect*.48));
            float density=(1.-smoothstep(.24,1.28,h+.84*(curl-.53)))
                         *smoothstep(-.004,.012,jet.y)*(.14+.86*crease)*(.42+.70*fold);
            float core=exp(-abs(jet.y-.011)*75.)*(.25+.75*crease);
            vec3 tip=mix(vec3(1.71,.29,.037),vec3(3.35,1.47,.38),curl);
            cavity+=envelope*burn*(core*vec3(.11,.38,1.84)+density*
                    mix(vec3(.18,.26,1.28),tip,smoothstep(.011,.046,jet.y)));
        }
        cavity*=1.-.72*blob(p-vec2(.007,-.103),vec2(3.7,48.));
        cavity=logSurface(p,cavity,vec2(-.302,-.090),vec2(-.035,-.071),.034,power,true);
        cavity=logSurface(p,cavity,vec2(.034,-.087),vec2(.308,-.060),.030,power,true);
        cavity=logSurface(p,cavity,vec2(-.106,-.105),vec2(.092,-.069),.023,power,true);
        if(smoke>0.){
            vec2 q=vec2(p.x,p.y+.04);
            float h=clamp(q.y/.26,0.,1.);
            vec2 flow=vec2(q.x*7.+seed*.05,q.y*4.-phase*.3);
            float n=noise(flow);
            float fold=noise(flow*1.8+vec2(2.1*n,phase*.06));
            float body=exp(-pow(q.x/.30,2.))*smoothstep(.02,.20,q.y)*(1.-smoothstep(.55,1.,h));
            float veil=body*smoothstep(.30,.82,.55*n+.55*fold);
            cavity=mix(cavity,vec3(.040,.044,.056)+power*vec3(.20,.12,.10)*(1.-h),clamp(smoke*3.2*veil,0.,.7));
        }
        if(sparks>0.){
            float count=12.*clamp(sparks/.20,0.,1.);
            for(int i=0;i<12;i++){
                float h=hash(vec2(float(i),seed+53.));
                float seen=clamp(count-float(i),0.,1.);
                if(seen<=0.) break;
                float a=fract(phase*(.34+h*.46)+h*9.);
                vec2 pos=vec2((h-.5)*.50+sin(a*5.+h*13.)*.02*a,-.016+a*.215);
                vec2 d=(p-pos)*vec2(325.,mix(310.,190.,h));
                cavity+=vec3(1.,.47,.19)*burn*seen*exp(-dot(d,d))
                    *smoothstep(0.,.06,a)*(1.-smoothstep(.80,1.,a))*(.36+.44*h);
            }
        }
        float lip=abs(p.y+.119);
        cavity+=amber*.19*power*exp(-lip*118.);
    }
    slab=mix(slab,cavity,mask(face));
    return mix(c,slab,mask(frame));
}
