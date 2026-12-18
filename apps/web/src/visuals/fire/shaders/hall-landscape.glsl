float archway(vec2 p,float width,float spring) {
    return length(vec2(p.x,max(p.y-spring,0.)*.83))-width;
}
vec3 litMasonry(vec2 p,vec2 spacing,vec3 key,vec2 toLight,float focus) {
    float rough=grit(p);
    vec2 q=p+.010*(vec2(noise(p*25.),noise(p*29.+31.))-.5);
    float v=q.y/spacing.y+.14*noise(vec2(q.x*4.,q.y*2.));
    float course=floor(v);
    float blockWidth=.66+.74*hash(vec2(course,63.));
    float x=q.x/(spacing.x*blockWidth)+.51*course+.39*hash(vec2(course,44.));
    x+=.24*noise(vec2(x*.55,course));
    vec2 cell=vec2(x,v);
    vec2 id=floor(cell);
    vec2 local=fract(cell)-.5;
    float stone=hash(id);
    vec2 halfSize=vec2(.5-.036*stone,.5-.043*hash(id+17.));
    vec2 joint=(halfSize-abs(local))*spacing;
    float corner=(abs(local.x)+abs(local.y)-(.88+.09*stone))*min(spacing.x,spacing.y);
    float chip=noise(p*63.+id)*(.012+.009*stone);
    float m=min(min(joint.x,joint.y),-corner)-chip*.42+.003*rough;
    float bevel=.009+.010*stone;
    float blur=mix(.008,.002,focus);
    float face=smoothstep(-blur,blur+bevel,m);
    vec2 direction=normalize(toLight+vec2(.001,.002));
    vec2 rim=vec2(1.)-smoothstep(vec2(-.005),vec2(bevel+.008),joint);
    vec2 slopes=sign(local)*rim*(.87+.82*stone);
    slopes+=.42*local+.16*(vec2(rough,noise(p*54.))-.5)*focus;
    vec3 n=normalize(vec3(slopes,1.));
    float incidence=max(0.,dot(n,normalize(vec3(direction,.57+.31*stone))));
    vec2 castDistance=(halfSize-local*sign(direction))*spacing;
    float shadeReach=.009+.021*stone;
    float contact=max(exp(-max(0.,castDistance.x)*83.)*abs(direction.x),
                      exp(-max(0.,castDistance.y)*73.)*abs(direction.y));
    float castShade=contact*(1.-smoothstep(.0,shadeReach,m))*(.38+.37*focus);
    float gritWash=.39+.46*rough+.15*noise(q*12.);
    vec3 rock=mix(vec3(.24,.229,.215),vec3(.62,.54,.445),stone);
    rock=mix(rock,rock*vec3(.78,1.02,1.13),hash(id-31.)*.51);
    rock*=.64+.57*gritWash+.23*mix(.5,noise(q*vec2(28.,93.)),focus);
    vec3 mortar=mix(vec3(.149,.125,.103),vec3(.31,.263,.211),noise(q*32.));
    vec3 base=mix(mortar,rock,face);
    return base*(vec3(.116,.115,.132)*(1.-.41*castShade)+key*(.26+1.12*incidence)*(1.-castShade));
}
vec3 masonry(vec2 p,vec2 spacing,vec3 key) {
    return litMasonry(p,spacing,key,vec2(-.27,-.32)-p*.43,1.);
}

vec3 stoneHall(vec2 p,vec2 lamp,float floorLine) {
    vec2 wall=p+vec2(.09*p.y,.032*p.x);
    vec2 lampWall=wall-lamp;
    vec2 direction=-lampWall;
    vec3 key=warm(lampWall*vec2(3.9,3.55),.45)*2.65;
    float distant=smoothstep(.22,1.15,length(wall-lamp)*1.12);
    float focus=mix(.99,.48,distant);
    vec3 c=litMasonry(wall,vec2(.183,.082),key,direction,focus);
    float vault=smoothstep(.23,.71,wall.y+.28*sq(wall.x-.34));
    c*=1.-.81*vault;
    vec2 arch=wall-vec2(mix(.46,.64,smoothstep(.55,1.3,view.x/view.y)),.008);
    float opening=archway(arch,.192,.19);
    float portal=cover(opening,.006)*smoothstep(floorLine-.011,floorLine+.008,p.y);
    vec2 q=arch+vec2(.060,-.020);
    vec2 moonPoint=vec2(-.035,.199);
    if(portal>.001) {
        float farArch=archway(q,.099,.144);
        vec3 back=litMasonry(q*1.35,vec2(.16,.077),key*.13,-q,.21)*.51;
        vec3 sky=mix(vec3(.071,.115,.182),vec3(.027,.047,.089),smoothstep(-.17,.29,q.y));
        sky*=.84+.27*cloud(q*vec2(9.,17.));
        vec2 moon=q-moonPoint;
        float moonDisc=cover(length(moon)-.014,.004);
        float highCloud=cloud(q*vec2(18.,51.));
        sky+=vec3(.24,.34,.47)*fall(moon*vec2(16.,21.))*.44;
        sky+=vec3(.49,.65,.79)*moonDisc*(.58+.42*highCloud);
        float opacity=cover(farArch,.011);
        back=mix(back,sky,opacity);
        float jamb=1.-smoothstep(.006,.082,-opening);
        float bounce=1.-smoothstep(.005,.089,-opening);
        vec3 returnLight=vec3(.103,.178,.255)*exp(-23.*abs(opening+.023));
        returnLight*=.45+.55*fall((q-moonPoint)*vec2(3.,4.));
        vec3 returnStone=litMasonry(arch,vec2(.11,.068),.53*key,direction,.64)+returnLight*.64;
        returnStone+=vec3(.35,.133,.038)*key.r*bounce*(.74+.26*noise(arch*27.));
        c=mix(c,mix(back,returnStone,jamb*.97),portal);
        c+=portal*(hash(gl_FragCoord.xy+119.)-.5)*(.012+.006*opacity);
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
    float rod=segment(banner,vec2(-.077,.149),vec2(.076,.149))-.0047;
    vec2 hanger=vec2(abs(banner.x)-.066,banner.y-.149);
    float bracket=oval(hanger-vec2(0.,.002),vec2(.010,.019));
    float hook=abs(oval(hanger+vec2(.002,-.007),vec2(.006,.013)))-.0023;
    float mounts=min(bracket,min(hook,rod));
    float anchorShade=cover(oval(hanger-vec2(.004,-.009),vec2(.017,.027)),.009);
    c*=1.-.65*max(anchorShade,edge(banner.y-.139,115.)*cover(abs(banner.x)-.077,.007));
    c=mix(c,metal(wall,mounts,length(key))*1.28,cover(mounts,.002));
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
    float drop=max(0.,moonPoint.y-q.y);
    float beamX=q.x-moonPoint.x+.69*drop;
    float beamWidth=.020+.29*drop;
    float shaft=exp(-sq(beamX/beamWidth))*smoothstep(-.008,.067,drop);
    shaft*=1.-smoothstep(.37,.73,drop);
    float airborne=.62+.38*cloud(q*vec2(8.,13.)+vec2(.0,motion.x*.07));
    return c+vec3(.023,.037,.062)*veil+vec3(.046,.083,.137)*shaft*airborne;
}
