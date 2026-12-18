#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 led;
/* geometry */

float spill(vec2 p) {
    vec2 d=vec2(max(0.,abs(p.x)-.36),p.y+.055);
    return exp(-1.85*length(d))/(1.+5.9*dot(d,d));
}

vec3 livingRoom(vec2 q, vec2 p, float power) {
    float floorHeight=mix(-.178,-.235,step(aspect.x,aspect.y))*aspect.y;
    float floorMask=mask(q.y-floorHeight,.003);
    float panel=grain(vec2(q.x*4.,q.y*2.9)+6.);
    float plaster=grain(q*63.)-.5;
    float light=power*spill(p);
    vec3 wall=vec3(.078,.095,.113)*(.68+.62*panel+.3*plaster)+
              led*light*(.48+.15*plaster);
    float slatW=q.x+aspect.x*.374;
    if(slatW<0.) {
        float rib=abs(fract(q.x*29.)-.5);
        float bevel=smoothstep(.15,.43,rib);
        wall*=.64+.45*bevel;
        wall+=vec3(.04,.023,.016)*bevel*(.73+.27*noise(vec2(q.x*84.,q.y*8.)));
    }
    float down=max(.003,floorHeight-q.y);
    vec2 boards=vec2(q.x/(.26+down)*4.8,1./(.15+down));
    float joints=smoothstep(.006,.035,abs(fract(boards.x+.052*noise(boards*.83))-.5));
    float wax=grain(boards*vec2(4.,2.8));
    float reflection=exp(-sq(max(0.,abs(p.x+.035)-.25)*2.7))*
                     exp(-down*3.1)*power;
    float reflectedStreaks=.62+.38*noise(vec2(q.x*51.,down*10.));
    vec3 timberFloor=vec3(.071,.064,.062)*joints*(.81+.34*wax)+led*reflection*(.18+.23*wax)*reflectedStreaks;
    vec2 rug=q-vec2(.033,floorHeight-.197);
    float cut=box(vec2(rug.x/(.8-rug.y*.47),rug.y),vec2(.75,.146),.046);
    float weave=grain(boards*vec2(50.,29.));
    vec3 rugColor=vec3(.108,.116,.122)*(.69+.26*weave)+led*reflection*(.33+.21*weave);
    rugColor+=vec3(.032,.032,.031)*exp(-abs(cut+.013)*170.);
    timberFloor=mix(timberFloor,rugColor,mask(cut,.009));
    wall=mix(wall,timberFloor,floorMask);
    float baseboard=box(vec2(q.x,q.y-floorHeight-.013),vec2(aspect.x,.014),.001);
    wall=mix(wall,vec3(.051,.057,.063)+led*light*.055,mask(baseboard,.0015));

    // Framed ink wash, with a narrow shadow offset from the wall.
    vec2 a=q-vec2(aspect.x>aspect.y?.13:.0,.251*aspect.y);
    vec2 extent=vec2(.231,.133)*(aspect.x<aspect.y?.81:1.);
    float art=box(a,extent,.002);
    float shade=box(a-vec2(.008,-.012),extent+.009,.004);
    wall*=1.-.39*mask(shade,.021);
    vec3 mat=vec3(.179,.187,.178)*(.78+.18*panel);
    vec2 ink=a/extent;
    float ridge=.27*noise(vec2(ink.x*3.,9.))+.18*sin(ink.x*3.)-.13;
    float wash=mask(ink.y-ridge,.079)*(.31+.45*grain(ink*9.));
    float stroke=exp(-abs(ink.y+.23+.38*sin(ink.x*2.4))*13.);
    mat*=1.-.67*wash-.16*stroke;
    float mount=mask(box(a,extent-.017,.001),.003);
    vec3 edge=vec3(.058,.054,.049)+vec3(.038,.041,.045)*exp(-abs(art+.004)*270.);
    wall=mix(wall,mix(edge,mat,mount),mask(art,.002));

    // Turned-off floor lamp and a soft chair silhouette on the near side.
    vec2 l=q-vec2(aspect.x>aspect.y?-.62:-.38,floorHeight);
    float pole=line(l,vec2(0,-.013),vec2(0,.445));
    float shadeWidth=mix(.105,.066,smoothstep(.43,.58,l.y));
    float lamp=max(abs(l.x)-shadeWidth,max(.435-l.y,l.y-.565));
    float foot=ellipse(l-vec2(0,-.007),vec2(.086,.015));
    float fabric=grain(l*vec2(81.,38.));
    vec3 lampCloth=vec3(.098,.101,.103)*(.83+.29*fabric)+led*light*.25;
    lampCloth+=exp(-abs(l.y-.438)*190.)*vec3(.031,.034,.036);
    wall=mix(wall,vec3(.047,.054,.058)+led*light*.04,mask(min(pole-.006,foot),.003));
    wall=mix(wall,lampCloth,mask(lamp,.004));
    vec2 chair=q-vec2(-aspect.x*.53,floorHeight-.09);
    float chairD=box(vec2(chair.x+.21*chair.y,chair.y),vec2(.276,.171),.087);
    float stitch=exp(-abs(chairD+.011)*99.);
    vec3 upholstery=vec3(.017,.027,.039)+(stitch*.075+.021*grain(chair*54.))*vec3(.56,.69,.79)+led*light*.19*smoothstep(-.06,.26,chair.x);
    return mix(wall,upholstery,mask(chairD,.016));
}

