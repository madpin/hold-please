#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 led;
/* geometry */

vec3 livingRoom(vec2 q, vec2 p, float power) {
    float floorHeight=-.236*aspect.y;
    float floorMask=mask(q.y-floorHeight,.003);
    float panel=grain(vec2(q.x*4.,q.y*2.9)+6.);
    float plaster=grain(q*63.)-.5;
    float light=power/(1.+8.*dot(p*vec2(.78,1.08),p*vec2(.78,1.08)));
    vec3 wall=vec3(.078,.095,.113)*(.68+.62*panel+.3*plaster)+
              led*light*.105*exp(-abs(p.y)*.9);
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
    float reflection=exp(-sq((p.x+.035)*2.65))*exp(-down*6.)*light;
    vec3 timberFloor=vec3(.071,.064,.062)*joints*(.81+.34*wax)+led*reflection*(.025+.075*wax);
    vec2 rug=q-vec2(-.18,floorHeight-.28);
    float cut=box(vec2(rug.x/(.8-rug.y*.47),rug.y),vec2(.70,.123),.046);
    float weave=grain(boards*vec2(50.,29.));
    vec3 rugColor=vec3(.108,.116,.122)*(.69+.26*weave)+led*reflection*.045;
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
    vec3 lampCloth=vec3(.098,.101,.103)*(.83+.29*fabric)+led*light*.06;
    lampCloth+=exp(-abs(l.y-.438)*190.)*vec3(.031,.034,.036);
    wall=mix(wall,vec3(.047,.054,.058)+led*light*.04,mask(min(pole-.006,foot),.003));
    wall=mix(wall,lampCloth,mask(lamp,.004));
    vec2 chair=q-vec2(-aspect.x*.53,floorHeight-.09);
    float chairD=box(vec2(chair.x+.21*chair.y,chair.y),vec2(.276,.171),.087);
    float stitch=exp(-abs(chairD+.011)*99.);
    vec3 upholstery=vec3(.017,.027,.039)+(stitch*.075+.021*grain(chair*54.))*vec3(.56,.69,.79);
    return mix(wall,upholstery,mask(chairD,.016));
}

vec3 crystals(vec3 c, vec2 p, float power, float pulse) {
    vec2 q=vec2(p.x*52.,p.y*92.);
    vec2 cell=floor(q);
    float f1=12., f2=12.;
    vec2 key=vec2(0), toward=vec2(0);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
        vec2 id=cell+vec2(i,j);
        vec2 n=vec2(hash(id+9.1),hash(id+22.));
        vec2 d=id+.14+.72*n-q;
        float ds=dot(d,d);
        if(ds<f1) {f2=f1; f1=ds; key=id; toward=d;}
        else f2=min(f2,ds);
    }
    float seam=smoothstep(.015,.18,f2-f1);
    float stone=hash(key+seed);
    float facet=hash(key+floor(3.2*atan(toward.y,toward.x)/3.14159+.5)*13.);
    float glint=pow(facet,8.)*smoothstep(.012,.139,f2-f1);
    vec3 glass=vec3(.132,.156,.172)*(.37+.72*facet);
    glass+=power*led*(.28+1.35*stone*facet+2.25*glint)*pulse;
    glass+=vec3(.77,.81,.82)*glint*(.28+power);
    glass*=seam*(1.-.37*smoothstep(.11,.47,f1));
    float bed=mask(box(p-vec2(0,-.078),vec2(.516,.043),.025),.006);
    return mix(c,glass,bed);
}

vec3 insert(vec3 room, vec2 p, float power) {
    vec2 q=p-vec2(0,.026);
    float wide=box(q,vec2(.711,.290),.005);
    float split=abs(fract((p.x+.35*p.y)*4.6)-.5);
    float stone=grain(p*vec2(24.,30.));
    float veining=exp(-abs(sin(p.x*19.+p.y*25.+stone*9.))*13.);
    vec3 slate=vec3(.080,.090,.105)*(.77+.49*stone)+vec3(.036,.034,.031)*veining;
    slate+=led*power*.095*exp(-9.*abs(q.y))*exp(-2.2*abs(p.x));
    slate*=.68+.32*smoothstep(.005,.023,split);
    room*=1.-.52*mask(box(q-vec2(.021,-.021),vec2(.724,.301),.01),.025);
    room=mix(room,slate,mask(wide,.002));
    float surround=box(q,vec2(.571,.205),.015);
    float recess=box(q-vec2(0,-.007),vec2(.529,.157),.008);
    vec3 enamel=vec3(.042,.054,.065);
    enamel+=exp(-abs(surround+.006)*290.)*vec3(.102,.116,.128);
    enamel+=led*power*exp(-abs(recess-.005)*230.)*.061;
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

    // Projected film is deliberately periodic, with smooth specular folds.
    for(int i=0;i<5;i++) {
        float k=float(i);
        float wave=lens.y-(.021+.024*k)-.039*sin(lens.x*(9.+k)+loop+1.8*k)
            -.015*sin(lens.x*20.-loop*2.+k*1.6);
        float pleat=exp(-abs(wave)*(48.+9.*k));
        float mesh=.47+.31*sin(lens.x*17.+wave*48.+loop+k)+
                   .19*sin(lens.x*31.-wave*13.-loop*2.+k);
        float shaping=mask(abs(lens.x)-(.491-.029*k),.052);
        bed+=power*pleat*shaping*(.34+.72*mesh)*crossfade*
             (led*(.74-.065*k)+vec3(.106,.079,.047)*mesh);
    }
    float rail=exp(-abs(lens.y+.031)*457.)*mask(abs(lens.x)-.506,.0023);
    float modules=mask(abs(fract(lens.x*49.)-.5)-.29,.091);
    bed+=power*crossfade*rail*(led*(.31+2.3*modules)+vec3(.24,.18,.11)*modules);
    float reflector=exp(-abs(lens.y+.047)*129.);
    bed+=led*power*crossfade*reflector*.27;
    bed=crystals(bed,p,power,crossfade);
    vec4 logs=timber(p,vec2(-.444,-.056),vec2(-.176,-.023),.030,9.,power);
    logs=over(logs,timber(p,vec2(.201,-.072),vec2(.432,-.029),.043,5.,power));
    logs=over(logs,timber(p,vec2(-.137,-.070),vec2(.149,-.038),.044,3.,power*1.2));
    logs=over(logs,timber(p,vec2(.119,-.048),vec2(-.038,-.007),.026,18.,power*1.4));
    bed=over(bed,logs);
    bed+=led*power*.120*crossfade*exp(-abs(p.y+.103)*80.);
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
    vec3 c=livingRoom((uv-vec2(.5,.47))*aspect,p,power);
    if(abs(p.x)<.80 && abs(p.y)<.348) c=insert(c,p,power);
    color=vec4(store(c,gl_FragCoord.xy),1.);
}
