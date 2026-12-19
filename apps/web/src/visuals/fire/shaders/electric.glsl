#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform float reduced;
uniform vec3 led;
/* geometry */

vec3 reflectedLight() {
    return mix(vec3(1.,.51,.19),led,.48);
}

float spill(vec2 p) {
    vec2 d=vec2(max(0.,abs(p.x)-.27),p.y+.11);
    return 1./(1.+6.2*dot(d,d));
}

vec3 livingRoom(vec2 q, vec2 p, float power) {
    float floorHeight=mix(-.178,-.235,step(aspect.x,aspect.y))*aspect.y;
    float floorMask=mask(q.y-floorHeight,.003);
    float panel=grain(vec2(q.x*4.,q.y*2.9)+6.);
    float plaster=grain(q*63.)-.5;
    float light=power*spill(p);
    vec3 warm=reflectedLight();
    float wallWash=exp(-2.2*dot(vec2(p.x*.62,p.y+.043),vec2(p.x*.62,p.y+.043)));
    float wallLight=light*(.63+.64*wallWash);
    vec3 wall=vec3(.078,.095,.113)*(.68+.62*panel+.3*plaster)+
              warm*wallLight*(.86+.25*plaster);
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
    float reflection=power*exp(-sq(max(0.,abs(p.x+.035)-.31)*2.0))*
                     exp(-down*2.35);
    float undercut=smoothstep(.002,.096,down);
    float reflectedStreaks=.62+.38*noise(vec2(q.x*51.,down*10.));
    vec3 timberFloor=vec3(.071,.064,.062)*joints*(.81+.34*wax)+warm*reflection*(.38+.39*wax)*reflectedStreaks*(.78+.22*undercut);
    vec2 rug=q-vec2(.033,floorHeight-.197);
    float cut=box(vec2(rug.x/(.8-rug.y*.47),rug.y),vec2(.75,.146),.046);
    float weave=grain(boards*vec2(50.,29.));
    vec3 rugColor=vec3(.108,.116,.122)*(.69+.26*weave)+warm*reflection*(.48+.33*weave);
    rugColor+=vec3(.032,.032,.031)*exp(-abs(cut+.013)*170.);
    timberFloor=mix(timberFloor,rugColor,mask(cut,.009));
    wall=mix(wall,timberFloor,floorMask);
    float baseboard=box(vec2(q.x,q.y-floorHeight-.013),vec2(aspect.x,.014),.001);
    wall=mix(wall,vec3(.051,.057,.063)+warm*light*.24,mask(baseboard,.0015));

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
    float lowerFrame=exp(-abs(a.y+extent.y)*9.);
    vec3 framed=mix(edge,mat,mount)+warm*light*.31*lowerFrame;
    wall=mix(wall,framed,mask(art,.002));

    // Turned-off floor lamp and a soft chair silhouette on the near side.
    vec2 l=q-vec2(aspect.x>aspect.y?-.62:-.38,floorHeight);
    float pole=line(l,vec2(0,-.013),vec2(0,.445));
    float shadeWidth=mix(.105,.066,smoothstep(.43,.58,l.y));
    float lamp=max(abs(l.x)-shadeWidth,max(.435-l.y,l.y-.565));
    float foot=ellipse(l-vec2(0,-.007),vec2(.086,.015));
    float fabric=grain(l*vec2(81.,38.));
    vec3 lampCloth=vec3(.098,.101,.103)*(.83+.29*fabric)+warm*light*.58;
    lampCloth+=exp(-abs(l.y-.438)*190.)*vec3(.031,.034,.036);
    wall=mix(wall,vec3(.047,.054,.058)+led*light*.04,mask(min(pole-.006,foot),.003));
    wall=mix(wall,lampCloth,mask(lamp,.004));
    vec2 chair=q-vec2(-aspect.x*.53,floorHeight-.09);
    float chairD=box(vec2(chair.x+.21*chair.y,chair.y),vec2(.276,.171),.087);
    float stitch=exp(-abs(chairD+.011)*99.);
    vec3 upholstery=vec3(.017,.027,.039)+(stitch*.075+.021*grain(chair*54.))*vec3(.56,.69,.79)+warm*light*.36*smoothstep(-.06,.26,chair.x);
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
    flash*=1.-reduced;
    vec3 glass=vec3(.089,.113,.132)*(.52+.85*facet);
    glass+=power*led*(.10+1.50*stone*facet+flash*1.9);
    glass+=vec3(.83,.88,1.)*flash*power*(.10+.77*power);
    glass*=.65+.35*smoothstep(-.10,-.04,p.y);
    return mix(c,mix(vec3(.016,.020,.025)+led*power*.095,glass,edge),bed);
}

