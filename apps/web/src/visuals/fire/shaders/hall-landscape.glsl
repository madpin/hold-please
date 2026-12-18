float archway(vec2 p,float width,float spring) {
    return length(vec2(p.x,max(p.y-spring,0.)*.83))-width;
}
vec3 masonry(vec2 p,vec2 spacing,vec3 key) {
    float rough=grit(p);
    vec2 q=p+.012*(vec2(noise(p*25.),noise(p*29.+31.))-.5)+.003*rough;
    float v=q.y/spacing.y+.12*noise(vec2(q.x*4.,q.y*2.));
    float course=floor(v);
    float blockWidth=.66+.74*hash(vec2(course,63.));
    float x=q.x/(spacing.x*blockWidth)+.51*course+.39*hash(vec2(course,44.));
    x+=.19*noise(vec2(x*.55,course));
    vec2 cell=vec2(x,v);
    vec2 local=fract(cell)-.5;
    vec2 joint=(.5-abs(local))*spacing;
    float stone=hash(floor(cell));
    float m=min(joint.x,joint.y)+.004*(rough-.54);
    float face=smoothstep(.001,.010+.007*stone,m);
    float shoulder=1.-smoothstep(.004,.028,m);
    vec2 relief=sign(local)*shoulder*(.41+.34*rough);
    vec3 normal=normalize(vec3(relief.x,relief.y,1.));
    float facing=.48+.68*max(0.,dot(normal,normalize(vec3(-.25,-.43,.88))));
    float gritWash=.35+.44*rough+.21*noise(q*12.);
    vec3 rock=mix(vec3(.24,.225,.21),vec3(.64,.53,.44),stone);
    rock*=.65+.65*gritWash+.23*noise(q*vec2(34.,103.));
    vec3 mortar=mix(vec3(.075,.064,.059),vec3(.29,.24,.191),noise(q*34.));
    mortar*=.62+.49*smoothstep(-.001,.008,m);
    return mix(mortar,rock,face)*(vec3(.105,.116,.14)+key*facing);

}

vec3 stoneHall(vec2 p,vec2 lamp,float floorLine) {
    vec2 wall=p+vec2(.09*p.y,.032*p.x);
    vec2 lampWall=wall-lamp;
    vec3 key=warm(lampWall*vec2(3.2,2.4),.45)*2.1;
    vec3 c=masonry(wall,vec2(.183,.082),key);
    float distant=smoothstep(.31,.91,length(wall-lamp)*1.21);
    vec3 farStone=vec3(.061,.067,.080)*(.58+.62*cloud(wall*6.));
    c=mix(c,farStone+key*.18,.55*distant);
    float vault=smoothstep(.23,.71,wall.y+.28*sq(wall.x-.34));
    c*=1.-.81*vault;
    vec2 arch=wall-vec2(mix(.46,.64,smoothstep(.55,1.3,view.x/view.y)),.008);
    float opening=archway(arch,.192,.19);
    float portal=cover(opening,.003)*smoothstep(floorLine-.007,floorLine+.006,p.y);
    if(portal>.001) {
        vec2 q=arch+vec2(.073,-.026);
        float farArch=archway(q,.100,.128);
        vec3 back=masonry(arch*1.35,vec2(.16,.077),key*.13)*.38;
        vec3 sky=mix(vec3(.112,.176,.250),vec3(.038,.064,.115),smoothstep(-.17,.29,q.y));
        sky*=.74+.39*cloud(q*vec2(9.,17.));
        vec2 moon=q-vec2(-.044,.146);
        sky+=vec3(.102,.153,.214)*fall(moon*vec2(31.,33.));
        float bars=cover(abs(q.x+.026)-.004,.003)+cover(abs(q.x-.052)-.003,.003);
        back=mix(back,sky*(1.-.60*bars),cover(farArch,.011));
        float jamb=1.-smoothstep(.004,.087,-opening);
        vec3 returnLight=vec3(.045,.074,.115)*exp(-14.*abs(opening+.021));
        vec3 returnStone=masonry(arch,vec2(.11,.068),.71*key)+returnLight;
        c=mix(c,mix(back,returnStone,jamb*.97),portal);

    }
    float surround=cover(abs(opening-.036)-.031,.003)*smoothstep(floorLine-.01,floorLine+.014,p.y);
    vec2 joints=arch.y>.19?vec2(atan(arch.y-.19,arch.x)*4.1,opening*12.):
                              vec2(arch.y*12.6,opening*12.);
    float mortar=smoothstep(.007,.064,abs(fract(joints.x)-.5));
    float archShadow=edge(opening-.072,113.);
    float curved=clamp(.65+.7*(arch.y-.19)-.9*arch.x,.31,1.20);
    vec3 stone=vec3(.39,.313,.244)*(.53+.45*grit(wall)+.31*hash(floor(joints)))*curved;
    c*=1.-.29*archShadow;
    c=mix(c,stone*(vec3(.11,.11,.13)+key)*(mortar*.74+.26)+key*.31*edge(opening-.009,116.),surround);
    vec2 banner=wall-vec2(mix(.235,.346,smoothstep(.55,1.3,view.x/view.y)),.29);
    float cloth=max(abs(banner.x)-.054,max(banner.y-.141,-banner.y-.126+.69*abs(banner.x)));
    float folds=.67+.26*cos(banner.x*189.+noise(banner*24.)*2.);
    float embroidery=edge(abs(banner.x)-.046,370.)+
        edge(abs(banner.x)+abs(banner.y-.019)*.76-.026,325.);
    vec3 textile=(vec3(.18,.034,.058)*folds+vec3(.29,.156,.054)*embroidery*.47)*
        (vec3(.17,.18,.23)+key*.85);
    c*=1.-.49*cover(cloth-.009,.012);
    c=mix(c,textile,cover(cloth,.0027));
    float rod=segment(banner,vec2(-.076,.143),vec2(.075,.143))-.004;
    c=mix(c,metal(wall,rod,length(key)),cover(rod,.002));
    vec2 badge=wall-vec2(-.37,.155);
    float shield=max(oval(badge,vec2(.061,.083)),abs(badge.x)*.89-badge.y-.063);
    c*=1.-.48*cover(shield-.014,.015);
    c=mix(c,metal(badge,shield,length(key)*1.25)+key*.075*edge(badge.x,43.),cover(shield,.0035));

    if(p.y<floorLine+.006) {
        float run=clamp(floorLine-p.y,0.,.9);
        float z=1./(.31+run);
        vec2 ground=vec2((p.x-.13)*z,z);
        vec3 reflection=warm(vec2((p.x-lamp.x)*2.7,run*3.7),.68)*1.6;
        vec3 flags=masonry(ground,vec2(.76,.49),reflection);
        c=mix(c,flags*(.43+.56*smoothstep(.0,.076,run)),cover(p.y-floorLine,.006));
    }
    float veil=fall((p-vec2(.57,.03))*vec2(2.6,4.0))*cloud(p*4.+vec2(9.,motion.x*.039));
    float beamX=arch.x+.066+.63*max(0.,.26-arch.y);
    float beamWidth=.049+.21*max(0.,.27-arch.y);
    float shaft=exp(-sq(beamX/beamWidth))*smoothstep(floorLine-.21,floorLine+.07,p.y)*
        (1.-smoothstep(.22,.37,arch.y));
    return c+vec3(.031,.046,.067)*veil+
        vec3(.039,.070,.119)*shaft*(.44+.56*cloud(arch*7.));
}
