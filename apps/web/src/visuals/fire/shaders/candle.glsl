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
    vec3 pane=vec3(.048,.069,.096)*(.39+.61*cloud(window*6.))*cover(glass,.015);
    vec3 frame=vec3(.027,.024,.027)+key*.14*edge(glass-.023,100.);
    c=mix(c,mix(pane,frame,cover(sash,.009)),cover(glass-.027,.011));

    float rear=-.198+.036*p.x;
    float lip=-.377+.075*p.x;
    if(p.y<rear+.009) {
        float run=rear-p.y;
        vec2 wood=vec2(p.x/(1.1+run),run*1.48-p.x*.21);
        vec3 oak=timber(wood)*(.65+.37*noise(wood*vec2(18.,76.)));
        float seams=edge(fract(wood.y*8.6)-.5,153.);
        float shadow=1.-.82*exp(-sq(p.x/.144)-sq((p.y+.247)/.035));
        vec3 sheen=warm((p-vec2(lean*.3,-.24))*vec2(3.4,8.0),.43)*(1.-.52*gutter);
        c=mix(c,oak*(vec3(.104,.09,.09)+1.55*sheen*shadow)*(.99-.49*seams),cover(p.y-rear,.009));
        c*=1.-.72*cover(p.y-lip,.0045);
        c+=oak*sheen*edge(p.y-lip,198.)*.76;
    }

    float saucer=oval(p-vec2(.003,-.225),vec2(.134,.029));
    float rim=oval(p-vec2(0.,-.22),vec2(.139,.021));
    float foot=oval(p-vec2(.002,-.251),vec2(.067,.016));
    float handle=abs(oval(p-vec2(.133,-.218),vec2(.057,.025)))-.0042;
    float brass=min(min(saucer,foot),handle);
    float glint=edge(rim,388.)*(.44+.56*noise(p*33.));
    vec3 patina=mix(vec3(.077,.059,.03),vec3(.28,.155,.056),grit(p));
    vec3 tray=patina*(.6+1.25*length(key))+key*vec3(1.,.65,.24)*glint*3.2;
    tray*=1.-.71*exp(-sq(p.x/.073)-sq((p.y+.229)/.009));
    c=mix(c,tray,cover(brass,.0024));

    float top=-.019+.004*sin(p.x*125.)+.003*noise(p*59.);
    float radius=.049+.0025*noise(vec2(8.,p.y*88.));
    float wax=max(abs(p.x)-radius,max(p.y-top,-p.y-.225));
    wax=min(wax,oval(p-vec2(0.,-.019),vec2(.049,.010)));
    float roundness=sqrt(max(0.,1.-sq(p.x/radius)));
    float wickWell=exp(-sq(p.x/.014)-sq((p.y+.019)/.006));
    float drips=edge(p.x+.031+.005*sin(p.y*26.),290.)*smoothstep(-.15,-.045,p.y)
        +.56*edge(p.x-.033+.004*sin(p.y*42.),420.)*smoothstep(-.102,-.044,p.y);
    float waxLight=exp(8.7*min(0.,p.y))*(.32+.68*roundness);
    vec3 ivory=vec3(.24,.191,.131)*(.43+.28*roundness+.25*grit(p));
    ivory+=vec3(1.,.52,.194)*fire.y*waxLight*(1.71+.28*drips)*(1.-.48*gutter);
    ivory+=vec3(.09,.053,.027)*edge(p.y-top,151.);
    c=mix(c,ivory*(1.-.64*wickWell),cover(wax,.0017));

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
    float foreground=oval(p+vec2(.54,.42),vec2(.237,.205));
    c=mix(c,vec3(.019,.018,.021)+key*.10*edge(foreground,29.),cover(foreground,.034));
    finishScene(c);
}