vec3 crystals(vec3 c, vec2 p, float power, float loop) {
    float mound=-.044+.011*sin(19.*p.x)+.009*noise(vec2(p.x*48.,seed));
    float bed=mask(p.y-mound,.005)*mask(-.126-p.y,.006)*mask(abs(p.x)-.512,.009);
    if(bed<.002) return c;
    vec2 field=p*vec2(54.,99.);
    vec2 q=field+vec2(grain(field*.19),noise(field*.27+18.))*1.12;
    vec2 cell=floor(q);
    float closest=5.;
    vec2 key=vec2(0), toward=vec2(0);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
        vec2 id=cell+vec2(i,j);
        vec2 n=vec2(hash(id+9.1),hash(id+22.));
        vec2 d=id+.05+.90*n-q;
        float ds=dot(d,d)/mix(.24,1.33,pow(hash(id+3.1),.70));
        if(ds<closest) {closest=ds; key=id; toward=d;}
    }
    float stone=hash(key+seed);
    float a=atan(toward.y,toward.x)+stone*6.28;
    float facet=hash(key+floor(a*(1.0+.45*stone))*13.);
    float edge=mask(closest+.21*sin(a*5.)-.89,.17);
    float twinkle=pow(max(0.,sin(loop*(1.+floor(stone*3.))+stone*394.)),12.);
    float flash=step(.73,stone)*twinkle*exp(-13.*dot(toward+vec2(.065,-.045),toward+vec2(.065,-.045)));
    vec3 glass=vec3(.089,.113,.132)*(.52+.85*facet);
    glass+=power*led*(.10+1.50*stone*facet+flash*1.9);
    glass+=vec3(.83,.88,1.)*flash*(.10+power*.77);
    glass*=.65+.35*smoothstep(-.10,-.04,p.y);
    return mix(c,mix(vec3(.016,.020,.025)+led*power*.095,glass,edge),bed);
}

vec3 projection(vec2 p, float loop, float power) {
    vec3 emission=vec3(0);
    for(int i=0;i<9;i++) {
        float key=float(i);
        float n=hash(vec2(key,17.));
        float phase=key*2.39+loop;
        float root=(key-4.)*.111+.037*(n-.5);
        float height=(.103+.105*n)*(.87+.16*sin(phase)+.1*cos(2.*phase+.3));
        float y=(p.y+.054)/height;
        if(y<-.06 || y>1.16) continue;
        float center=root+(.022*sin(y*5.5-phase)+.011*sin(y*12.+phase))*(.21+y)
            +(.045*(n-.46))*y;
        float width=(.067+.023*n)*pow(max(.018,1.-y),.88);
        float fold=(p.x-center)/width;
        float shell=exp(-1.68*fold*fold)*smoothstep(-.048,.13,y)*mask(y-1.,.112);
        float inner=exp(-sq((fold+.23*sin(y*8.-phase))*2.45));
        float flow=.68+.32*cos(y*14.-2.*loop+key*2.9);
        vec3 hue=mix(led*.63,led*1.68+vec3(.23,.16,.067),inner*flow*(1.-y*.44));
        hue=mix(hue,vec3(.57,.74,1.16),.64*exp(-max(0.,y)*13.));
        emission+=hue*shell*(.69+.18*sin(phase+2.*y));
    }
    return emission*power;
}

float logShadow(vec2 p, vec2 a, vec2 b, float radius) {
    vec2 fall=vec2(.012,-.021);
    float d=line(p*vec2(.88,1.45),(a+fall)*vec2(.88,1.45),(b+fall)*vec2(.88,1.45));
    return exp(-2.2*sq(d/radius));
}

