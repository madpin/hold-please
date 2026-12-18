#define HAS_SURROUND
vec3 surround(vec2 p) {
    float power=heat*lightPulse(3.1);
    float spill=power*mix(.63,1.58,door);
    vec3 c=cabin(p,spill);
    float grit=noise(p*245.);
    float pipe=box(p-vec2(.031,.37),vec2(.073,.29),.014);
    float curvature=sqrt(max(0.,1.-pow((p.x-.031)/.073,2.)));
    float join=exp(-abs(fract((p.y+.04)*5.5)-.08)*47.);
    vec3 flue=metal(pipe,grit,power*.3)+vec3(.066,.055,.049)*curvature
              +vec3(.076,.047,.03)*join*curvature;
    c=mix(c,flue,mask(pipe));
    c+=amber*power*.033*blob(p-vec2(.018,.285),vec2(4.,4.));
    float stone=box(p-vec2(.012,-.238),vec2(.435,.066),.025);
    c=mix(c,vec3(.027,.031,.040)+amber*spill*(.08+.11*grit)
            +vec3(.052)*exp(-abs(stone+.004)*183.),mask(stone));
    c*=1.-.77*blob(p-vec2(.017,-.199),vec2(3.4,23.));
    for(int i=0;i<2;i++){
        float x=i==0?-.239:.259;
        float foot=line(p,vec2(x,-.145),vec2(x+sign(x)*.027,-.224))-.023;
        c=mix(c,metal(foot,grit,power*.5),mask(foot));
    }
    float side=box(vec2(p.x-.094,p.y-.035-.20*p.x),vec2(.247,.177),.028);
    c=mix(c,metal(side,grit,power*.33),mask(side));
    float body=box(p-vec2(-.017,.02),vec2(.29,.194),.031);
    float rim=exp(-abs(body+.023)*162.);
    vec3 iron=metal(body,grit,power)+rim*vec3(.091,.078,.069)
             +vec3(.33,.061,.022)*smoothstep(.50,1.,burn)*blob(p,vec2(4.5,8.));
    iron+=amber*.077*power*blob(p-vec2(-.015,-.094),vec2(4.,11.));
    c=mix(c,iron,mask(body));
    float opening=box(p-vec2(-.024,.025),vec2(.216,.130),.027);
    if(opening<.004) {
        vec2 q=p+vec2(.020,.068);
        q.x+=haze*.008*sin(p.y*79.-phase*4.+noise(p*44.)*3.);
        vec3 fire=vec3(.015,.006,.005)+amber*power*.25*blob(q,vec2(3.8,11.));
        for(int i=0;i<5;i++){
            float j=float(i);
            float rnd=hash(vec2(j,seed));
            vec2 root=vec2((j-2.)*.069,-.010+ .014*rnd);
            float t=phase*(2.2+rnd)+j*2.7;
            float tall=(.12+.117*rnd)*flameSize*(.36+.99*burn)*(1.+.17*sin(t));
            fire+=burn*1.17*plume(q-root,.041+.024*rnd,tall,.45*sin(j*4.),t,false);
        }
        fire=logSurface(p,fire,vec2(-.171,-.052),vec2(.140,-.068),.027,heat*.76,false);
        fire=logSurface(p,fire,vec2(-.138,-.077),vec2(.116,-.032),.019,heat*.63,false);
        if(sparks>0.) {
            for(int i=0;i<12;i++){
                float h=hash(vec2(float(i),seed+92.));
                float a=fract(phase*(.61+h*.89)+h*13.);
                vec2 pos=vec2((h-.5)*.30+sin(a*4.+h*20.)*.027,-.064+a*.18);
                vec2 d=(p-pos)*vec2(470.,mix(440.,150.,h*h*h));
                fire+=amber*burn*sparks*exp(-dot(d,d))*pow(1.-a,2.)*(.25+3.*pow(h,5.));
            }
        }
        float mist=noise(q*vec2(19.,23.)+vec2(0.,-phase*.43));
        fire+=amber*smoke*.042*mist*smoothstep(.03,.16,q.y);
        c=mix(c,fire,mask(opening));
    }
    float swing=cos(door*2.08);
    float span=.245*(swing<0.?-1.:1.)*max(.028,abs(swing));
    vec2 g=vec2((p.x+.270-span)/span,p.y-.027+sin(door*2.08)*.045*(1.+(p.x+.270-span)/span));
    float panel=box(g,vec2(1.,.153),.034);
    if(panel<.006){
        float glass=box(g,vec2(.88,.128),.025);
        float soot=noise(vec2(g.x*18.,g.y*15.))*.72+grit*.28;
        float veil=smoothstep(-.075,.127,g.y)*(.24+.54*soot);
        float reflection=blob(g-vec2(.33,.059),vec2(2.4,12.))
                       *(1.-smoothstep(.030,.065,abs(fract((g.y+g.x*.051)*10.)-.46)));
        vec3 pane=c*mix(.79,.34,veil)+vec3(.125,.166,.212)*reflection*.64
                   +amber*power*.092*soot;
        pane=mix(pane,vec3(.029,.033,.039)+pane*.45,door*.62);
        c=mix(c,mix(metal(panel,grit,power),pane,mask(glass)),mask(panel));
        c+=vec3(.060,.049,.043)*exp(-abs(glass)*360.);
    }
    float handleX=-.270+2.*span;
    float handle=line(p,vec2(handleX-.013,.025),vec2(handleX+.046,.041))-.010;
    c=mix(c,metal(handle,grit,power)+vec3(.045,.037,.028),mask(handle));
    for(int i=0;i<6;i++){
        float j=float(i);
        float x=-.117+j*.041;
        float vent=box(p-vec2(x,-.136),vec2(.012,.006),.004);
        c=mix(c,vec3(.009,.007,.008)+amber*power*.12,mask(vent));
    }
    if(p.x<-.39 && p.y<-.105) {
        for(int i=0;i<7;i++){
            float j=float(i);
            vec2 a=vec2(-.74+mod(j,3.)*.087+.041*floor(j/3.),-.222+.047*floor(j/3.));
            c=logSurface(p,c,a,a+vec2(.115,.023),.036,spill*.37,false);
        }
    }
    float axe=line(p,vec2(-.51,-.238),vec2(-.63,.092))-.012;
    float head=box(vec2(p.x+.646,p.y-.063-.47*(p.x+.646)),vec2(.055,.032),.014);
    c=mix(c,metal(min(axe,head),grit,power*.55),mask(min(axe,head)));
    return c;
}