vec3 projection(vec2 p, float power) {
    vec3 emission=vec3(0);
    float depth=0.;
    const vec3 speeds=vec3(.39,.66,.97);
    for(int layer=0;layer<3;layer++) {
        float z=float(layer);
        float y=(p.y+.093)/(.239-.014*z);
        if(y<-.10 || y>1.17) continue;
        vec2 flow=vec2(p.x*7.9+5.73*z,y*3.7-time*speeds[layer])+seed*.071;
        float roll=grain(flow*.78);
        float twist=grain(flow+vec2(2.6*roll,-1.7*roll));
        float folds=noise(flow*vec2(2.2,1.3)+8.*twist);
        for(int i=0;i<5;i++) {
            float key=float(i)+z*5.;
            float n=hash(vec2(key,17.));
            float a=hash(vec2(key,3.8));
            float root=(float(i)-2.)*.215+(.097+.026*z)*(n-.5);
            float rise=(.49+.43*a+.18*roll)*(.78+.3*noise(vec2(time*speeds[layer]*.6,key+seed)));
            float tip=y/rise;
            float drift=(n-.47)*(.18+.25*y)*y+(twist-.5)*(.045+.14*y);
            float x=p.x-root-drift;
            float radius=(.089+.057*n)*mix(1.,.22,smoothstep(.01,.98,tip));
            float f=x/radius;
            float filament=exp(-2.45*sq(f+.72*(folds-.5)));
            float mantle=exp(-1.36*sq(f))*(.36+.64*twist);
            float endFade=1.-smoothstep(.59,1.13,tip+.17*(folds-.5));
            float density=(mantle*.51+filament*.53)*endFade*smoothstep(-.095,.135,tip);
            float hot=smoothstep(.11,.83,tip)*(.46+.54*filament);
            vec3 c=mix(vec3(.82,.070,.013),led*1.22,.49+.3*z/2.);
            c=mix(c,led*1.8+vec3(.34,.21,.08),hot);
            c=mix(c,vec3(2.18,1.56,.74),smoothstep(.49,.85,hot)*(.45+.2*z));
            emission+=c*density*(.77+.22*folds);
            depth+=density;
        }
    }
    return power*emission*(1.-exp(-depth*1.12))/max(.001,depth);
}

float logShadow(vec2 p, vec2 a, vec2 b, float radius) {
    vec2 fall=vec2(.013,-.024);
    float d=line(p*vec2(.88,1.45),(a+fall)*vec2(.88,1.45),(b+fall)*vec2(.88,1.45));
    return exp(-2.2*sq(d/radius));
}

