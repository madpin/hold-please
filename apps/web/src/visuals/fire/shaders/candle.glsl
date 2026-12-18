void main() {
    vec2 p=scenePoint();
    float t=motion.x;
    float flutter=noise(vec2(t*2.7,17.));
    float gutter=motion.y*step(.5,1.-reduced);
    float lean=(flutter-.48)*.028+.092*gutter;
    vec2 lamp=vec2(lean*.53,.064);
    vec3 key=warm((p-lamp)*vec2(4.5,4.),.64)*(1.-.53*gutter);
    float plaster=cloud(p*9.)*.58+grit(p)*.42;
    vec3 c=vec3(.045,.048,.056)*(.51+.49*plaster)+
        vec3(.44,.278,.175)*key*(.23+.46*plaster);
    vec2 window=p-vec2(.55,.21);
    float glass=box(window,vec2(.235,.29));
    float sash=min(abs(window.x)-.008,abs(window.y-.07)-.007);
    float aboveHorizon=smoothstep(-.25,.25,window.y);
    vec3 sky=mix(vec3(.086,.126,.184),vec3(.029,.049,.097),aboveHorizon);
    sky*=.66+.48*cloud(window*vec2(4.,11.)+5.);
    vec2 reflected=window-vec2(-.109,-.067);
    float ghost=exp(-sq(reflected.x/.029)-sq(reflected.y/.079));
    float glow=fall(reflected*vec2(12.,8.));
    vec3 pane=(sky+fire.y*vec3(.24,.088,.023)*(.76*ghost+.38*glow*glow))*
        (1.-.25*edge(glass,86.));
    vec3 frame=vec3(.030,.027,.029)+key*.23*edge(glass-.019,136.);
    frame+=vec3(.029,.032,.041)*edge(sash-.004,180.)*cover(glass,.011);
    c=mix(c,mix(pane,frame,cover(sash,.004)),cover(glass-.027,.011));

    float rear=-.198+.036*p.x;
    float lip=-.377+.075*p.x;
    if(p.y<rear+.017) {
        float run=rear-p.y;
        vec2 wood=vec2(p.x/(1.1+run),run*1.48-p.x*.21);
        vec3 oak=timber(wood)*(.65+.37*noise(wood*vec2(18.,76.)));
        float seams=edge(fract(wood.y*8.6)-.5,153.);
        float contact=exp(-sq((p.x-.006)/.137)-sq((p.y+.248)/.023));
        float halfDistance=length((p-vec2(lean*.41,-.224))*vec2(3.9,5.5));
        vec3 sheen=fire.y*vec3(1.,.51,.242)/(1.+halfDistance*halfDistance*2.35);
        sheen*=1.-.52*gutter;
        vec3 top=oak*(vec3(.046,.044,.052)+2.32*sheen*(1.-.82*contact))*(1.-.31*seams);
        vec3 apron=oak*(vec3(.038,.033,.034)+.42*sheen);
        vec3 table=mix(top,apron,cover(p.y-lip,.023));
        table+=oak*sheen*edge(p.y-lip,71.)*.19;
        c=mix(c,table,cover(p.y-rear,.017));
    }

    float saucer=oval(p-vec2(.003,-.226),vec2(.128,.026));
    float well=oval(p-vec2(.003,-.219),vec2(.104,.015));
    float foot=oval(p-vec2(.002,-.251),vec2(.061,.012));
    float handle=abs(oval(p-vec2(.128,-.223),vec2(.049,.018)))-.004;
    float brass=min(min(saucer,foot),handle);
    float polish=.15+.85*exp(-sq((p.x+.032)/.059))*smoothstep(-.255,-.225,p.y);
    float glint=(edge(saucer+.002,426.)*.63+edge(well,267.)*.37)*polish;
    vec3 patina=mix(vec3(.064,.046,.023),vec3(.24,.133,.051),grit(p));
    vec3 tray=patina*(.6+1.12*length(key))+key*vec3(1.,.65,.24)*glint*2.14;
    tray*=1.-.73*exp(-sq(p.x/.069)-sq((p.y+.229)/.009));
    c=mix(c,tray,cover(brass,.0024));

    float top=-.019+.004*sin(p.x*125.)+.003*noise(p*59.);
    float radius=.049+.0025*noise(vec2(8.,p.y*88.));
    float wax=max(abs(p.x)-radius,max(p.y-top,-p.y-.225));
    float crown=oval(p-vec2(0.,-.019),vec2(.049,.011));
    float melt=segment(p,vec2(.038,-.023),vec2(.036,-.104))-.0046;
    float drop=oval(p-vec2(.035,-.106),vec2(.0075,.015));
    float drip=min(melt,drop);
    wax=min(min(wax,crown),drip);
    float roundness=sqrt(max(0.,1.-sq(p.x/radius)));
    float wickWell=exp(-sq(p.x/.014)-sq((p.y+.017)/.006));
    float transmission=exp(17.5*min(0.,p.y+.018));
    float rim=transmission*edge(p.x+radius,115.)+.51*edge(crown,251.);
    float specular=exp(-sq((p.x+.023+.002*noise(p*64.))/.005))*
        smoothstep(-.188,-.123,p.y)*(1.-smoothstep(-.061,-.019,p.y));
    vec3 ivory=vec3(.21,.153,.104)*(.40+.41*roundness+.17*grit(p));
    ivory+=vec3(1.0,.37,.075)*fire.y*transmission*(1.73+.62*rim)*(1.-.48*gutter);
    ivory+=vec3(.23,.144,.082)*specular+vec3(.16,.097,.045)*rim;
    ivory*=1.-.28*edge(drip-.002,303.)*smoothstep(.021,.058,-p.y);
    ivory+=vec3(.28,.183,.105)*edge(drip+.002,395.)*cover(abs(p.x-.032)-.005,.003);
    c=mix(c,ivory*(1.-.54*wickWell),cover(wax,.0017));

    float wick=segment(p,vec2(-.002,-.019),vec2(.008,.015))-.0026;
    c=mix(c,vec3(.06,.029,.016)+vec3(.87,.19,.023)*edge(p.y-.013,210.)*fire.x,cover(wick,.0012));
    float height=(.118+.064*fire.x+.034*fire.z)*(1.-.67*gutter)*(.91+.14*flutter);
    float y=(p.y-.005)/height;
    float bend=clamp(y,0.,1.2);
    float x=p.x-.008-lean*bend*bend;
    float width=(.025+.012*fire.x)*sqrt(max(0.,y))*(1.-clamp(y,0.,1.));
    float silhouette=max(abs(x)-width,max(-y*.045,(y-1.)*.045));
    float alpha=cover(silhouette,.0021+.0018*bend);
    float core=cover(abs(x+.002)-width*.50,.004);
    vec3 flame=temperature(.52+.45*core)*(1.-.31*bend);
    float blue=(1.-smoothstep(.025,.18,y))*fuel.y;
    flame=mix(flame,vec3(.20,.36,1.73),blue*.86);
    float halo=fall((p-lamp)*vec2(25.,18.));
    c+=vec3(.43,.146,.039)*fire.x*halo*halo*(1.-.58*gutter);
    c=mix(c,flame*min(1.,fire.x*4.5),alpha*min(1.,fire.x*10.));

    float rise=max(0.,p.y-height*.44);
    float drift=.026*sin(26.*rise-t*1.5)+.044*sin(11.*rise-t*.83)+.19*rise;
    float smoke=exp(-sq((p.x-drift)/(.007+.044*rise)))*smoothstep(.0,.057,rise)*
        exp(-6.*rise)*cloud(vec2(p.x*73.,rise*28.-t*2.));
    c+=vec3(.24,.23,.22)*smoke*gutter*detail.y*.65;
    finishScene(c);
}
