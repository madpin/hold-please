float archway(vec2 p,float width,float spring) {
    return length(vec2(p.x,max(p.y-spring,0.)*.83))-width;
}
vec3 masonry(vec2 p,vec2 spacing,vec3 key) {
    float rough=grit(p);
    vec2 q=p+.012*(vec2(noise(p*25.),noise(p*29.+31.))-.5)+.003*rough;
    float course=floor(q.y/spacing.y);
    float blockWidth=.76+.54*hash(vec2(course,63.));
    vec2 cell=q/spacing;
    cell.x=cell.x/blockWidth+.51*course+.39*hash(vec2(course,44.));
    vec2 joint=(.5-abs(fract(cell)-.5))*spacing;
    float m=min(joint.x,joint.y);
    float face=smoothstep(.002,.012,m);
    float ridge=edge(joint.y-.011,230.)*step(.5,fract(cell.y));
    float stone=hash(floor(cell));
    vec3 rock=mix(vec3(.25,.234,.224),vec3(.62,.54,.43),stone);
    float flake=noise(q*vec2(34.,103.))*.45+.55*rough;
    rock*=.47+.73*flake+.16*noise(q*12.);
    return mix(vec3(.091,.080,.072),rock,face)*(vec3(.095,.106,.125)+key*(.91+.49*ridge));
}

vec3 stoneHall(vec2 p,vec2 lamp,float floorLine) {
    vec2 wall=p+vec2(.09*p.y,.032*p.x);
    vec2 lampWall=wall-lamp;
    vec3 key=warm(lampWall*vec2(3.2,2.4),.45)*2.1;
    vec3 c=masonry(wall,vec2(.183,.082),key);
    float vault=smoothstep(.23,.71,wall.y+.28*sq(wall.x-.34));
    c*=1.-.81*vault;
    vec2 arch=wall-vec2(mix(.46,.64,smoothstep(.55,1.3,view.x/view.y)),.008);
    float opening=archway(arch,.192,.19);
    float portal=cover(opening,.003)*smoothstep(floorLine-.007,floorLine+.006,p.y);
    if(portal>.001) {
        vec2 q=arch+vec2(.055,-.035);
        float farArch=archway(q,.114,.14);
        vec3 back=masonry(arch*1.35,vec2(.16,.073),key*.21)*.47;
        vec3 air=vec3(.034,.049,.067)*fall((q-vec2(.006,.1))*vec2(4.,2.8));
        float bars=cover(abs(q.x+.026)-.005,.006)+cover(abs(q.x-.052)-.004,.005);
        back=mix(back,air*(1.-.53*bars),cover(farArch,.006));
        float jamb=1.-smoothstep(.007,.062,-opening);
        c=mix(c,mix(back,masonry(arch,vec2(.11,.068),.49*key),jamb*.86),portal);
    }
    float surround=cover(abs(opening-.036)-.031,.003)*smoothstep(floorLine-.01,floorLine+.014,p.y);
    vec2 joints=arch.y>.19?vec2(atan(arch.y-.19,arch.x)*4.1,opening*12.):
                              vec2(arch.y*12.6,opening*12.);
    float mortar=smoothstep(.007,.064,abs(fract(joints.x)-.5));
    float archShadow=edge(opening-.072,113.);
    vec3 stone=vec3(.35,.287,.225)*(.53+.45*grit(wall)+.31*hash(floor(joints)));
    c*=1.-.29*archShadow;
    c=mix(c,stone*(vec3(.11,.11,.13)+key)*(mortar*.74+.26)+key*.10*edge(opening-.009,198.),surround);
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
    return c+vec3(.040,.049,.061)*veil;
}