vec3 insert(vec3 room, vec2 p, float power) {
    vec2 q=p-vec2(0,.026);
    float wide=box(q,vec2(.711,.269),.005);
    float split=abs(fract((p.x+.04*p.y)*3.2)-.5);
    float stone=grain(p*vec2(24.,30.));
    float veining=exp(-abs(sin(p.x*19.+p.y*25.+stone*9.))*13.);
    vec3 slate=vec3(.080,.090,.105)*(.77+.49*stone)+vec3(.022,.024,.026)*veining;
    float aperture=box(q-vec2(0,-.007),vec2(.529,.162),.008);
    slate+=reflectedLight()*power*(.50*spill(p)+.58*exp(-7.8*abs(aperture)))*
           (.72+.36*stone);
    float mantel=box(q-vec2(0,.248),vec2(.687,.014),.003);
    slate=mix(slate,vec3(.086,.092,.10)+reflectedLight()*power*.97*spill(p),mask(mantel,.003));
    slate*=.85+.15*smoothstep(.005,.023,split);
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
    if(reduced>0.) crossfade=mix(crossfade,.78,reduced);
    vec2 lens=p;
    lens.x+=haze*power*.004*sin(47.*p.y-loop*2.)*exp(-sq((p.y+.071)*19.));
    vec2 panelUV=p-vec2(0.,.019);
    float panel=mask(box(panelUV,vec2(.471,.134),.018),.003);
    float side=smoothstep(.459,.526,abs(p.x));
    float interiorGrain=grain(p*vec2(28.,71.));
    float backLight=exp(-sq((p.y+.073)*8.))*(.62+.38*exp(-sq(p.x*2.7)));
    vec3 bed=mix(vec3(.018,.021,.029),vec3(.040,.035,.034),panel);
    bed+=led*power*.32*backLight*(.73+.27*interiorGrain);
    bed+=power*led*side*.17*exp(-abs(p.y+.067)*8.);
    bed+=vec3(.09,.074,.068)*exp(-abs(abs(p.x)-.472)*136.)*(.46+.47*backLight);
    vec2 mirror=vec2(-lens.x*.96+.013,lens.y*1.2+.034);
    bed+=projection(mirror,power*crossfade*.22)*panel*.86;
    bed+=projection(lens,power*crossfade)*mask(abs(p.x)-.475,.045);
    float rail=exp(-abs(lens.y+.123)*318.)*mask(abs(lens.x)-.505,.003);
    float modules=mask(abs(fract(lens.x*48.)-.5)-.28,.116);
    float reflector=exp(-abs(lens.y+.120)*73.)*mask(abs(lens.x)-.511,.008);
    bed=crystals(bed,p,power*crossfade,loop);
    vec2 a=vec2(-.430,-.080), b=vec2(-.160,-.061);
    vec2 d=vec2(.208,-.076), e=vec2(.445,-.050);
    vec2 f=vec2(-.134,-.089), g=vec2(.143,-.074);
    vec2 h=vec2(.131,-.065), k=vec2(-.027,-.012);
    float shadow=max(logShadow(p,a,b,.052),logShadow(p,d,e,.063));
    shadow=max(shadow,max(logShadow(p,f,g,.061),logShadow(p,h,k,.038)));
    bed*=1.-.94*shadow;
    float underglow=exp(-sq((p.y+.110)*57.))*mask(abs(p.x)-.464,.038);
    bed+=led*power*underglow*(.43+.58*interiorGrain)*(1.-.71*shadow);
    vec4 logs=timber(p,a,b,.035,9.,power,true);
    logs=over(logs,timber(p,d,e,.044,5.,power,true));
    logs=over(logs,timber(p,f,g,.042,3.,power*1.2,true));
    logs=over(logs,timber(p,h,k,.025,18.,power*1.4,true));
    bed=over(bed,logs);
    bed+=power*crossfade*((led*.24+vec3(.07,.10,.18))*reflector+
         rail*(led*(.53+.67*modules)+vec3(.31,.53,.90)*modules));
    float glass=exp(-abs(p.y-.151)*57.)*exp(-sq((p.x+.32)*4.3));
    bed+=vec3(.036,.026,.021)*glass;
    bed+=vec3(.068,.076,.085)*exp(-abs(recess+.003)*428.);
    enamel=mix(enamel,bed,mask(recess,.0018));
    float standby=mask(length(p-vec2(.541,-.158))-.0037,.0013);
    enamel+=standby*vec3(.31,.64,.78);
    return mix(room,enamel,mask(surround,.0022));
}

void main() {
    vec2 p=localPoint(uv);
    float power=smoothstep(.0,.16,burn)*(.22+1.04*burn)*(.7+.4*glow);
    float dimmer=.94+.15*cos(6.2831853*fract(time/6.)-.35);
    vec3 c=livingRoom((uv-vec2(.5,.47))*aspect,p,power*dimmer);
    if(abs(p.x)<.80 && abs(p.y)<.348) c=insert(c,p,power*dimmer);
    color=vec4(store(c,gl_FragCoord.xy),1.);
}