vec3 insert(vec3 room, vec2 p, float power) {
    vec2 q=p-vec2(0,.026);
    float wide=box(q,vec2(.711,.269),.005);
    float split=abs(fract((p.x+.35*p.y)*4.6)-.5);
    float stone=grain(p*vec2(24.,30.));
    float veining=exp(-abs(sin(p.x*19.+p.y*25.+stone*9.))*13.);
    vec3 slate=vec3(.080,.090,.105)*(.77+.49*stone)+vec3(.036,.034,.031)*veining;
    float aperture=box(q-vec2(0,-.007),vec2(.529,.162),.008);
    slate+=led*power*(.32*spill(p)+.37*exp(-7.8*abs(aperture)))*
           (.72+.36*stone);
    float mantel=box(q-vec2(0,.248),vec2(.687,.014),.003);
    slate=mix(slate,vec3(.086,.092,.10)+led*power*.43*spill(p),mask(mantel,.003));
    slate*=.68+.32*smoothstep(.005,.023,split);
    room*=1.-.52*mask(box(q-vec2(.021,-.021),vec2(.724,.276),.01),.025);
    room=mix(room,slate,mask(wide,.002));
    float surround=box(q,vec2(.571,.205),.015);
    float recess=box(q-vec2(0,-.007),vec2(.529,.162),.008);
    vec3 enamel=vec3(.021,.027,.035);
    enamel+=exp(-abs(surround+.006)*290.)*vec3(.153,.174,.196);
    enamel+=led*power*exp(-abs(recess-.005)*172.)*.22;
    float vent=mask(box(p-vec2(0,.207),vec2(.486,.010),.004),.0016);
    float grille=mask(abs(fract(p.x*86.)-.5)-.28,.071);
    enamel*=1.-.79*vent*grille;
    enamel+=vent*grille*power*vec3(.088,.020,.008);

    float loop=6.2831853*fract(time/5.);
    float pulse=.71+.29*sin(loop);
    float channel=.5+.5*cos(loop+.8+p.x*4.4);
    float crossfade=mix(pulse,1.21-.48*pulse,channel);
    vec2 lens=p;
    lens.x+=haze*power*.004*sin(47.*p.y-loop*2.)*exp(-sq((p.y+.071)*19.));
    vec3 bed=vec3(.028,.030,.037)+led*power*.14*exp(-abs(p.y+.06)*13.)*crossfade;

    bed+=projection(lens,loop,power*crossfade);
    float rail=exp(-abs(lens.y+.123)*318.)*mask(abs(lens.x)-.505,.003);
    float modules=mask(abs(fract(lens.x*48.)-.5)-.28,.116);
    float reflector=exp(-abs(lens.y+.120)*73.)*mask(abs(lens.x)-.511,.008);
    bed=crystals(bed,p,power*crossfade,loop);
    vec2 a=vec2(-.434,-.064), b=vec2(-.159,-.037);
    vec2 d=vec2(.204,-.061), e=vec2(.449,-.034);
    vec2 f=vec2(-.134,-.076), g=vec2(.151,-.049);
    vec2 h=vec2(.145,-.057), k=vec2(-.022,-.006);
    float shadow=max(logShadow(p,a,b,.052),logShadow(p,d,e,.063));
    shadow=max(shadow,max(logShadow(p,f,g,.061),logShadow(p,h,k,.038)));
    bed*=1.-.85*shadow;
    vec4 logs=timber(p,a,b,.035,9.,power,false);
    logs=over(logs,timber(p,d,e,.044,5.,power,false));
    logs=over(logs,timber(p,f,g,.042,3.,power*1.2,false));
    logs=over(logs,timber(p,h,k,.025,18.,power*1.4,false));
    bed=over(bed,logs);
    bed+=power*crossfade*((led*.24+vec3(.07,.10,.18))*reflector+
         rail*(led*(.53+.67*modules)+vec3(.31,.53,.90)*modules));
    float glass=exp(-sq((p.x+.36-p.y*.82)*18.))+.45*exp(-sq((p.x+.254-p.y*.82)*39.));
    bed+=vec3(.066,.099,.126)*glass*smoothstep(-.076,.164,p.y);
    bed+=vec3(.096,.117,.141)*exp(-abs(recess+.003)*428.);
    enamel=mix(enamel,bed,mask(recess,.0018));
    float standby=mask(length(p-vec2(.541,-.158))-.0037,.0013);
    enamel+=standby*vec3(.31,.64,.78);
    return mix(room,enamel,mask(surround,.0022));
}

void main() {
    vec2 p=localPoint(uv);
    float power=smoothstep(.0,.16,burn)*(.22+1.04*burn)*(.7+.4*glow);
    float dimmer=.87+.13*cos(6.2831853*fract(time/5.)-.35);
    vec3 c=livingRoom((uv-vec2(.5,.47))*aspect,p,power*dimmer);
    if(abs(p.x)<.80 && abs(p.y)<.348) c=insert(c,p,power);
    color=vec4(store(c,gl_FragCoord.xy),1.);
}
